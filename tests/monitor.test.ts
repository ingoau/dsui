import test from 'node:test'
import assert from 'node:assert/strict'
import { DSM } from '../server/dsm.ts'
import { monitor } from '../server/monitor.ts'

function mockDSM(...answers: unknown[]) {
  const client = new DSM('https://example.invalid')
  const calls: unknown[][] = []
  client.call = async (...args) => {
    calls.push(args)
    if (!answers.length) throw Error('Unexpected DSM call')
    return answers.shift()
  }
  return { request: (op: string, b: any = {}) => monitor(client, op, b), calls }
}

test('Docker reads expose metrics but omit labels and environment', async () => {
  const { request } = mockDSM(
    {
      containers: [
        {
          name: '/web',
          id: 'a',
          image: 'web:latest',
          Config: { Env: ['private'] },
          Labels: { key: 'private' },
          State: { Status: 'running' },
        },
      ],
    },
    { resources: [{ name: 'web', cpu: 6.25, memory: 2048 }] },
  )
  assert.deepEqual(await request('containers'), [
    { name: 'web', id: 'a', image: 'web:latest', status: 'running', running: true, up: '' },
  ])
  assert.deepEqual(await request('resources'), [{ name: 'web', cpu: 6.25, memory: 2048 }])
})
test('container control rechecks identity, state and action before writing', async () => {
  const response = { containers: [{ name: 'web', id: 'a', status: 'running' }] },
    body = { id: 'a', name: 'web', action: 'stop', status: 'running' }
  const { request, calls } = mockDSM(response, response, {})
  await assert.rejects(request('containerAction', { ...body, action: 'delete' }))
  await assert.rejects(request('containerAction', { ...body, id: 'gone' }), /changed/)
  await request('containerAction', body)
  assert.equal(calls.length, 3)
  assert.deepEqual(calls[2], ['SYNO.Docker.Container', 'stop', { name: 'web' }])
})
test('process list converts cpu tenths and subtracts shared RAM without exposing arguments', async () => {
  const { request } = mockDSM({
    process: [
      { pid: 13, command: 'daemon --token=hidden', cpu: 79, mem: 61076, mem_shared: 1024, status: 'R' },
    ],
  })
  assert.deepEqual(await request('processes'), [
    { pid: 13, command: 'daemon', cpu: 7.9, memory: 60052 * 1024, shared: 1024 * 1024, status: 'R' },
  ])
})
test('logs pass through pagination, filters, NAS-local timestamps and totals', async () => {
  const { request, calls } = mockDSM(
    { total: 590, items: [{ time: '2026/12/18 12:23:01', who: 'test', descr: 'login', level: 'info' }] },
    { total: 1, items: [{ logtype: 'cifs', username: 'test', cmd: 'Read', descr: '/Media/demo.txt' }] },
  )
  const b = {
    source: 'connection',
    from: 101,
    to: 202,
    limit: 25,
    offset: 250,
    level: 'info',
    keyword: 'test',
  }
  assert.deepEqual(await request('logs', b), {
    total: 590,
    items: [{ time: '2026/12/18 12:23:01', user: 'test', message: 'login', level: 'info' }],
  })
  assert.deepEqual(calls[0], [
    'SYNO.Core.SyslogClient.Log',
    'list',
    {
      target: 'LOCAL',
      logtype: 'connection',
      date_from: 101,
      date_to: 202,
      keyword: 'test',
      level: 'info',
      limit: 25,
      offset: 250,
    },
    1,
  ])
  assert.deepEqual(await request('logs', { source: 'filetransfer' }), {
    total: 1,
    items: [{ time: '', user: 'test', message: 'Read · /Media/demo.txt', level: 'cifs' }],
  })
  assert.equal((calls[1][2] as any).logtype, 'ftp,filestation,webdav,cifs,afp,tftp')
  await assert.rejects(request('logs', { ...b, limit: 100000 }))
  await assert.rejects(request('logs', { ...b, from: 999 }))
  await assert.rejects(request('logs', { source: 'unknown' }))
})
test('task changes recheck DSM permissions and omit optional real owners on DSM 7.1', async () => {
  const task = {
    id: 17,
    name: 'Disk test',
    owner: 'admin',
    enable: false,
    type: 'smart',
    can_edit: true,
    can_run: false,
    action: 'hidden',
  }
  const response = { tasks: [task] }
  const { request, calls } = mockDSM(
    response,
    response,
    response,
    {},
    { tasks: [{ ...task, enable: true }] },
  )
  const [row] = (await request('tasks')) as any[]
  assert.ok(!('action' in row))
  await assert.rejects(request('taskAction', { ...row, action: 'run' }), /cannot be run/)
  await request('taskAction', { ...row, action: 'enable' })
  assert.deepEqual(calls[3], [
    'SYNO.Core.TaskScheduler',
    'set_enable',
    { status: [{ id: 17, enable: true }] },
    2,
  ])
})
test('power schedule writes preserve both directions and compare current values', async () => {
  const row = { hour: 12, min: 30, enabled: true, weekdays: '1,2' }
  const before = { poweron_tasks: [row], poweroff_tasks: [] },
    after = { ...before, poweroff_tasks: [{ ...row, hour: 18 }] }
  const { request, calls } = mockDSM(before, before, before, {}, after)
  const previous = [{ ...row, action: 'start' }],
    next = [...previous, { ...row, hour: 18, action: 'shutdown' }]
  await assert.rejects(request('savePower', { previous, next: [{ ...row, hour: 24, action: 'start' }] }))
  await assert.rejects(request('savePower', { previous: [], next }), /changed/)
  await assert.rejects(
    request('savePower', { previous, next: [...previous, { ...row, action: 'shutdown' }] }),
    /overlap/,
  )
  assert.deepEqual(await request('savePower', { previous, next }), next)
  assert.deepEqual(calls[3], ['SYNO.Core.Hardware.PowerSchedule', 'save', after])
})
test('power changes require a matching read-back, reject extra schema fields and fail closed on bad data', async () => {
  const row = { hour: 0, min: 0, enabled: true, weekdays: '0' },
    next = [{ ...row, action: 'start' }]
  const empty = { poweron_tasks: [], poweroff_tasks: [] }
  const { request, calls } = mockDSM(
    empty,
    {},
    empty,
    { ...empty, poweron_tasks: [{ ...row, tz: 'UTC' }] },
    { unrecognized: [] },
  )
  await assert.rejects(request('savePower', { previous: [], next }), /did not confirm/)
  await assert.rejects(request('savePower', { previous: next, next: [] }), /extra schedule/)
  await assert.rejects(request('power'), /did not return/)
  await assert.rejects(request('save'), /Unknown/)
  assert.equal(calls.length, 5)
})

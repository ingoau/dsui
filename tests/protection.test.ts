import assert from 'node:assert/strict'
import test from 'node:test'
import type { DSM } from '../server/dsm.ts'
import { protection } from '../server/protection.ts'

function harness(resolve: (api: string, method: string, p: any) => any) {
  const calls: { api: string; method: string; p: any; version: number }[] = []
  const client = {
    call: async (api: string, method: string, p: any, version: number) => {
      calls.push({ api, method, p, version })
      return resolve(api, method, p)
    },
  } as DSM
  return { calls, request: (op: string, b: any = {}) => protection(client, op, b) }
}

test('Only known task and snapshot operations can reach DSM', async () => {
  const { request, calls } = harness(() => ({}))
  await assert.rejects(request('remove'), /Unknown/)
  await assert.rejects(request('snapshots', { share: '../other' }), /valid/)
  await assert.rejects(request('capture', { share: 'Media', confirm: 'other', note: '' }), /exactly/)
  assert.equal(calls.length, 0)
})
test('Storage handles nonstandard bay numbers and missing health values', async () => {
  const { request } = harness(() => ({
    disks: [{ id: 'sata5', name: 'Drive 2', used_by: 'pool_1', serial: 'private' }],
    storagePools: [{ id: 'pool_1', status: 'degraded' }],
    volumes: [],
  }))
  const result: any = await request('storage')
  assert.deepEqual(result.pools[0].members, ['sata5'])
  assert.equal(result.drives[0].name, 'Drive 2')
  assert.equal(result.drives[0].bad, null)
  assert.equal('serial' in result.drives[0], false)
})
test('Snapshot schedule must match when editing and be confirmed after writing', async () => {
  const current = {
    task_id: 9,
    enable_snapshot_schedule: true,
    schedule: { date_type: 0, hour: 9, min: 30, week_name: '1', repeat: 0 },
    sensitive: 'private',
  }
  const { request, calls } = harness((_api, method, p) => {
    if (method === 'set_schedule') current.schedule = p.schedule
    return current
  })
  const previous = await request('schedule', { share: 'Media' })
  const input = { share: 'Media', confirm: 'Media', previous, time: '22:11', days: '2', enabled: true }
  await assert.rejects(request('saveSchedule', { ...input, previous: null }), /changed/)
  await assert.rejects(request('saveSchedule', { ...input, time: '24:00' }), /NAS time/)
  await request('saveSchedule', input)
  const writes = calls.filter((c) => c.method === 'set_schedule')
  assert.equal(writes.length, 1)
  assert.equal(writes[0].p.task_id, 9)
  assert.equal(writes[0].p.schedule.min, 11)
  assert.equal(writes[0].p.schedule.hour, 22)
  assert.equal('sensitive' in writes[0].p, false)
})
test('Backup controls revalidate task identity, reject busy restores and avoid sending task secrets', async () => {
  let busy = true
  const { request, calls } = harness(() => ({
    task_list: [{ name: 'Media', task_id: 3, target: 'private' }],
    is_restoring: busy,
  }))
  const input = { name: 'Media', id: 3, confirm: 'Media' }
  const data: any = await request('tasks')
  assert.equal('target' in data.tasks[0], false)
  await assert.rejects(request('run', input), /Restore in progress/)
  busy = false
  await assert.rejects(request('run', { ...input, name: 'Other' }), /Task changed/)
  await request('run', input)
  assert.deepEqual(calls.at(-1), {
    api: 'SYNO.Backup.Task',
    method: 'backup',
    version: 1,
    p: { task_id: 3 },
  })
})
test('File recovery rechecks selected file, version, destination and never overwrites', async () => {
  const { request, calls } = harness((api, method) => {
    if (api === 'SYNO.Backup.Task') return { task_list: [{ name: 'Vault', task_id: 3 }] }
    if (api === 'SYNO.Backup.Version') return { version_info_list: [{ version_id: '8' }] }
    if (api === 'SYNO.FileStation.List') return { shares: [{ path: '/Rescue' }] }
    if (method === 'list') return [{ name: 'file.txt', path: 'Media/file.txt', type: 'File' }]
    return { restore_id: '123' }
  })
  const b = {
    name: 'Vault',
    id: 3,
    version: '8',
    folder: 'Media',
    path: 'Media/file.txt',
    target: 'Rescue',
    output: 'copy.txt',
    confirm: 'file.txt',
  }
  for (const change of [
    { version: '9' },
    { folder: '../Media' },
    { path: 'Media/other.txt' },
    { output: '../other' },
    { target: 'hidden' },
    { confirm: 'wrong' },
  ])
    await assert.rejects(request('restore', { ...b, ...change }))
  await request('restore', { ...b, overwrite: true })
  const restored = calls.filter((c) => c.method === 'restore')
  assert.equal(restored.length, 1)
  assert.equal(restored[0].p.dest_path, '/Rescue/copy.txt')
  assert.equal(restored[0].p.overwrite, false)
})

test('Cloud Sync returns only the selected tasks and cannot pause all connections', async () => {
  const { request, calls } = harness((_api, method) => {
    if (method === 'list_conn')
      return { conn: [{ id: 9, task_name: 'Design', status: 'syncing', user_id: 'private' }] }
    if (method === 'list_sess')
      return {
        sess: [
          { conn_id: 7, sess_id: 2, local_sync_path: '/Secret' },
          { conn_id: 9, sess_id: 5, local_sync_path: '/Design', remote_folder_id: 'private' },
        ],
      }
    return {}
  })
  const identity = { id: 9, name: 'Design', status: 'syncing', confirm: 'Design' }
  assert.deepEqual(await request('connections'), [
    { id: 9, name: 'Design', status: 'syncing', pending: null },
  ])
  const tasks: any = await request('syncTasks', identity)
  assert.equal(tasks.length, 1)
  assert.equal(tasks[0].local, '/Design')
  assert.equal('remote_folder_id' in tasks[0], false)
  for (const patch of [
    { id: -1 },
    { id: undefined },
    { id: '9' },
    { name: 'Other' },
    { confirm: '' },
    { status: 'error' },
  ])
    await assert.rejects(request('pause', { ...identity, ...patch }))
  assert.equal(
    calls.some((c) => c.method === 'pause'),
    false,
  )
  await request('pause', identity)
  assert.deepEqual(calls.at(-1), {
    api: 'SYNO.CloudSync',
    method: 'pause',
    version: 1,
    p: { connection_id: 9 },
  })
})

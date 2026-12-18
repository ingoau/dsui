import assert from 'node:assert/strict'
import test from 'node:test'
import type { DSM } from '../server/dsm.ts'
import { protection, type ProtectionStorage } from '../server/protection.ts'

function rig() {
  const disks = [1, 2, 3].map((i) => ({
    id: 'slot' + i,
    name: 'Drive ' + i,
    device: '/dev/sata' + i,
    serial: 'private' + i,
    smart_test_support: true,
    size_total: '4000000000000',
    used_by: i === 3 ? '' : 'pool_1',
    overview_status: 'normal',
    status: i === 3 ? 'not_use' : 'normal',
    portType: 'normal',
    diskType: 'SATA',
    action: { selectable: true },
    container: { type: 'internal' },
    is4Kn: false,
    isSsd: false,
  }))
  const pool = {
    id: 'pool_1',
    disks: ['slot1', 'slot2'],
    name: 'Storage pool 1',
    status: 'normal',
    minimal_disk_size: 4000000000000,
    device_type: 'shr',
    can_do: { disk_replace: true, repair: 0 },
    data_scrubbing: { can_do_manual: true },
    scrubbingStatus: 'idle',
    is_actioning: false,
    progress: { percent: '-1' },
  }
  const calls: { api: string; method: string; params: unknown }[] = []
  const client = {
    call: async (api: string, method: string, params: any) => {
      if (method === 'load_info') return { disks, storagePools: [pool], volumes: [] }
      if (method === 'get_smart_test_log')
        return { testInfo: [{ testing: false, latest_test_result: 'completed', remain: '-1' }] }
      if (method === 'list') return { items: [{ task_name: 'Weekly', enabled: true, can_run: true, id: 4 }] }
      calls.push({ api, method, params })
      return {}
    },
  } as DSM
  const request = (op: string, b: any = {}) => protection(client, op, b)
  const inventory = async () => (await request('storage')) as ProtectionStorage
  const plan = async () => {
    const { pools, drives } = await inventory()
    const p = pools[0],
      d = drives[2]
    return {
      id: p.id,
      revision: p.revision,
      source: 'slot1',
      target: d.id,
      targetRevision: d.revision,
      erase: true,
      confirm: 'ERASE Drive 3',
    }
  }
  return { pool, disks, request, inventory, calls, plan }
}

test('SMART operations derive the device from inventory and require a matching test state', async () => {
  const { inventory, request, calls, disks } = rig()
  const view = await inventory()
  assert.equal(view.pools[0].progress, null)
  assert.equal(JSON.stringify(view).includes('private'), false)
  assert.equal(JSON.stringify(view).includes('/dev'), false)
  const body = {
    id: 'slot1',
    revision: view.drives[0].revision,
    confirm: 'Drive 1',
    kind: 'quick',
    device: '/dev/sata3',
  }
  await assert.rejects(request('test', { ...body, kind: 'stop' }), /state changed/)
  await assert.rejects(request('test', { ...body, kind: 'delete' }), /valid/)
  await request('test', body)
  disks[0].serial = 'swapped'
  await assert.rejects(request('test', body), /Drive changed/)
  assert.deepEqual(calls, [
    {
      api: 'SYNO.Core.Storage.Disk',
      method: 'do_smart_test',
      params: { device: '/dev/sata1', type: 'quick' },
    },
  ])
})

test('SMART scheduler only runs the named DSM task', async () => {
  const { request, calls } = rig()
  const b = { name: 'Weekly', id: '4', confirm: 'Weekly', tasks: [1, 2] }
  await assert.rejects(request('runTest', { ...b, name: 'Other' }))
  await request('runTest', b)
  assert.deepEqual(calls, [
    { api: 'SYNO.Storage.CGI.Smart.Scheduler', method: 'run', params: { tasks: [4] } },
  ])
})

test('Manual scrub observes busy state, availability and the current progress phase', async () => {
  const { request, calls, pool, plan } = rig()
  const b = { ...(await plan()), confirm: 'Storage pool 1', status: 'idle', kind: 'start', force: true }
  pool.is_actioning = true
  await assert.rejects(request('scrub', b))
  pool.is_actioning = false
  pool.data_scrubbing.can_do_manual = false
  await assert.rejects(request('scrub', b))
  pool.data_scrubbing.can_do_manual = true
  await request('scrub', b)
  assert.deepEqual(calls, [
    { api: 'SYNO.Storage.CGI.Pool', method: 'data_scrubbing', params: { space_id: pool.id, force: false } },
  ])
  pool.scrubbingStatus = 'manual_running'
  await assert.rejects(request('scrub', b))
  await request('scrub', { ...b, status: pool.scrubbingStatus, kind: 'pause' })
  assert.equal(calls[1].method, 'pause_data_scrubbing')
  pool.scrubbingStatus = 'paused'
  await request('scrub', { ...b, status: pool.scrubbingStatus, kind: 'resume' })
  assert.equal(calls[2].method, 'data_scrubbing')
})

test('Replacement revalidates destination serial, member topology, drive compatibility and erase confirmation', async () => {
  const { request, calls, pool, disks, plan } = rig()
  const b = await plan()
  for (const patch of [{ erase: false }, { confirm: 'Drive 3' }, { source: 'slot3' }, { target: 'slot2' }])
    await assert.rejects(request('replace', { ...b, ...patch }))
  for (const patch of [
    { serial: 'swapped' },
    { used_by: 'hotspare' },
    { is4Kn: true },
    { size_total: '5' },
    { isSsd: true },
    { status: 'data_detected' },
    { action: { selectable: false } },
  ]) {
    const saved = disks[2]
    disks[2] = { ...saved, ...patch }
    await assert.rejects(request('replace', b))
    disks[2] = saved
  }
  pool.can_do.disk_replace = false
  await assert.rejects(request('replace', b))
  pool.can_do.disk_replace = true
  await request('replace', { ...b, force: true, diskGroups: ['other'] })
  pool.disks.reverse()
  await assert.rejects(request('replace', b))
  assert.deepEqual(calls, [
    {
      api: 'SYNO.Storage.CGI.Pool',
      method: 'replace',
      params: {
        space_id: pool.id,
        force: false,
        diskGroups: [],
        do_expand_child_volume: false,
        convert_shr_to_pool: false,
        replace_info: [{ src: 'slot1', dst: 'slot3' }],
      },
    },
  ])
})

test('RAID repair only uses one healthy, unassigned disk for a repairable degraded pool', async () => {
  const { request, calls, pool, plan } = rig()
  await assert.rejects(request('repair', await plan()))
  pool.status = 'degrade'
  await assert.rejects(request('repair', await plan()))
  pool.can_do.repair = 1
  const b = await plan()
  await assert.rejects(request('replace', b))
  await request('repair', b)
  assert.deepEqual(calls, [
    {
      api: 'SYNO.Storage.CGI.Pool',
      method: 'repair',
      params: {
        space_id: pool.id,
        force: false,
        diskGroups: [],
        do_expand_child_volume: false,
        convert_shr_to_pool: false,
        disk_id: ['slot3'],
        do_fast_repair: false,
      },
    },
  ])
})

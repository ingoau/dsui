import { createHash } from 'node:crypto'
import { DSM, HttpError, reads } from './dsm.ts'

const diskApi = 'SYNO.Core.Storage.Disk'
const poolApi = 'SYNO.Storage.CGI.Pool'
type Fields = Record<string, unknown>

function requireState(ok: unknown, reason: string): asserts ok {
  if (!ok) throw new HttpError(409, reason)
}

function number(value: unknown) {
  return (typeof value === 'number' || (typeof value === 'string' && value.trim() !== '')) &&
    Number.isFinite(Number(value)) &&
    Number(value) >= 0
    ? Number(value)
    : null
}
function text(value: unknown) {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : ''
}
function revision(...identifiers: unknown[]) {
  return createHash('sha256').update(JSON.stringify(identifiers)).digest('hex')
}

// Use load_info for a fresh view of all members and idle disks in a single call.
// Keep serials and raw device paths local to the gateway. A swapped drive must
// invalidate an open repair dialog even if its slot, model and size match.
async function inventory(c: DSM) {
  const data = await c.call(...reads.storage)
  requireState(
    Array.isArray(data.disks) && Array.isArray(data.volumes) && Array.isArray(data.storagePools ?? []),
    'DSM returned an incomplete storage inventory.',
  )
  const disks: any[] = data.disks
  const drives = disks.map((d) => ({
    id: text(d.id),
    revision: revision(d.id, d.serial, d.model, d.size_total, d.used_by),
    name: text(d.name || d.longName || d.id),
    model: text(d.model),
    size: number(d.size_total),
    status: text(d.status),
    smart: text(d.smart_status),
    bad: number(d.unc),
    temp: number(d.temp),
    pool: text(d.used_by),
    testable:
      !!d.device &&
      d.smart_test_support === true &&
      d.port_status !== 'disabled' &&
      !d.is_erasing &&
      !d.perf_testing &&
      !d.ihm_testing,
    testing: !!d.smart_testing,
    eligible:
      !!d.id &&
      !!text(d.serial) &&
      d.used_by === '' &&
      d.portType === 'normal' &&
      d.port_status !== 'disabled' &&
      d.container?.type === 'internal' &&
      d.disk_location !== 'System' &&
      d.action?.selectable === true &&
      !d.action.alert &&
      d.overview_status === 'normal' &&
      ['not_use', 'sys_partition_normal'].includes(d.status) &&
      !d.is_erasing &&
      !d.perf_testing &&
      !d.smart_testing &&
      !d.ihm_testing &&
      d.firmware_status !== 'upgrading',
  }))
  const pools = ((data.storagePools ?? []) as any[]).map((p, i) => {
    const members: string[] = Array.isArray(p.disks)
      ? p.disks.map((d: any) => text(d.id ?? d))
      : drives.filter((d) => d.pool === p.id).map((d) => d.id)
    const peers = disks.filter((d) => members.includes(d.id))
    const status = text(p.summary_status || p.status)
    const busy = !!p.is_actioning || !!p.is_backgroundbuilding || !!p.is_unassembled_pool
    const minimum = number(p.minimal_disk_size || p.minimal_spare_size)
    const scrubbing = text(p.scrubbingStatus || p.data_scrubbing?.status || p.data_scrubbing)
    const raid = text(p.device_type || p.raid_type || p.raidType)
    const requiresFsck =
      !!p.fsck_suggested ||
      (Array.isArray(p.suggestions) && p.suggestions.some((s: any) => text(s?.str).includes('fsck')))
    const simple =
      !!p.id &&
      !busy &&
      !p.is_unassembled_pool &&
      !(p.raidType === 'single' && p.deploy_path) &&
      !p.is_action_locked &&
      !requiresFsck &&
      !(p.raids?.length > 1 && !raid.includes('shr')) &&
      peers.length > 0 &&
      peers.length === members.length &&
      peers.every((d) => !!text(d.serial) && !d.smart_testing) &&
      !['manual_running', 'kernel_running', 'paused', 'schedule_running'].includes(scrubbing)
    // DSM's backend must still perform its own geometry and compatibility checks.
    const candidates = drives
      .filter(
        (d, k) =>
          d.eligible &&
          !members.includes(d.id) &&
          !!minimum &&
          !!d.size &&
          d.size >= minimum &&
          peers.every(
            (peer) =>
              !!peer.diskType &&
              peer.diskType === disks[k].diskType &&
              typeof peer.isSsd === 'boolean' &&
              peer.isSsd === disks[k].isSsd &&
              typeof peer.is4Kn === 'boolean' &&
              peer.is4Kn === disks[k].is4Kn,
          ),
      )
      .map((d) => d.id)
    return {
      id: text(p.id),
      name: text(p.display_name) || 'Storage pool ' + (i + 1),
      status,
      raid,
      size: number(p.size?.total),
      used: number(p.size?.used),
      busy,
      last: number(p.last_done_time),
      next: number(p.next_schedule_time),
      scheduled: typeof p.is_scheduled === 'boolean' ? p.is_scheduled : null,
      scrubbing,
      progress: number(p.progress?.percent ?? p.progress),
      members,
      minimum,
      repairAction: text(p.repair_action),
      volumes: (data.volumes as any[])
        .filter((v) => v.pool_path === p.id || (v.pool_path === p.pool_path && p.pool_path))
        .map((v) => ({ name: text(v.display_name || v.id), status: text(v.status), fs: text(v.fs_type) })),
      canScrub: !!p.id && p.data_scrubbing?.can_do_manual === true && !p.is_unassembled_pool && !requiresFsck,
      canRepair:
        simple &&
        ['degrade', 'degraded'].includes(status) &&
        Number.isInteger(p.can_do?.repair) &&
        p.can_do.repair > 0,
      canReplace:
        simple &&
        !p.space_status?.show_danger &&
        status === 'normal' &&
        members.length > 1 &&
        p.can_do?.disk_replace === true,
      candidates,
      revision: revision(
        p.id,
        p.space_uuid,
        raid,
        status,
        members,
        peers.map((d) => d.serial),
        drives.filter((d) => candidates.includes(d.id)).map((d) => d.revision),
      ),
    }
  })
  return { view: { drives, pools }, disks }
}

export type ProtectionStorage = Awaited<ReturnType<typeof inventory>>['view']

async function testStatus(c: DSM, device: string) {
  const result = await c.call(diskApi, 'get_smart_test_log', { device }, 1)
  const log = result.testInfo?.[0]
  requireState(log && typeof log.testing === 'boolean', 'DSM returned no readable S.M.A.R.T. status.')
  return {
    testing: log.testing,
    remaining: number(log.remain),
    quick: number(log.quickTime),
    extended: number(log.extendTime),
    result: text(log.latest_test_result),
  }
}
export type TestLog = Awaited<ReturnType<typeof testStatus>>

export async function storageAction(c: DSM, op: string, b: Fields) {
  const { view, disks } = await inventory(c)
  if (op === 'storage') return view
  if (op === 'testLog' || op === 'test') {
    const i = view.drives.findIndex((d) => !!d.id && d.id === b.id && d.revision === b.revision)
    const drive = view.drives[i]
    requireState(drive?.testable, 'Drive changed or does not support testing. Refresh the inventory.')
    const device = disks[i].device
    const status = await testStatus(c, device)
    if (op === 'testLog') return status
    requireState(drive.name && b.confirm === drive.name, 'Type the selected drive name to confirm.')
    const type = b.kind
    requireState(type === 'quick' || type === 'extend' || type === 'stop', 'Choose a valid S.M.A.R.T. test.')
    requireState(status.testing === (type === 'stop'), 'The S.M.A.R.T. test state changed. Refresh first.')
    await c.call(diskApi, 'do_smart_test', { device, type }, 1)
    return { submitted: true }
  }
  const pool = view.pools.find((p) => !!p.id && p.id === b.id && p.revision === b.revision)
  requireState(pool, 'Storage pool changed. Refresh first.')
  const space_id = pool.id
  if (op === 'scrub') {
    requireState(
      b.confirm === pool.name && b.status === pool.scrubbing,
      'Confirm the current scrub status and pool name.',
    )
    const running = ['manual_running', 'kernel_running'].includes(pool.scrubbing)
    const paused = pool.scrubbing === 'paused'
    if (b.kind === 'start' || b.kind === 'resume') {
      requireState(
        pool.canScrub &&
          !running &&
          (b.kind === 'resume' ? paused : !paused && !pool.busy && pool.status === 'normal'),
        'Manual scrubbing is unavailable for this pool.',
      )
      await c.call(poolApi, 'data_scrubbing', { space_id, force: false }, 1)
    } else if (b.kind === 'pause' && running) {
      await c.call(poolApi, 'pause_data_scrubbing', { space_id }, 1)
    } else if (b.kind === 'cancel' && (running || paused)) {
      await c.call(poolApi, 'cancel_data_scrubbing', { space_id }, 1)
    } else throw new HttpError(400, 'Choose an available scrubbing action.')
    return { submitted: true }
  }
  requireState(
    op === 'repair' ? pool.canRepair : op === 'replace' && pool.canReplace,
    'DSM does not permit this operation for the current pool.',
  )
  const target = view.drives.find((d) => d.id === b.target && d.revision === b.targetRevision)
  requireState(
    target?.eligible &&
      pool.candidates.includes(target.id) &&
      !view.pools.some((p) => p.members.includes(target.id)),
    'Destination drive changed, is in use or is incompatible.',
  )
  requireState(
    b.confirm === 'ERASE ' + target.name && b.erase === true,
    'Confirm erasing all data on the destination drive.',
  )
  // Single-drive operations only. Never auto-expand, force a failed check,
  // enable fast repair, or allow client-supplied RAID groups.
  const params = {
    space_id,
    force: false,
    diskGroups: [],
    do_expand_child_volume: false,
    ...(pool.raid.includes('shr') ? { convert_shr_to_pool: false } : {}),
  }
  if (op === 'repair') {
    await c.call(poolApi, 'repair', { ...params, disk_id: [target.id], do_fast_repair: false }, 1)
  } else {
    const source = view.drives.find(
      (d) => d.id === b.source && d.pool === pool.id && pool.members.includes(d.id),
    )
    requireState(
      source && source.size && target.size && target.size >= source.size,
      'Choose a pool member and an equal or larger destination.',
    )
    await c.call(poolApi, 'replace', { ...params, replace_info: [{ src: source.id, dst: target.id }] }, 1)
  }
  return { submitted: true }
}

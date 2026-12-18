import { DSM, HttpError, reads } from './dsm.ts'

const snapshot = 'SYNO.Core.Share.Snapshot'
const hyper = 'SYNO.Backup.Task'
const explorer = 'SYNO.SDS.Backup.Client.Explore.File'
const scheduler = 'SYNO.Storage.CGI.Smart.Scheduler'
const cloud = 'SYNO.CloudSync'
type Fields = Record<string, unknown>

function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new HttpError(400, message)
}

function component(value: unknown): string {
  check(
    typeof value === 'string' &&
      value.length > 0 &&
      value.length <= 255 &&
      !/[\\/\x00-\x1f]/.test(value) &&
      value !== '.' &&
      value !== '..',
    'Choose a valid item.',
  )
  return value
}

function relative(path: unknown): string {
  check(typeof path === 'string' && path.length <= 4096, 'Invalid relative path.')
  return path.split('/').map(component).join('/')
}

function confirm(body: Fields, target: string) {
  check(body.confirm === target, 'Type the target name exactly to confirm.')
}
function list(value: unknown): any[] {
  if (!Array.isArray(value)) throw new HttpError(502, 'Unexpected list from DSM.')
  return value
}

function text(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : ''
}
function number(value: unknown): number | null {
  return text(value) !== '' && Number.isFinite(Number(value)) ? Number(value) : null
}

function modelSchedule(schedule: any) {
  if (!schedule) return null
  return {
    date: text(schedule.date),
    hour: number(schedule.hour),
    minute: number(schedule.min),
    days: text(schedule.week_name),
    type: number(schedule.date_type),
    repeat: number(schedule.repeat),
  }
}

async function getStorage(c: DSM) {
  const data = await c.call(...reads.storage)
  const drives = list(data.disks).map((d) => ({
    id: text(d.id),
    name: text(d.name || d.longName || d.id),
    model: text(d.model),
    size: number(d.size_total),
    status: text(d.status),
    smart: text(d.smart_status),
    bad: number(d.unc),
    temp: number(d.temp),
    pool: text(d.used_by),
  }))
  const pools = list(data.storagePools ?? []).map((p, i) => ({
    id: text(p.id),
    name: text(p.display_name) || 'Storage pool ' + (i + 1),
    status: text(p.status),
    raid: text(p.raid_type || p.device_type || p.raidType),
    size: number(p.size?.total),
    used: number(p.size?.used),
    busy: !!p.is_actioning || !!p.is_backgroundbuilding,
    last: number(p.last_done_time),
    next: number(p.next_schedule_time),
    scheduled: typeof p.is_scheduled === 'boolean' ? p.is_scheduled : null,
    scrubbing: text(p.scrubbingStatus || p.data_scrubbing),
    progress: number(p.progress?.percent ?? p.progress),
    members: Array.isArray(p.disks)
      ? p.disks.map((d: any) => text(d.id ?? d))
      : drives.filter((d) => d.pool === p.id).map((d) => d.id),
    minimum: number(p.minimal_spare_size || p.minimal_disk_size),
    repairAction: text(p.repair_action),
    volumes: list(data.volumes)
      .filter((v) => v.pool_path === p.id || (v.pool_path === p.pool_path && p.pool_path))
      .map((v) => ({ name: text(v.display_name || v.id), status: text(v.status), fs: text(v.fs_type) })),
  }))
  return { pools, drives }
}

async function connections(c: DSM) {
  const data = await c.call(cloud, 'list_conn', { is_tray: false, group_by: 'group_by_user' }, 1)
  // list_conn may include account details. Expose the task label and state only.
  return list(data.conn).map((item) => ({
    id: number(item.id),
    name: text(item.task_display_name || item.task_name),
    status: text(item.status),
    pending: number(item.unfinished_files),
  }))
}

async function syncAction(c: DSM, action: 'syncTasks' | 'pause' | 'resume', b: Fields) {
  // Cloud Sync reserves -1 (and an omitted id) for all connections.
  check(
    typeof b.id === 'number' && Number.isSafeInteger(b.id) && b.id >= 0,
    'Choose a Cloud Sync connection.',
  )
  const found = (await connections(c)).find((item) => item.id === b.id && item.name && item.name === b.name)
  check(found, 'Cloud Sync connection changed. Refresh first.')
  const connection_id = b.id
  if (action === 'syncTasks') {
    const { sess } = await c.call(cloud, 'list_sess', { connection_id }, 1)
    return list(sess)
      .filter((item) => number(item.conn_id) === connection_id)
      .map((item) => ({
        id: text(item.sess_id),
        local: text(item.local_sync_path),
        remote: text(item.remote_sync_path),
        direction: text(item.sync_direction),
        status: text(item.sync_status),
        error: number(item.error),
      }))
  }
  confirm(b, found.name)
  check(found.status === b.status, 'Connection status changed. Refresh first.')
  await c.call(cloud, action, { connection_id }, 1)
  return { submitted: true }
}

export type SyncConnection = Awaited<ReturnType<typeof connections>>[number]
export type SyncTask = Extract<Awaited<ReturnType<typeof syncAction>>, unknown[]>[number]
async function getSchedules(c: DSM) {
  const data = await c.call(scheduler, 'list')
  return list(data.items).map((s, i) => ({
    id: text(s.id ?? s.basic?.id),
    name: text(s.name || s.basic?.name) || 'Test ' + (i + 1),
    enabled: s.enable ?? s.basic?.enable ?? null,
    schedule: modelSchedule(s.schedule),
    type: text(s.type ?? s.app?.test_type),
  }))
}

async function getTasks(c: DSM) {
  const data = await c.call(
    hyper,
    'list',
    { sort_by: 'name', additional: ['last_bkp_time', 'last_bkp_result'], node: 'module_root' },
    1,
  )
  return {
    restoring: !!(
      data.is_restoring ||
      data.is_lun_restoring ||
      data.is_data_restoring ||
      data.is_snapshot_restoring
    ),
    tasks: list(data.task_list).map((t) => ({
      name: text(t.name),
      id: number(t.task_id),
      last: text(t.last_bkp_end_time || t.last_bkp_time),
      result: text(t.last_bkp_result),
      type: text(t.data_type),
      encrypted: !!t.data_enc,
    })),
  }
}

async function task(c: DSM, b: Fields) {
  const tasks = await getTasks(c)
  const current = tasks.tasks.find((t) => t.id !== null && t.id === b.id && t.name === b.name)
  check(current, 'Task changed or no longer available. Refresh first.')
  return { task_id: current.id!, busy: tasks.restoring, name: current.name }
}

async function versions(c: DSM, id: number) {
  const data = await c.call(
    'SYNO.Backup.Version',
    'list',
    { task_id: id, limit: -1, offset: 0, sort_direction: 'desc', filter_name: 'success' },
    2,
  )
  return list(data.version_info_list).map((v) => ({
    id: text(v.version_id),
    name: text(v.complete_time_local || v.name || v.start_time_local),
    locked: !!v.locked,
  }))
}

// Never return raw source credentials, repository details or package configuration.
async function explore(c: DSM, task_id: number, version_id: string, folder: string) {
  const input = {
    task_id,
    version_id,
    backend: 'HyperBackup-backend',
    filter_keyword: '',
    filter_type: 'any',
    filter_size_option: 'any',
    filter_size: 0,
    filter_date_from: 0,
    filter_date_to: 0,
  }
  const data = await c.call(explorer, 'list', { ...input, node: folder || '@pathRoot' }, 1)
  const items = list(data)
    .filter((v) => v.type === 'Folder' || v.type === 'File')
    .map((v) => ({
      name: text(v.name),
      path: text(v.path),
      folder: v.type === 'Folder',
      size: number(v.size),
    }))
  return { input, items }
}

async function recovery(c: DSM, op: string, b: Fields) {
  const { task_id, name, busy } = await task(c, b)
  if (op === 'versions') return versions(c, task_id)
  if (op === 'status') {
    const status = await c.call(
      hyper,
      'status',
      {
        task_id,
        additional: ['last_bkp_time', 'last_bkp_result', 'next_bkp_time', 'last_bkp_success_version'],
      },
      1,
    )
    return {
      last: text(status.last_bkp_end_time || status.last_bkp_time),
      success: text(status.last_bkp_success_time),
      next: text(status.next_bkp_time),
      result: text(status.last_bkp_result),
      check: text(status.last_detect_time),
      error: text(status.last_bkp_error_code),
    }
  }
  if (op === 'run' || op === 'verify') {
    confirm(b, name)
    check(!busy, 'Restore in progress. Wait for it to finish.')
    if (op === 'run') await c.call(hyper, 'backup', { task_id }, 1)
    else await c.call('SYNO.Backup.Target', 'error_detect', { task_id }, 1)
    return { submitted: true }
  }
  const version = component(b.version)
  const folder = b.folder === '' ? '' : relative(b.folder)
  const { input, items } = await explore(c, task_id, version, folder)
  if (op === 'explore') return items
  check(!busy, 'Another restore is in progress.')
  const path = relative(b.path)
  const file = items.find((i) => !i.folder && i.path === path)
  check(file && path === (folder ? folder + '/' : '') + file.name, 'The selected backup file changed.')
  confirm(b, file.name)
  const knownVersions = await versions(c, task_id)
  check(
    knownVersions.some((v) => v.id === version),
    'The selected version is unavailable.',
  )
  const target = component(b.target)
  const roots = await c.call('SYNO.FileStation.List', 'list_share', {}, 2)
  check(
    list(roots.shares).some((r) => r.path === '/' + target),
    'Choose a visible destination share.',
  )
  const dest_path = '/' + target + '/' + component(b.output)
  const result = await c.call(
    explorer,
    'restore',
    { ...input, source_path: path, dest_path, overwrite: false },
    1,
  )
  if (!result.restore_id)
    throw new HttpError(502, 'DSM did not return a restore ID. Check Hyper Backup before retrying.')
  return { submitted: true, id: text(result.restore_id) }
}

async function getSchedule(c: DSM, share: string) {
  const data = await c.call(snapshot, 'get_schedule', { name: share }, 1)
  check(typeof data.enable_snapshot_schedule === 'boolean', 'No readable snapshot schedule for this share.')
  return {
    enabled: data.enable_snapshot_schedule,
    id: number(data.task_id),
    schedule: modelSchedule(data.schedule),
  }
}

async function snapshots(c: DSM, name: string) {
  const data = await c.call(
    snapshot,
    'list',
    { name, additional: ['schedule_snapshot'], offset: 0, limit: -1 },
    2,
  )
  return list(data.snapshots).map((s) => ({
    time: text(s.time),
    description: text(s.desc),
    scheduled: !!s.schedule_snapshot,
    locked: !!(s.worm_lock || s.lock),
  }))
}

function timing(b: Fields) {
  check(
    typeof b.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(b.time),
    'Choose a time in the NAS time zone.',
  )
  check(
    typeof b.days === 'string' && (/^[0-6]$/.test(b.days) || b.days === '0,1,2,3,4,5,6'),
    'Choose daily or one day of the week.',
  )
  const [hour, min] = b.time.split(':').map(Number)
  const date = new Date().toISOString().slice(0, 10).replaceAll('-', '/')
  return {
    date,
    date_type: 0,
    week_name: b.days,
    hour,
    min,
    repeat: 0,
    repeat_hour: 0,
    repeat_min: 0,
    last_work_hour: hour,
    monthly_week: [],
  }
}

async function shareAction(c: DSM, op: string, b: Fields) {
  const name = component(b.share)
  if (op === 'snapshots') return snapshots(c, name)
  if (op === 'schedule') return getSchedule(c, name)
  confirm(b, name)
  if (op === 'capture') {
    check(typeof b.note === 'string' && b.note.length <= 128, 'Limit the description to 128 characters.')
    const id = await c.call(snapshot, 'create', { name, snapinfo: { desc: b.note, lock: false } }, 1)
    return { submitted: true, id: text(id) }
  }
  const current = await getSchedule(c, name)
  check(
    JSON.stringify(current) === JSON.stringify(b.previous),
    'Schedule changed. Refresh before replacing it.',
  )
  check(current.id !== null && Number.isInteger(current.id), 'DSM did not provide a task identifier.')
  check(typeof b.enabled === 'boolean', 'Choose whether to enable this schedule.')
  const schedule = timing(b)
  await c.call(
    snapshot,
    'set_schedule',
    { name, task_id: current.id, enable_snapshot_schedule: b.enabled, schedule },
    1,
  )
  const saved = await getSchedule(c, name)
  if (
    saved.enabled !== b.enabled ||
    (saved.enabled &&
      (saved.schedule?.hour !== schedule.hour ||
        saved.schedule?.minute !== schedule.min ||
        saved.schedule?.days !== schedule.week_name))
  ) {
    throw new HttpError(409, 'DSM did not confirm the requested snapshot schedule. Reload to check it.')
  }
  return saved
}

export type ProtectionStorage = Awaited<ReturnType<typeof getStorage>>
export type DriveInfo = ProtectionStorage['drives'][number]
export type PoolInfo = ProtectionStorage['pools'][number]
export type TestPlan = Awaited<ReturnType<typeof getSchedules>>[number]
export type BackupInfo = Awaited<ReturnType<typeof getTasks>>
export type BackupTask = BackupInfo['tasks'][number]
export type BackupItem = Awaited<ReturnType<typeof explore>>['items'][number]
export type VersionInfo = Awaited<ReturnType<typeof versions>>[number]
export type SnapshotInfo = Awaited<ReturnType<typeof snapshots>>[number]
export type SharePlan = Awaited<ReturnType<typeof getSchedule>>

export async function protection(c: DSM, op: string, b: Fields) {
  switch (op) {
    case 'connections':
      return connections(c)
    case 'syncTasks':
    case 'pause':
    case 'resume':
      return syncAction(c, op, b)
    case 'storage':
      return getStorage(c)
    case 'tests':
      return getSchedules(c)
    case 'tasks':
      return getTasks(c)
    case 'versions':
    case 'status':
    case 'run':
    case 'verify':
    case 'explore':
    case 'restore':
      return recovery(c, op, b)
    case 'schedule':
    case 'snapshots':
    case 'capture':
    case 'saveSchedule':
      return shareAction(c, op, b)
    default:
      throw new HttpError(404, 'Unknown protection operation.')
  }
}

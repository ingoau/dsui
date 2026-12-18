import { DSM, HttpError } from './dsm.ts'
import { storageAction, type ProtectionStorage } from './storage.ts'
export type { ProtectionStorage, TestLog } from './storage.ts'

const snapshot = 'SYNO.Core.Share.Snapshot'
const hyper = 'SYNO.Backup.Task'
const explorer = 'SYNO.SDS.Backup.Client.Explore.File'
const folderTree = 'SYNO.SDS.Backup.Client.Explore.Folder'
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
    name: text(s.task_name || s.name || s.basic?.name) || 'Test ' + (i + 1),
    enabled: s.enabled ?? s.enable ?? s.basic?.enable ?? null,
    runnable: s.can_run === true,
    next: text(s.next_trigger_time),
    schedule: modelSchedule(s.schedule),
    type: text(s.type ?? s.app?.test_type ?? s.action),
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
    name: text(v.complete_time_local || v.name || v.start_time_local || v.timestamp),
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
  // Hyper Backup exposes the share list via Explore.Folder. Explore.File
  // returns a different envelope and requires a path relative to that root.
  const data = await c.call(
    folder ? explorer : folderTree,
    'list',
    { ...input, node: folder || '@pathRoot', limit: -1, offset: 0 },
    1,
  )
  const items = list(data.files ?? data)
    .filter((v) => !v.is_bad && (!folder || v.type === 'Folder' || v.type === 'File'))
    .map((v) => ({
      name: component(v.name),
      path: relative(v.path),
      folder: !folder || v.type === 'Folder',
      size: number(v.size),
    }))
  return { input, items }
}

// File Station paths ("/Documents") and the paths used by Hyper Backup
// ("/volume1/Documents") are different. Resolve the latter on the server,
// never from user input. Restrict restore targets to writable local shares.
async function destinations(c: DSM) {
  const roots = await c.call(
    'SYNO.Core.File',
    'list',
    {
      folder_path: '/',
      superuser: false,
      status_filter: 'valid',
      filetype: 'dir',
      additional: ['real_path', 'mount_point_type'],
      support_enum_cold_storage: true,
    },
    1,
  )
  return list(roots)
    .filter(
      (r) =>
        r.right === 'RW' &&
        !r.mountType &&
        typeof r.spath === 'string' &&
        /^\/volume\d+\/[^/]+$/.test(r.path) &&
        r.path.split('/').at(-1) === r.spath.replace(/^\//, ''),
    )
    .map((r) => ({ target: component(r.spath.replace(/^\//, '')), path: String(r.path) }))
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
    else await c.call('SYNO.Backup.Target', 'error_detect', { task_id, detect_data: false }, 1)
    return { submitted: true }
  }
  const version = component(b.version)
  const folder = b.folder === '' ? '' : relative(b.folder)
  const { input, items } = await explore(c, task_id, version, folder)
  if (op === 'explore') return items
  check(!busy, 'Another restore is in progress.')
  const path = relative(b.path)
  const file = items.find((i) => i.path === path && (b.folderItem === true) === i.folder)
  check(file && path === (folder ? folder + '/' : '') + file.name, 'The selected backup file changed.')
  confirm(b, file.name)
  const knownVersions = await versions(c, task_id)
  check(
    knownVersions.some((v) => v.id === version),
    'The selected version is unavailable.',
  )
  const target = component(b.target)
  check(b.output === undefined, 'Hyper Backup restores the original file name.')
  const root = (await destinations(c)).find((d) => d.target === target)
  check(root, 'Choose a writable destination share.')
  // Hyper Backup's restore method is for in-place replacement. Copy always
  // restores into the selected directory with the original filename.
  await c.call(
    explorer,
    'copy',
    { ...input, node: folder, action: 'copy', source_path: [path], dest_path: root.path, overwrite: false },
    1,
  )
  return { submitted: true }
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
    {
      name,
      filter: { attr: ['!hide==true'] },
      additional: ['desc', 'lock', 'schedule_snapshot'],
      offset: 0,
      limit: -1,
    },
    2,
  )
  return list(data.snapshots)
    .filter((s) => !s.hide)
    .map((s) => ({
      time: text(s.time),
      description: text(s.desc),
      scheduled: !!s.schedule_snapshot,
      locked: !!(s.worm_lock || s.lock),
      immutable: !!s.worm_lock,
    }))
}

async function snapshotVisibility(c: DSM, name: string) {
  const result = await c.call(
    snapshot,
    'get_share_conf',
    { name, sharesnapinfo: ['enable_snapshot_browsing'] },
    1,
  )
  check(typeof result.enable_snapshot_browsing === 'boolean', 'DSM did not report snapshot visibility.')
  return result.enable_snapshot_browsing as boolean
}

async function rollback(c: DSM, name: string, b: Fields) {
  confirm(b, 'RESTORE ' + name)
  const time = component(b.time)
  const current = (await snapshots(c, name)).find((s) => s.time === time)
  check(current && b.description === current.description, 'Snapshot changed. Refresh before restoring.')
  const checkResult = await c.call(snapshot, 'check_shareconf', { name, snapshot: time }, 1)
  check(
    checkResult.need_update_quota === false,
    'Review quota settings in Snapshot Replication before restoring.',
  )
  // Follow Snapshot Replication's safety-copy flow. Never proceed without
  // proving the locked safety snapshot exists, or change the share ACLs.
  const note = 'DSUI before restore ' + crypto.randomUUID()
  await c.call(snapshot, 'create', { name, snapinfo: { desc: note, lock: true } }, 1)
  check(
    (await snapshots(c, name)).some((s) => s.description === note && s.locked),
    'Safety snapshot unconfirmed. Restore stopped. Check Snapshot Replication.',
  )
  await c.call('SYNO.Core.Share', 'restore', { name, snapshot: time, restore_config: false }, 1)
  return { submitted: true }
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
  if (op === 'visibility') return snapshotVisibility(c, name)
  if (op === 'rollback') return rollback(c, name, b)
  if (op === 'editSnapshot' || op === 'deleteSnapshot') {
    const time = component(b.time)
    const item = (await snapshots(c, name)).find((s) => s.time === time)
    check(
      item && item.description === b.description && item.locked === b.wasLocked,
      'Snapshot changed. Refresh first.',
    )
    check(!item.immutable, 'This snapshot is immutable.')
    if (op === 'deleteSnapshot') {
      confirm(b, 'DELETE ' + name)
      check(!item.locked, 'Unlock the snapshot before deleting it.')
      await c.call(snapshot, 'delete', { name, snapshots: [time] }, 1)
    } else {
      confirm(b, name)
      check(
        typeof b.note === 'string' && b.note.length <= 128 && typeof b.locked === 'boolean',
        'Choose a valid description and lock setting.',
      )
      await c.call(snapshot, 'set', { name, snapshot: time, snapinfo: { desc: b.note, lock: b.locked } }, 1)
    }
    return { submitted: true }
  }
  confirm(b, name)
  if (op === 'setVisibility') {
    check(
      typeof b.enabled === 'boolean' && (await snapshotVisibility(c, name)) !== b.enabled,
      'Snapshot visibility changed. Refresh first.',
    )
    await c.call(
      snapshot,
      'set_share_conf',
      { name, sharesnapinfo: { enable_snapshot_browsing: b.enabled } },
      1,
    )
    check((await snapshotVisibility(c, name)) === b.enabled, 'DSM did not confirm snapshot visibility.')
    return { submitted: true }
  }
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
    case 'testLog':
    case 'test':
    case 'repair':
    case 'replace':
    case 'scrub':
      return storageAction(c, op, b)
    case 'tests':
      return getSchedules(c)
    case 'toggleTest': {
      const current = (await getSchedules(c)).find((t) => t.id === b.id && t.name === b.name)
      check(
        current &&
          /^\d+$/.test(current.id) &&
          typeof b.enabled === 'boolean' &&
          current.enabled === !b.enabled,
        'Test schedule changed. Refresh first.',
      )
      confirm(b, current.name)
      await c.call(scheduler, 'change_state', { tasks: [{ id: Number(current.id), enabled: b.enabled }] }, 1)
      return { submitted: true }
    }
    case 'runTest': {
      const plan = (await getSchedules(c)).find((s) => s.runnable && s.id === b.id && s.name === b.name)
      check(plan && /^\d+$/.test(plan.id), 'Choose a runnable S.M.A.R.T. task.')
      confirm(b, plan.name)
      await c.call(scheduler, 'run', { tasks: [Number(plan.id)] }, 1)
      return { submitted: true }
    }
    case 'tasks':
      return getTasks(c)
    case 'destinations':
      return (await destinations(c)).map((d) => d.target)
    case 'versions':
    case 'status':
    case 'run':
    case 'verify':
    case 'explore':
    case 'restore':
      return recovery(c, op, b)
    case 'schedule':
    case 'visibility':
    case 'setVisibility':
    case 'editSnapshot':
    case 'deleteSnapshot':
    case 'rollback':
    case 'snapshots':
    case 'capture':
    case 'saveSchedule':
      return shareAction(c, op, b)
    default:
      throw new HttpError(404, 'Unknown protection operation.')
  }
}

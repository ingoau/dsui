import { type DSM, HttpError } from './dsm.ts'

export type Unit = {
  id: string
  name: string
  image: string
  status: string
  up: string
  running: boolean
}
export type Usage = { name: string; cpu: number | null; memory: number | null }
export type ContainerImage = {
  id: string
  repository: string
  tags: string[]
  size: number | null
  created: string
  update: boolean
}
export type ProcessRow = {
  pid: number
  command: string
  cpu: number | null
  memory: number | null
  shared: number | null
  status: string
}
export type LogLine = { time: string; level: string; user: string; message: string }
export type LogPage = { items: LogLine[]; total: number }
export type Task = {
  id: number
  name: string
  owner: string
  realOwner: string
  type: string
  enabled: boolean
  next: string
  canRun: boolean
  canEdit: boolean
}
export type Run = { start: string; stop: string; code: string; type: string }
export type Power = {
  action: 'start' | 'shutdown'
  hour: number
  min: number
  weekdays: string
  enabled: boolean
}

const container = 'SYNO.Docker.Container'
const taskScheduler = 'SYNO.Core.TaskScheduler'
const powerSchedule = 'SYNO.Core.Hardware.PowerSchedule'

function requireValue(condition: unknown, message = 'Invalid parameters.'): asserts condition {
  if (!condition) throw new HttpError(400, message)
}
function list(data: any, key: string): any[] {
  const items = Array.isArray(data) ? data : data?.[key]
  if (!Array.isArray(items)) throw new HttpError(502, 'DSM did not return the expected ' + key + ' list.')
  return items
}
function numeric(n: unknown): number | null {
  if ((typeof n === 'string' && n.trim()) || typeof n === 'number') {
    const value = Number(n)
    if (Number.isFinite(value)) return value
  }
  return null
}
function label(v: unknown) {
  return typeof v === 'number' || typeof v === 'string' ? String(v) : ''
}
function containerName(v: unknown) {
  return label(v).replace(/^\//, '')
}
function dateLabel(v: unknown) {
  const n = numeric(v)
  if (n !== null && n > 1e8 && n < 1e14) return new Date(n > 1e11 ? n : n * 1000).toISOString()
  return label(v)
}

// Avoid forwarding environment, network, volume and command-line data.
async function containers(c: DSM): Promise<Unit[]> {
  const d = await c.call(container, 'list', { limit: -1, offset: 0, type: 'all' })
  return list(d, 'containers').map((x) => {
    const status = label(x.State?.Status ?? x.status)
    return {
      id: label(x.id ?? x.Id),
      name: containerName(x.name ?? x.Name),
      image: label(x.image ?? x.Image),
      status,
      up: label(x.up_status),
      running: x.State?.Running === true || /^running$/i.test(status),
    }
  })
}
async function images(c: DSM): Promise<ContainerImage[]> {
  const d = await c.call('SYNO.Docker.Image', 'list', { limit: -1, offset: 0, show_dsm: false })
  return list(d, 'images').map((x) => ({
    id: label(x.id ?? x.Id),
    repository: label(x.repository),
    tags: (Array.isArray(x.tags) ? x.tags : [x.tags ?? x.tag]).map(label).filter(Boolean),
    size: numeric(x.size),
    created: dateLabel(x.created ?? x.created_at),
    update: x.upgradable === true,
  }))
}
async function resources(c: DSM): Promise<Usage[]> {
  const d = await c.call(container + '.Resource', 'get')
  return list(d, 'resources').map((x) => ({
    name: containerName(x.name),
    cpu: numeric(x.cpu),
    memory: numeric(x.memory),
  }))
}
function verifyName(name: unknown): asserts name is string {
  requireValue(
    typeof name === 'string' && /^[a-zA-Z0-9][\w.-]{0,254}$/.test(name),
    'Invalid container name.',
  )
}
async function controlContainer(c: DSM, b: any) {
  verifyName(b.name)
  requireValue(b.action === 'start' || b.action === 'stop' || b.action === 'restart')
  const current = (await containers(c)).find((x) => x.name === b.name)
  if (
    !current?.id ||
    current.id !== b.id ||
    current.status !== b.status ||
    current.running !== (b.action !== 'start')
  ) {
    throw new HttpError(409, 'The container changed. Refresh the list before trying again.')
  }
  await c.call(container, b.action, { name: current.name })
  return { accepted: true }
}
async function processes(c: DSM): Promise<ProcessRow[]> {
  const d = await c.call('SYNO.Core.System.Process', 'list', {}, 1)
  return list(d, 'process').map((x) => {
    // Show only the executable; process arguments may contain credentials.
    const command = label(x.command).trim().split(/\s+/)[0]
    const kb = numeric(x.mem),
      shared = numeric(x.mem_shared),
      cpu = numeric(x.cpu)
    return {
      pid: Number(x.pid),
      command,
      cpu: cpu === null ? null : cpu / 10,
      memory: kb == null ? null : Math.max(0, kb - (shared ?? 0)) * 1024,
      shared: shared == null ? null : shared * 1024,
      status: label(x.status),
    }
  })
}
async function logs(c: DSM, b: any): Promise<LogPage> {
  const { source, offset = 0, limit = 50, keyword = '', from, to, level = '' } = b
  requireValue(['system', 'connection', 'filetransfer', 'container'].includes(source), 'Unknown log type.')
  requireValue(
    Number.isSafeInteger(offset) &&
      offset >= 0 &&
      Number.isSafeInteger(limit) &&
      limit > 0 &&
      limit <= 1000,
  )
  requireValue(typeof keyword === 'string' && keyword.length <= 256, 'Use a shorter search.')
  if (source === 'container') {
    verifyName(b.name)
    const page = await c.call(container + '.Log', 'get', {
      name: b.name,
      level: '',
      from: '',
      to: '',
      keyword,
      sort_dir: 'DESC',
      offset,
      limit,
    })
    const items = list(page, 'logs').map((x) => ({
      time: dateLabel(x.created),
      user: label(x.stream),
      message: label(x.text),
      level: x.stream === 'stderr' ? 'err' : 'info',
    }))
    return { items, total: numeric(page.total) ?? offset + items.length }
  }
  requireValue(['', 'info', 'warn', 'err'].includes(level))
  const params: Record<string, unknown> = {
    target: 'LOCAL',
    logtype: source === 'filetransfer' ? 'ftp,filestation,webdav,cifs,afp,tftp' : source,
    offset,
    limit,
  }
  if (level && source !== 'filetransfer') params.level = level
  if (keyword) params.keyword = keyword
  for (const [key, value] of [
    ['date_from', from],
    ['date_to', to],
  ] as const) {
    if (value == null) continue
    requireValue(Number.isSafeInteger(value) && value >= 0, 'Invalid date range.')
    params[key] = value
  }
  if (from != null && to != null) requireValue(from <= to, 'Start date must be before the end date.')
  const page = await c.call('SYNO.Core.SyslogClient.Log', 'list', params, 1)
  const items = list(page, 'items').map((x) => ({
    time: dateLabel(x.time),
    level: label(x.level ?? x.logtype),
    user: label(x.who ?? x.username),
    message: [x.cmd, x.descr ?? x.msg, x.ip].map(label).filter(Boolean).join(' · '),
  }))
  return { items, total: numeric(page.total) ?? offset + items.length }
}
async function tasks(c: DSM): Promise<Task[]> {
  // DSM 7.1 may advertise v3 but reject list at that version.
  const d = await c.call(taskScheduler, 'list', {}, 2)
  return list(d, 'tasks').map((t) => ({
    id: Number(t.id),
    name: label(t.name),
    owner: label(t.owner),
    realOwner: label(t.real_owner),
    type: label(t.type),
    next: dateLabel(t.next_trigger_time),
    enabled: t.enable === true,
    canEdit: t.can_edit === true,
    canRun: t.can_run === true,
  }))
}
async function history(c: DSM, b: any): Promise<Run[]> {
  requireValue(Number.isSafeInteger(b.id) && b.id >= 0)
  const d = await c.call(taskScheduler, 'get_history_status_list', { id: b.id }, 1)
  return list(d, 'history').map((t) => ({
    start: dateLabel(t.start_time),
    stop: dateLabel(t.stop_time),
    code: label(t.exit_code),
    type: label(t.exit_type),
  }))
}
async function controlTask(c: DSM, b: any) {
  requireValue(Number.isSafeInteger(b.id) && ['enable', 'disable', 'run'].includes(b.action))
  const task = (await tasks(c)).find((t) => t.id === b.id && t.realOwner === b.realOwner)
  if (
    !task ||
    task.name !== b.name ||
    task.type !== b.type ||
    task.enabled !== b.enabled ||
    task.owner !== b.owner
  )
    throw new HttpError(409, 'The task changed. Reload it before proceeding.')
  const ref = { id: task.id, ...(task.realOwner ? { real_owner: task.realOwner } : {}) }
  if (b.action === 'run') {
    requireValue(task.canRun, 'This task cannot be run manually.')
    await c.call(taskScheduler, 'run', { tasks: [ref] }, 2)
  } else {
    const enable = b.action === 'enable'
    requireValue(task.canEdit && enable !== task.enabled, 'This task cannot be updated.')
    await c.call(taskScheduler, 'set_enable', { status: [{ ...ref, enable }] }, 2)
    const updated = (await tasks(c)).find((t) => t.id === task.id && t.realOwner === task.realOwner)
    if (updated?.enabled !== enable)
      throw new HttpError(409, 'DSM did not confirm the updated status. Refresh the task list.')
  }
  return { accepted: true }
}
function powerRule(rule: any): Power {
  requireValue(
    rule && ['start', 'shutdown'].includes(rule.action) && typeof rule.enabled === 'boolean',
    'Invalid power action.',
  )
  requireValue(
    Number.isInteger(rule.hour) &&
      rule.hour >= 0 &&
      rule.hour < 24 &&
      Number.isInteger(rule.min) &&
      rule.min >= 0 &&
      rule.min < 60,
    'Choose a valid time.',
  )
  requireValue(
    typeof rule.weekdays === 'string' && /^[0-6](,[0-6]){0,6}$/.test(rule.weekdays),
    'Choose at least one day.',
  )
  return {
    action: rule.action,
    hour: rule.hour,
    min: rule.min,
    enabled: rule.enabled,
    weekdays: [...new Set(rule.weekdays.split(','))].sort().join(','),
  }
}
async function readPower(c: DSM) {
  const data = await c.call(powerSchedule, 'load')
  return [
    ...list(data, 'poweron_tasks').map((x) => ({ ...x, action: 'start' })),
    ...list(data, 'poweroff_tasks').map((x) => ({ ...x, action: 'shutdown' })),
  ]
}
async function power(c: DSM) {
  return (await readPower(c)).map(powerRule)
}
function equalPower(a: Power[], b: Power[]) {
  const canonical = (rules: Power[]) =>
    JSON.stringify(rules.map((r) => JSON.stringify(powerRule(r))).sort())
  return canonical(a) === canonical(b)
}
async function savePower(c: DSM, b: any) {
  requireValue(Array.isArray(b.previous) && Array.isArray(b.next) && b.next.length <= 100)
  const before: Power[] = b.previous.map(powerRule),
    after: Power[] = b.next.map(powerRule)
  const current = await readPower(c)
  if (!equalPower(current, before))
    throw new HttpError(409, 'Power schedules changed in DSM. Reload and try again.')
  if (
    current.some((r) =>
      Object.keys(r).some((k) => !['action', 'hour', 'min', 'weekdays', 'enabled'].includes(k)),
    )
  )
    throw new HttpError(
      409,
      'DSM returned extra schedule settings. Use Hardware & Power in DSM to preserve them.',
    )
  const used = new Set<string>()
  const records = (action: Power['action']) =>
    after
      .filter((r) => r.action === action)
      .map(({ enabled, hour, min, weekdays }) => {
        if (enabled)
          for (const day of weekdays.split(',')) {
            const key = [hour, min, day].join('/')
            requireValue(
              !used.has(key),
              'Two enabled power events overlap. Choose a different time or day.',
            )
            used.add(key)
          }
        return { hour, min, enabled, weekdays }
      })
  await c.call(powerSchedule, 'save', {
    poweron_tasks: records('start'),
    poweroff_tasks: records('shutdown'),
  })
  const confirmed = await power(c)
  if (!equalPower(confirmed, after))
    throw new HttpError(
      409,
      'DSM did not confirm this power schedule. Reload the schedule before retrying.',
    )
  return confirmed
}

export async function monitor(c: DSM, op: string, b: any) {
  switch (op) {
    case 'containers':
      return containers(c)
    case 'images':
      return images(c)
    case 'resources':
      return resources(c)
    case 'containerAction':
      return controlContainer(c, b)
    case 'processes':
      return processes(c)
    case 'logs':
      return logs(c, b)
    case 'tasks':
      return tasks(c)
    case 'history':
      return history(c, b)
    case 'taskAction':
      return controlTask(c, b)
    case 'power':
      return power(c)
    case 'savePower':
      return savePower(c, b)
    default:
      throw new HttpError(404, 'Unknown monitor operation.')
  }
}

import { createHash } from 'node:crypto'
import { DSM, HttpError } from './dsm.ts'

type Body = Record<string, unknown>
function check(value: unknown, message = 'Invalid app request.'): asserts value {
  if (!value) throw new HttpError(400, message)
}
function integer(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}
function amount(value: unknown) {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? n : 0
}
function list(value: unknown): any[] {
  if (!Array.isArray(value))
    throw new HttpError(502, 'The installed package returned an unexpected response.')
  return value
}
function string(value: unknown) {
  return typeof value === 'string' ? value : ''
}
function advertised(c: DSM, ...apis: string[]) {
  const api = apis.find((name) => Object.hasOwn(c.info, name))
  if (!api)
    throw new HttpError(
      400,
      'This package API is unavailable. Check that the package is installed and running, or open it in DSM.',
    )
  return api
}
function start(b: Body) {
  const offset = b.offset ?? 0
  check(typeof offset === 'number' && Number.isSafeInteger(offset) && offset >= 0)
  return offset
}

// Download Station HTTP API. Never relay source URIs, tracker credentials,
// owner, or arbitrary "additional" fields to the browser.
const oldTask = 'SYNO.DownloadStation.Task'
const newTask = 'SYNO.DownloadStation2.Task'
function sanitize(task: any) {
  const id = string(task.id)
  const raw = string(task.title)
  const transfer = task.additional?.transfer
  let title = raw
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) {
    try {
      title = new URL(raw).pathname.split('/').pop() || 'Download'
    } catch {
      title = 'Download'
    }
  }
  return {
    id,
    title: title || id,
    size: amount(task.size),
    status: string(task.status),
    done: amount(transfer?.size_downloaded),
    down: amount(transfer?.speed_download),
    up: amount(transfer?.speed_upload),
    revision: createHash('sha256')
      .update(JSON.stringify([id, raw, task.size, task.username, task.status]))
      .digest('hex'),
  }
}
export type Download = ReturnType<typeof sanitize>
const count = 50
export type Queue = { tasks: Download[]; next: boolean; total: number | null }

async function queue(c: DSM, b: Body): Promise<Queue> {
  const api = advertised(c, oldTask, newTask)
  const offset = start(b)
  const result = await c.call(api, 'list', { offset, limit: count, additional: 'transfer' })
  const tasks = list(result.tasks).map(sanitize)
  const total = result.total == null ? null : amount(result.total)
  return {
    tasks,
    total,
    next: total === null ? tasks.length === count : offset + tasks.length < total && tasks.length > 0,
  }
}

async function change(c: DSM, b: Body) {
  const api = advertised(c, oldTask, newTask)
  const id = b.id,
    command = b.command
  check(typeof id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(id), 'Choose a single download.')
  check(command === 'pause' || command === 'resume' || command === 'delete', 'Unknown queue action.')
  check(command !== 'delete' || b.confirm === id, 'Confirm task removal.')
  const result = await c.call(api, api === oldTask ? 'getinfo' : 'get', { id, additional: 'transfer' })
  const item = list(result.tasks ?? [result.task ?? result])
    .map(sanitize)
    .find((t) => t.id === id)
  if (!item || item.revision !== b.revision)
    throw new HttpError(409, 'This task changed. Refresh Download Station first.')
  if (command === 'resume')
    check(['paused', 'error'].includes(item.status), 'This download cannot be resumed.')
  if (command === 'pause')
    check(
      ['waiting', 'downloading', 'seeding', 'finishing'].includes(item.status),
      'This download cannot be paused.',
    )
  // DSM accepts comma-separated task IDs. Only issue one task at a time and
  // verify its individual result even when the outer request succeeds.
  const response = await c.call(api, command, command === 'delete' ? { id, force_complete: false } : { id })
  const entry = list(response.tasks ?? response).find((t) => t.id === id)
  if (entry?.error !== 0)
    throw new HttpError(
      502,
      'Download Station did not confirm the action. Refresh the queue before retrying.',
    )
  return { submitted: true }
}

async function add(c: DSM, b: Body) {
  const api = advertised(c, oldTask, newTask)
  const uri = b.url
  check(
    typeof uri === 'string' && uri.length <= 4096 && !/[,\s]/.test(uri) && URL.canParse(uri),
    'Enter one valid download link.',
  )
  const url = new URL(uri)
  check(
    (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password,
    'Use a web link without embedded credentials.',
  )
  const destination = b.target
  check(
    typeof destination === 'string' &&
      destination.length > 0 &&
      !/[\/\\\0]/.test(destination) &&
      destination !== '.' &&
      destination !== '..',
    'Choose a destination share.',
  )
  const { shares } = await c.call('SYNO.FileStation.List', 'list_share', {}, 2)
  check(
    list(shares).some((s) => s.path === '/' + destination),
    'The destination share is unavailable.',
  )
  const params =
    api === oldTask ? { uri, destination } : { url: [uri], type: 'url', create_list: true, destination }
  await c.call(api, 'create', params)
  return { submitted: true }
}

const pageSize = 24
async function albums(c: DSM, b: Body) {
  const api = advertised(c, 'SYNO.Foto.Browse.Album')
  const result = await c.call(api, 'list', { offset: start(b), limit: pageSize + 1 }, 1)
  const rows = list(result.list)
  return {
    next: rows.length > pageSize,
    items: rows.slice(0, pageSize).map((a) => {
      check(integer(a.id), 'Unsupported album identifier.')
      return {
        id: Number(a.id),
        name: string(a.name) || 'Untitled',
        count: a.item_count == null ? null : amount(a.item_count),
      }
    }),
  }
}

async function photos(c: DSM, b: Body) {
  const api = advertised(c, 'SYNO.Foto.Browse.Item')
  check(integer(b.album), 'Choose a photo album.')
  const result = await c.call(
    api,
    'list',
    {
      id: b.album,
      offset: start(b),
      limit: pageSize + 1,
      sort_by: 'takentime',
      sort_direction: 'desc',
      additional: ['resolution'],
    },
    1,
  )
  const rows = list(result.list)
  return {
    next: rows.length > pageSize,
    items: rows.slice(0, pageSize).map((p) => {
      check(integer(p.id), 'Unsupported photo identifier.')
      return {
        id: Number(p.id),
        name: string(p.filename) || 'Untitled',
        size: amount(p.filesize),
        time: amount(p.time),
        width: amount(p.additional?.resolution?.width),
        height: amount(p.additional?.resolution?.height),
      }
    }),
  }
}
export type Albums = Awaited<ReturnType<typeof albums>>
export type Photos = Awaited<ReturnType<typeof photos>>

async function thumbnail(c: DSM, b: Body) {
  const api = advertised(c, 'SYNO.Foto.Thumbnail')
  check(
    integer(b.id) && ['sm', 'm'].includes(String(b.size)) && typeof b.size === 'string',
    'Choose a photo and thumbnail size.',
  )
  const response = await c.call(api, 'get', { id: b.id, type: 'unit', size: b.size }, 1, undefined, true)
  // Bound the upstream binary response and accept raster thumbnails only.
  if (!(response instanceof Response) || !response.body) throw new HttpError(502, 'Preview unavailable.')
  const limit = 2 * 1024 * 1024
  const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
  if (
    !type ||
    !['image/jpeg', 'image/webp', 'image/png'].includes(type) ||
    Number(response.headers.get('content-length')) > limit
  ) {
    await response.body.cancel()
    throw new HttpError(502, 'Unsupported photo preview.')
  }
  const reader = response.body.getReader()
  let size = 0
  const buffers: Uint8Array[] = []
  try {
    while (true) {
      const part = await reader.read()
      if (part.done) break
      size += part.value.byteLength
      if (size > limit) throw new HttpError(502, 'Photo preview is too large.')
      buffers.push(part.value)
    }
  } finally {
    await reader.cancel()
  }
  return { src: 'data:' + type + ';base64,' + Buffer.concat(buffers).toString('base64') }
}

export function extraApps(c: DSM, b: Body) {
  if (!c.admin) throw new HttpError(403, 'Administrator privileges required.')
  switch (b.action) {
    case 'downloads':
      return queue(c, b)
    case 'changeDownload':
      return change(c, b)
    case 'addDownload':
      return add(c, b)
    case 'albums':
      return albums(c, b)
    case 'photos':
      return photos(c, b)
    case 'thumbnail':
      return thumbnail(c, b)
    default:
      throw new HttpError(404, 'Unknown app action.')
  }
}

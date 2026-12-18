import type { IncomingMessage } from 'node:http'
import { DSM, HttpError, listFiles, transport } from './dsm.ts'
import { guestURL, requestLink, revokeGuestShare } from './publicShares.ts'
import { browserDsmLink } from './urls.ts'
import { DownloadTickets } from './downloadTickets.ts'

const search = 'SYNO.FileStation.Search'
const sharing = 'SYNO.FileStation.Sharing'
const copyMove = 'SYNO.FileStation.CopyMove'
const deletion = 'SYNO.FileStation.Delete'
export const fileOps = new Set([
  'fileDownloadTicket',
  'fileSearch',
  'fileSearchPage',
  'fileSearchEnd',
  'fileShare',
  'fileLinks',
  'fileUnshare',
  'fileTransfer',
  'fileProgress',
  'fileCancel',
  'fileDiscardStage',
])

const downloads = new WeakMap<DSM, DownloadTickets<string>>()
export function takeDownloadTicket(c: DSM, ticket: string, req: IncomingMessage, origin: string) {
  const pending = downloads.get(c)
  if (!pending) throw new HttpError(404, 'This download has expired. Start it again.')
  return pending.take(ticket, req, origin)
}

function check(ok: unknown, message = 'Invalid file operation.'): asserts ok {
  if (!ok) throw new HttpError(400, message)
}
function name(value: unknown): string {
  check(
    typeof value === 'string' &&
      value.trim() &&
      value !== '.' &&
      value !== '..' &&
      !/[/\\\x00-\x1f]/.test(value) &&
      Buffer.byteLength(value) <= 255,
    'Invalid file name.',
  )
  return value
}
function path(value: unknown): string {
  check(typeof value === 'string' && value.startsWith('/'), 'Invalid path.')
  value.slice(1).split('/').forEach(name)
  return value
}
function id(value: unknown) {
  check(typeof value === 'string' && /^[\w.-]{1,256}$/.test(value), 'Missing or invalid task or link ID.')
  return value
}
function link(item: any) {
  check(
    item && !item.error && typeof item.url === 'string' && /^https?:\/\//i.test(item.url),
    'DSM did not return a usable sharing link.',
  )
  return {
    id: id(item.id),
    path: item.path,
    url: browserDsmLink(item.url),
    expires: item.date_expired || '0',
    status: item.status || 'valid',
    request: requestLink(item),
    ...guestURL(item),
  }
}

// File Station reports task progress on a scale from 0 to 1.
export async function fileOperation(c: DSM, op: string, b: any) {
  check(b && typeof b === 'object')
  switch (op) {
    case 'fileDownloadTicket': {
      const pending = downloads.get(c) ?? new DownloadTickets<string>()
      downloads.set(c, pending)
      return pending.issue(path(b.path))
    }
    case 'fileSearch': {
      check(typeof b.query === 'string' && b.query.trim() && b.query.length <= 255, 'Enter a search term.')
      const roots = b.path === '' ? (await listFiles(c, '')).map((entry) => path(entry.path)) : [path(b.path)]
      check(roots.length, 'No accessible shared folders.')
      const task = await c.call(
        search,
        'start',
        { folder_path: roots, recursive: true, pattern: b.query.trim() },
        2,
      )
      return { taskid: id(task.taskid) }
    }
    case 'fileSearchPage': {
      check(Number.isSafeInteger(b.offset) && b.offset >= 0)
      const result = await c.call(
        search,
        'list',
        { taskid: id(b.taskid), additional: ['size', 'time'], offset: b.offset, limit: 250 },
        2,
      )
      const files = (result.files || []).map((f: any) => ({
        path: f.path,
        name: f.name,
        folder: !!f.isdir,
        size: Number(f.additional?.size) || 0,
        modified: (Number(f.additional?.time?.mtime) || 0) * 1000,
      }))
      return { files, total: Number(result.total) || 0, finished: result.finished === true }
    }
    case 'fileSearchEnd': {
      const taskid = id(b.taskid)
      if (b.stop === true) await c.call(search, 'stop', { taskid }, 2).catch(() => {})
      await c.call(search, 'clean', { taskid }, 2)
      return {}
    }
    case 'fileShare': {
      const p = path(b.path)
      check(p.split('/').length > 2, 'Select a folder or file within a share.')
      check(
        typeof b.expires === 'string' &&
          /^\d{4}-\d{2}-\d{2}$/.test(b.expires) &&
          Number.isFinite(Date.parse(b.expires)),
        'Choose an expiry date.',
      )
      check(typeof b.password === 'string' && b.password.length <= 16)
      const result = await c.call(
        sharing,
        'create',
        { path: p, date_expired: b.expires, ...(b.password ? { password: b.password } : {}) },
        3,
      )
      return link({ ...result.links?.[0], date_expired: b.expires, has_password: !!b.password })
    }
    case 'fileLinks': {
      const result = await c.call(sharing, 'list', { offset: 0, limit: 0 }, 3)
      return (result.links || []).filter((l: any) => l.url && !l.error).map(link)
    }
    case 'fileUnshare':
      await revokeGuestShare(c, id(b.id))
      return {}
    case 'fileTransfer': {
      check(['copy', 'move', 'delete'].includes(b.action))
      const source = path(b.path)
      check(
        source.split('/').length > 2 && !/^\/[^/]+\/#recycle$/i.test(source),
        'Cannot change a shared folder or recycle bin here.',
      )
      const deleting = b.action === 'delete'
      const target = deleting ? '' : path(b.target)
      if (!deleting) {
        const dest = target.toLowerCase(),
          src = source.toLowerCase()
        check(
          dest !== src && !dest.startsWith(src + '/') && dest !== src.slice(0, src.lastIndexOf('/')),
          'Choose a different destination.',
        )
        check(b.overwrite === undefined || b.overwrite === true)
      }
      const result = deleting
        ? await c.call(deletion, 'start', { path: [source], recursive: true }, 2)
        : await c.call(
            copyMove,
            'start',
            {
              path: [source],
              dest_folder_path: target,
              remove_src: b.action === 'move',
              accurate_progress: true,
              ...(b.overwrite === true ? { overwrite: true } : {}),
            },
            3,
          )
      return { taskid: id(result.taskid) }
    }
    case 'fileProgress':
    case 'fileCancel': {
      check(['copy', 'move', 'delete'].includes(b.action))
      const deleting = b.action === 'delete'
      const result = await c.call(
        deleting ? deletion : copyMove,
        op === 'fileCancel' ? 'stop' : 'status',
        { taskid: id(b.taskid) },
        deleting ? 2 : 3,
      )
      if (result?.error || result?.errors?.length)
        throw new HttpError(
          409,
          'File Station could not complete this transfer. Check for conflicts or missing permissions.',
        )
      return { finished: result?.finished === true, progress: Number(result?.progress) || 0 }
    }
    case 'fileDiscardStage': {
      const p = path(b.path)
      check(/\/DSUI-transfer-[\da-f-]{36}$/.test(p) && p.split('/').length > 2)
      check((await listFiles(c, p)).length === 0, 'The transfer folder still contains files.')
      await c.call(deletion, 'delete', { path: [p], recursive: false }, 2)
      return {}
    }
    default:
      throw new HttpError(400, 'Unsupported file operation.')
  }
}

// Forward a raw browser File as the last part of DSM's multipart request. Don't
// materialize the body in memory or write private files to the gateway's disk.
export async function streamUpload(c: DSM, req: IncomingMessage) {
  const api = 'SYNO.FileStation.Upload'
  const meta = c.info[api]
  check(
    meta && /^[\w./-]+\.cgi$/.test(meta.path) && !meta.path.includes('..'),
    'File Station uploads are unavailable.',
  )
  const version = Math.min(3, meta.maxVersion)
  check(version >= 2 && version >= meta.minVersion)
  const length = Number(req.headers['content-length'])
  check(Number.isSafeInteger(length) && length >= 0, 'Expected a file with a known length.')
  let filename: string, folder: string
  try {
    filename = name(decodeURIComponent(String(req.headers['x-file-name'] || '')))
    folder = path(decodeURIComponent(String(req.headers['x-file-path'] || '')))
  } catch {
    throw new HttpError(400, 'Choose a valid file and destination.')
  }
  const url = new URL('/webapi/' + meta.path, c.base)
  if (c.token) url.searchParams.set('SynoToken', c.token)
  const boundary = '----dsui' + crypto.randomUUID()
  const encode = (v: unknown) => (meta.requestFormat === 'JSON' ? JSON.stringify(v) : String(v))
  const fields = {
    api,
    version,
    method: 'upload',
    _sid: c.sid,
    path: encode(folder),
    create_parents: encode(false),
    ...(req.headers['x-file-overwrite'] === 'true'
      ? { overwrite: encode(version === 3 ? 'overwrite' : true) }
      : {}),
  }
  const pre = Buffer.from(
    Object.entries(fields)
      .map(
        ([key, value]) =>
          '--' + boundary + '\r\nContent-Disposition: form-data; name="' + key + '"\r\n\r\n' + value + '\r\n',
      )
      .join('') +
      '--' +
      boundary +
      '\r\nContent-Disposition: form-data; name="file"; filename="' +
      filename.replaceAll('"', '%22') +
      '"\r\nContent-Type: application/octet-stream\r\n\r\n',
  )
  const post = Buffer.from('\r\n--' + boundary + '--\r\n')
  async function* body() {
    yield pre
    for await (const chunk of req) yield chunk
    yield post
  }
  const controller = new AbortController()
  const abort = () => controller.abort()
  req.once('aborted', abort)
  try {
    const opts = {
      ...transport,
      method: 'POST',
      redirect: 'error' as const,
      duplex: 'half',
      body: body(),
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(86400000)]),
      headers: {
        'Content-Type': 'multipart/form-data; boundary=' + boundary,
        'Content-Length': String(length + pre.length + post.length),
      },
    }
    const response = await fetch(url, opts as unknown as RequestInit)
    if (!response.ok) throw new HttpError(502, 'Upload failed (DSM HTTP ' + response.status + ').')
    const result = (await response.json()) as any
    const code = result?.error?.code
    if ([106, 107, 119].includes(code)) throw new HttpError(401, 'Session expired.')
    if (!result.success || result.error)
      throw new HttpError(
        409,
        'Upload rejected by File Station. Check permissions, conflicts and free space (' +
          (code || 'unknown') +
          ').',
      )
    return { ok: true }
  } finally {
    req.off('aborted', abort)
  }
}

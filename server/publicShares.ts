import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { DSM, HttpError, transport } from './dsm.ts'
import { browserDsmLink } from './urls.ts'
import { DownloadTickets } from './downloadTickets.ts'

const sharing = 'SYNO.FileStation.Sharing'
const sharingPath = /^\/(?:fb)?sharing\/[\w-]+\/?$/
export const publicShareOps = new Set(['fileRequest'])
const secret = process.env.DSUI_PUBLIC_SHARE_KEY
const stable = !!secret && secret.length >= 32
const key = createHash('sha256')
  .update(stable ? secret : randomBytes(32))
  .digest()

type GuestLink = {
  id: string
  filename: string
  portal: string
  request: boolean
  expires: string
  password: boolean
  nas: string
}
function fail(): never {
  throw new HttpError(404, 'This link is unavailable or has expired.')
}

// Some DSM versions serve a generic 200 portal even for deleted shares.
// Remember successful revocations for immediate feedback across all tokens
// for that link. DSM still authorizes each download after eviction or restart.
const revoked = new Set<string>()
export async function revokeGuestShare(c: DSM, id: string) {
  const result = await c.call(sharing, 'delete', { id }, 3)
  if (result?.links?.some((item: any) => item.error))
    throw new HttpError(409, 'File Station could not revoke this link.')
  revoked.add(c.base.replace(/\/$/, '') + '/' + id)
  if (revoked.size > 4096) revoked.delete(revoked.values().next().value!)
}

function checkRevocation(link: GuestLink) {
  if (revoked.has(link.nas + '/' + link.id)) fail()
}

async function checkPortal(link: GuestLink) {
  // Only the NAS's own portal can give a reliable answer. An external sharing
  // host may route the same path differently. Never follow redirects or use
  // the guest's credentials when checking the configured NAS.
  const portal = new URL(link.portal)
  if (portal.origin !== new URL(link.nas).origin || !sharingPath.test(portal.pathname)) return
  const response = await fetch(link.nas + portal.pathname, {
    ...transport,
    redirect: 'manual',
    credentials: 'omit',
    signal: AbortSignal.timeout(3000),
  }).catch(() => undefined)
  await response?.body?.cancel().catch(() => {})
  if (response?.status === 404 || response?.status === 410) fail()
}

function seal(link: GuestLink) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const data = Buffer.concat([cipher.update(JSON.stringify(link), 'utf8'), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64url')
}
function open(token: string): GuestLink {
  try {
    const raw = Buffer.from(token, 'base64url')
    const cipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12))
    cipher.setAuthTag(raw.subarray(12, 28))
    const link: GuestLink = JSON.parse(
      Buffer.concat([cipher.update(raw.subarray(28)), cipher.final()]).toString(),
    )
    if (link.nas !== process.env.DSM_URL?.replace(/\/$/, '') || !link.id) fail()
    // The NAS evaluates expiry in its own time zone. Don't extend a native
    // share's lifetime. DSM re-authorizes every guest download independently.
    if (link.expires !== '0' && Date.parse(link.expires) + 2 * 86400000 < Date.now()) fail()
    return link
  } catch {
    return fail()
  }
}
export function requestLink(item: any) {
  return (
    item.file_request === true ||
    item.type === 'file_request' ||
    (item.enable_upload === true && !!item.request_name)
  )
}

// Only build capabilities from DSM-issued sharing records. Never accept an
// origin, a portal URL, the protected resource path or a DSM SID from a guest.
export function guestURL(item: any) {
  const nas = process.env.DSM_URL?.replace(/\/$/, '')
  if (!nas || !item.url || !item.path || !item.id || item.error) return {}
  const filename = String(item.path).split('/').at(-1)!
  let portal: URL
  try {
    portal = new URL(item.url)
  } catch {
    return {}
  }
  if (
    !/^https?:$/.test(portal.protocol) ||
    portal.username ||
    portal.password ||
    portal.search ||
    portal.hash ||
    !sharingPath.test(portal.pathname) ||
    !filename ||
    /[/\\\x00-\x1f]/.test(filename) ||
    filename === '.' ||
    filename === '..' ||
    !/^[\w-]+$/.test(item.id)
  )
    return {}
  const shareKey = portal.pathname.split('/')[2]
  if (shareKey !== String(item.id)) return {}
  const origin = process.env.DSUI_PUBLIC_ORIGIN || process.env.PUBLIC_ORIGIN || ''
  const request = requestLink(item)
  const expires = String(item.date_expired || '0')
  const password = Boolean(item.has_password || item.password || item.is_password_protected)
  const token = seal({ nas, id: shareKey, filename, portal: portal.href, password, request, expires })
  return { request, publicURL: origin.replace(/\/$/, '') + '/#public/' + token, temporary: !stable }
}

export async function publicShareOperation(c: DSM, op: string, b: any) {
  if (
    op !== 'fileRequest' ||
    typeof b?.path !== 'string' ||
    !/^\/[^/]+\/[^/]+/.test(b.path) ||
    b.path
      .split('/')
      .slice(1)
      .some((n: string) => !n || ['.', '..', '#recycle'].includes(n) || /[\\,\x00-\x1f]/.test(n)) ||
    typeof b.expires !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(b.expires) ||
    !Number.isFinite(Date.parse(b.expires)) ||
    typeof b.password !== 'string' ||
    b.password.length > 16 ||
    typeof b.message !== 'string' ||
    b.message.length > 500
  )
    throw new HttpError(400, 'Choose a folder, a valid expiry and a message of up to 500 characters.')
  const info = await c.call('SYNO.FileStation.List', 'getinfo', { path: [b.path] }, 2)
  if (!info.files?.some((item: any) => item.path === b.path && item.isdir === true))
    throw new HttpError(409, 'This folder is unavailable.')
  const result = await c.call(
    sharing,
    'create',
    {
      path: [b.path],
      file_request: true,
      request_name: c.user,
      request_info: b.message,
      date_expired: b.expires,
      ...(b.password ? { password: b.password } : {}),
    },
    3,
  )
  const created = result.links?.[0]
  if (created?.error || typeof created?.id !== 'string' || !/^[\w-]+$/.test(created.id))
    throw new HttpError(409, 'File Station could not create the upload request. Check Sharing Links in DSM.')
  // file_request is an optional DSM extension. A build that ignores it may
  // issue a read link. Never return such a link. Revoke it immediately.
  try {
    const lookup = await c.call(sharing, 'getinfo', { id: created.id }, 3)
    const verified = lookup.links?.[0] ?? lookup
    if (!requestLink(verified) || verified.path !== b.path || verified.id !== created.id)
      throw Error('Unverified request')
    const item = { ...created, ...verified, date_expired: verified.date_expired || b.expires }
    if (!/^https?:\/\//i.test(item.url)) throw Error('Missing link')
    return {
      id: item.id,
      path: b.path,
      url: browserDsmLink(item.url),
      expires: item.date_expired,
      status: item.status || 'valid',
      request: true,
      ...guestURL(item),
    }
  } catch {
    try {
      await c.call(sharing, 'delete', { id: created.id }, 3)
    } catch {
      throw new HttpError(409, 'Could not verify or revoke this link. Review your sharing links in DSM now.')
    }
    throw new HttpError(
      409,
      'DSM did not confirm upload-only access. The link was revoked. Create a file request in File Station instead.',
    )
  }
}

async function guestDownload(link: GuestLink, res: ServerResponse) {
  checkRevocation(link)
  if (link.request || link.password) throw new HttpError(409, 'Open File Station to continue.')
  const controller = new AbortController()
  const abort = () => controller.abort()
  res.once('close', abort)
  try {
    const opts = { ...transport, redirect: 'error' as const, credentials: 'omit' as const }
    // A fresh visit to the public portal yields a guest cookie on supported
    // DSM builds. The browser cookie and the owner's API session are never used.
    const guest = await fetch(link.nas + '/sharing/' + link.id, {
      ...opts,
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]),
    })
    await guest.body?.cancel()
    if (!guest.ok) fail()
    const cookies = guest.headers
      .getSetCookie()
      .map((value) => value.split(';')[0])
      .join('; ')
    const response = await fetch(
      link.nas + '/fsdownload/' + link.id + '/' + encodeURIComponent(link.filename),
      {
        ...opts,
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(86400000)]),
        headers: cookies ? { cookie: cookies } : {},
      },
    )
    if (
      !response.ok ||
      !response.body ||
      !/^attachment(?:;|$)/i.test(response.headers.get('content-disposition') || '')
    ) {
      await response.body?.cancel()
      throw new HttpError(409, 'File Station needs to open this link.')
    }
    res.setHeader('Content-Type', 'application/octet-stream')
    res.setHeader('Content-Disposition', "attachment; filename*=UTF-8''" + encodeURIComponent(link.filename))
    await pipeline(Readable.fromWeb(response.body as any), res)
  } finally {
    res.off('close', abort)
  }
}

const guestTickets = new DownloadTickets<GuestLink>()

// Intentionally independent of the application's session store and cookies.
export async function handlePublicShare(op: string, req: IncomingMessage, res: ServerResponse) {
  const origin = (
    process.env.DSUI_PUBLIC_ORIGIN ||
    process.env.PUBLIC_ORIGIN ||
    'http://' + req.headers.host
  ).replace(/\/$/, '')
  if (op.startsWith('publicShareDownload/')) {
    const link = guestTickets.take(op.slice('publicShareDownload/'.length), req, origin)
    return guestDownload(link, res)
  }
  if (req.method !== 'POST' || req.headers['x-dsui'] !== '1' || req.headers.origin !== origin)
    throw new HttpError(403, 'Invalid public origin.')
  const token = req.headers['x-dsui-share']
  if (typeof token !== 'string' || token.length > 6000 || !/^[\w-]+$/.test(token)) fail()
  const link = open(token)
  checkRevocation(link)
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Referrer-Policy', 'no-referrer')
  if (op === 'publicShare') {
    await checkPortal(link)
    res.setHeader('Content-Type', 'application/json')
    res.end(
      JSON.stringify({
        request: link.request,
        portal: browserDsmLink(link.portal),
        expires: link.expires,
        direct: !link.request && !link.password,
      }),
    )
  } else if (op === 'publicShareTicket') {
    if (link.request || link.password) throw new HttpError(409, 'Open File Station to continue.')
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify(guestTickets.issue(link)))
  } else if (op === 'publicShareDownload') await guestDownload(link, res)
  else fail()
}

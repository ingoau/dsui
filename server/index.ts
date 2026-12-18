import { applicationRegistry } from './desktop.ts'
import { access, gateway } from './gateway.ts'
import { handlePublicShare } from './publicShares.ts'
import { createServer, type IncomingMessage } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { DSM, HttpError, LoginError } from './dsm.ts'
import { dsmBrowserOrigin } from './urls.ts'
import { Activity, signIn } from './session.ts'
import { streamUpload, takeDownloadTicket } from './files.ts'
import { operation } from './operations.ts'

const base = process.env.DSM_URL?.replace(/\/$/, '') || ''
if (
  base &&
  (base !== new URL(base).origin ||
    !(base.startsWith('https://') || (base.startsWith('http://') && process.env.ALLOW_HTTP_DSM === 'true')))
)
  throw Error('Set DSM_URL to an HTTPS origin, or explicitly enable ALLOW_HTTP_DSM on an isolated LAN.')
const publicOrigin = process.env.PUBLIC_ORIGIN
const dev = process.argv.includes('--dev')
const vite = dev
  ? await (await import('vite')).createServer({ server: { middlewareMode: true, hmr: false } })
  : null
const sessions = new Map<string, { client: DSM; activity: Activity }>()
function close(id: string) {
  const entry = sessions.get(id)
  sessions.delete(id)
  if (entry) entry.client.logout().catch(() => {})
}
setInterval(() => {
  for (const [id, s] of sessions) if (s.activity.expired()) close(id)
}, 60000).unref()
const mimes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
}
async function parse(req: IncomingMessage, upload: boolean) {
  const data: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > (upload ? 64 * 1024 * 1024 : 65536))
      throw new HttpError(413, 'Request too large. Upload one file under 64 MiB.')
    data.push(chunk)
  }
  try {
    if (upload) {
      const form = await new Response(Buffer.concat(data), {
        headers: { 'content-type': req.headers['content-type'] || '' },
      }).formData()
      return Object.fromEntries(form)
    }
    return JSON.parse(Buffer.concat(data).toString() || '{}')
  } catch {
    throw new HttpError(400, 'Invalid request body.')
  }
}
const server = createServer({ requestTimeout: 86400000, headersTimeout: 60000 }, async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('Cache-Control', 'no-store')
  if (!dev)
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-src " +
        (dsmBrowserOrigin.startsWith('https:') ? dsmBrowserOrigin : "'none'") +
        "; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    )
  const url = req.url || '/'
  if (url.startsWith('/webapi/')) {
    if (
      process.env.DSUI_PUBLIC_ORIGIN &&
      process.env.DSUI_PUBLIC_ORIGIN !== publicOrigin &&
      new URL(process.env.DSUI_PUBLIC_ORIGIN).host === req.headers.host
    )
      return res.writeHead(403).end()
    return gateway(base, req, res)
  }
  if (!url.startsWith('/api/')) {
    if (vite) return vite.middlewares(req, res)
    const file = url === '/' ? '/index.html' : url
    try {
      if (!/^\/(assets\/)?[\w.-]+$/.test(file) || !mimes[extname(file)]) throw new Error()
      const data = await readFile('dist' + file)
      res.setHeader('Content-Type', mimes[extname(file)])
      res.end(data)
    } catch {
      res.writeHead(404).end()
    }
    return
  }
  const id = req.headers.cookie?.match(/(?:^|; *)dsui=([\da-f-]+)/)?.[1] || ''
  const entry = sessions.get(id)
  const op = url.slice(5)
  res.setHeader('Content-Type', 'application/json')
  const json = (v: any) => res.end(JSON.stringify(v))
  const session = (c?: DSM) =>
    json({
      mode: c ? 'live' : base ? 'login' : 'demo',
      url: dsmBrowserOrigin,
      insecure: base.startsWith('http:'),
      admin: c?.admin ?? !base,
      user: c?.user || '',
      apps: c?.apps,
      apis: c ? Object.keys(c.info) : [],
    })
  try {
    if (op.startsWith('publicShare')) return await handlePublicShare(op, req, res)
    const publicSite = process.env.DSUI_PUBLIC_ORIGIN
    if (publicSite && publicSite !== publicOrigin && new URL(publicSite).host === req.headers.host)
      throw new HttpError(403, 'Public links only.')
    const origin = publicOrigin || 'http://' + req.headers.host
    const nativeDownload = req.method === 'GET' && op.startsWith('fileDownload/')
    if (
      !nativeDownload &&
      (req.method !== 'POST' || req.headers.origin !== origin || req.headers['x-dsui'] !== '1')
    )
      throw new HttpError(403, 'Invalid origin. Check PUBLIC_ORIGIN.')
    if (entry && !access.allowed(entry.client.user, access.address(req), 'interactive'))
      throw new HttpError(403, 'Access denied by account policy.')
    if (entry && entry.activity.expired()) {
      close(id)
      if (op === 'session') return session()
      throw new HttpError(401, 'Session expired.')
    }
    if (op === 'session') return session(entry?.client)
    if (!entry && op !== 'login' && op !== 'logout') throw new HttpError(401, 'Sign in to DSM first.')
    if (op === 'fileUpload' && entry) {
      return json(await entry.activity.transfer(() => streamUpload(entry.client, req)))
    }
    const body =
      nativeDownload && entry
        ? { path: takeDownloadTicket(entry.client, op.slice('fileDownload/'.length), req, origin) }
        : await parse(req, op === 'upload')
    if (op === 'login' && base) {
      if (!body.user || !body.password) throw new HttpError(400, 'Username and password are required.')
      if (!access.allowed(body.user, access.address(req), 'interactive'))
        throw new HttpError(403, 'Access denied by account policy.')
      const client = new DSM(base)
      await signIn(access.address(req), body.user, () => client.login(body.user, body.password, body.otp))
      // DSM remains the authority for every operation. Unknown roles get no management controls.
      try {
        const desktop = await client.call('SYNO.Core.Desktop.Initdata', 'get')
        client.admin = desktop.Session?.is_admin === true
        client.apps = applicationRegistry(base, desktop)
      } catch {
        client.admin = false
      }
      close(id)
      const token = crypto.randomUUID()
      sessions.set(token, { client, activity: new Activity() })
      res.setHeader(
        'Set-Cookie',
        'dsui=' +
          token +
          '; HttpOnly; SameSite=Strict; Path=/' +
          (origin.startsWith('https:') ? '; Secure' : ''),
      )
      return session(client)
    }
    if (op === 'logout') {
      close(id)
      res.setHeader('Set-Cookie', 'dsui=; Max-Age=0; HttpOnly; SameSite=Strict; Path=/')
      return session()
    }
    if (!entry) throw new HttpError(401, 'Sign in to DSM first.')
    entry.activity.last = Date.now()
    const result = await operation(entry.client, nativeDownload ? 'download' : op, body)
    if (result instanceof Response) {
      res.setHeader('Content-Type', 'application/octet-stream')
      res.setHeader(
        'Content-Disposition',
        "attachment; filename*=UTF-8''" + encodeURIComponent(body.path.split('/').pop()),
      )
      await entry.activity.transfer(() => pipeline(Readable.fromWeb(result.body as any), res))
      return
    }
    json(result)
  } catch (e) {
    if (res.headersSent) return res.destroy()
    const err =
      e instanceof HttpError
        ? e
        : new HttpError(
            502,
            'Could not read the response from DSM. Check the connection, URL and certificate.',
          )
    if (err.status === 401) close(id)
    res.statusCode = err.status
    if (err.status === 429) res.setHeader('Retry-After', '300')
    json({ error: err.message, ...(err instanceof LoginError ? { code: err.code } : {}) })
  }
})
server.listen(Number(process.env.PORT || 8080), process.env.HOST || '0.0.0.0', () =>
  console.log('DSUI listening on', server.address(), base ? 'DSM configured' : 'demo mode'),
)

import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { DSM, HttpError } from '../server/dsm.ts'
import { guestURL, handlePublicShare, publicShareOperation } from '../server/publicShares.ts'

test('file request links require verified upload-only mode, and unexpected read links are revoked', async () => {
  const c = new DSM('https://nas.test')
  c.user = 'alex'
  const calls: string[] = []
  let request = false
  const link = { id: 'id14', path: '/Media/Movies', url: 'https://nas.test/sharing/id14' }
  c.call = async (api, method, params) => {
    calls.push(api + '/' + method)
    if (api === 'SYNO.FileStation.List') return { files: [{ path: link.path, isdir: true }] }
    if (method === 'create') {
      assert.equal(params?.file_request, true)
      return { links: [link] }
    }
    if (method === 'getinfo') return { ...link, file_request: request }
    return {}
  }
  const body = { path: link.path, expires: '2035-01-01', password: 'demo', message: 'Upload' }
  await assert.rejects(publicShareOperation(c, 'fileRequest', body), /revoked/)
  assert.equal(calls.at(-1), 'SYNO.FileStation.Sharing/delete')
  request = true
  const verified = await publicShareOperation(c, 'fileRequest', body)
  assert.equal(verified.request, true)
  assert.equal(calls.at(-1), 'SYNO.FileStation.Sharing/getinfo')
  await assert.rejects(publicShareOperation(c, 'fileRequest', { ...body, path: '/A/../B' }))
})

test('guest download uses only new portal cookies, protects the public origin and never forwards DSM pages as files', async (t) => {
  const origin = 'https://guests.test'
  const old = { ...process.env }
  const visits: { url: string; cookie?: string }[] = []
  let accessible = true
  const fake = createServer((req, res) => {
    visits.push({ url: req.url!, cookie: req.headers.cookie })
    if (req.url === '/sharing/token') {
      res.setHeader('set-cookie', 'visitor=temporary; Path=/; HttpOnly')
      return res.end('public portal')
    }
    if (!accessible) return res.end('<html>Access denied</html>')
    res.setHeader('Content-Disposition', 'attachment; filename="test"')
    res.setHeader('Set-Cookie', 'ds=not-for-the-guest')
    res.end('downloaded data')
  })
  const app = createServer(async (req, res) => {
    try {
      await handlePublicShare(req.url!.slice(1), req, res)
    } catch (e) {
      res.writeHead(e instanceof HttpError ? e.status : 500).end()
    }
  })
  t.after(() => {
    fake.close()
    app.close()
    for (const key of ['DSM_URL', 'DSUI_PUBLIC_ORIGIN']) {
      if (old[key]) process.env[key] = old[key]
      else delete process.env[key]
    }
  })
  fake.listen(0, '127.0.0.1')
  await once(fake, 'listening')
  const address = fake.address()
  assert.ok(address && typeof address !== 'string')
  process.env.DSM_URL = 'http://127.0.0.1:' + address.port
  process.env.DSUI_PUBLIC_ORIGIN = origin
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  const local = app.address()
  assert.ok(local && typeof local !== 'string')
  const port = local.port
  const example = { id: 'token', url: 'https://nas.test/sharing/token', path: '/Media/Project file.txt' }
  const issue = (extra: object = {}) => guestURL({ ...example, ...extra }).publicURL?.split('#public/')[1]
  const token = issue()
  assert.ok(token)
  assert.equal(issue({ url: example.url + '?sid=private' }), undefined)
  assert.equal(issue({ url: 'javascript:alert(1)' }), undefined)
  function get(token: string, site = origin, op = 'publicShareDownload') {
    return fetch('http://127.0.0.1:' + port + '/' + op, {
      method: 'POST',
      headers: { origin: site, 'x-dsui': '1', 'x-dsui-share': token, cookie: 'dsui=admin' },
    })
  }
  assert.equal((await get(token, 'https://untrusted.test')).status, 403)
  assert.equal((await get('broken')).status, 404)
  assert.equal((await get(issue({ date_expired: '2001-01-01' })!)).status, 404)
  assert.equal((await get(issue({ file_request: true })!)).status, 409)
  assert.equal((await get(issue({ has_password: true })!)).status, 409)
  const metadata = (await (await get(token, origin, 'publicShare')).json()) as Record<string, unknown>
  assert.equal(metadata.direct, true)
  assert.equal(metadata.path, undefined)
  assert.equal(metadata.nas, undefined)
  assert.equal(visits.length, 0)
  const response = await get(token)
  assert.equal(response.headers.get('set-cookie'), null)
  assert.equal(await response.text(), 'downloaded data')
  assert.deepEqual(visits, [
    { url: '/sharing/token', cookie: undefined },
    { url: '/fsdownload/token/Project%20file.txt', cookie: 'visitor=temporary' },
  ])
  accessible = false
  assert.equal((await get(token)).status, 409)
  accessible = true
  const host = 'http://127.0.0.1:' + port
  process.env.DSUI_PUBLIC_ORIGIN = host
  assert.equal((await get(issue({ has_password: true })!, host, 'publicShareTicket')).status, 409)
  assert.equal((await get(issue({ file_request: true })!, host, 'publicShareTicket')).status, 409)
  assert.equal((await get(token, origin, 'publicShareTicket')).status, 403)
  const ticket = (await (await get(token, host, 'publicShareTicket')).json()) as { ticket: string }
  assert.match(ticket.ticket, /^[\da-f-]{36}$/)
  assert.deepEqual(Object.keys(ticket), ['ticket'])
  const target = host + '/publicShareDownload/' + ticket.ticket
  const stream = await fetch(target, { headers: { cookie: 'dsui=admin' } })
  assert.equal(await stream.text(), 'downloaded data')
  assert.equal(stream.headers.get('set-cookie'), null)
  assert.deepEqual(visits.slice(-2), [
    { url: '/sharing/token', cookie: undefined },
    { url: '/fsdownload/token/Project%20file.txt', cookie: 'visitor=temporary' },
  ])
  assert.equal((await fetch(target)).status, 404)
})

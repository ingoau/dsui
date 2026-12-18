import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Activity, signIn } from '../server/session.ts'
import { LoginError } from '../server/dsm.ts'

test('a transfer in flight protects the session, including overlapping streams and failed uploads', async (t) => {
  let now = 1000
  t.mock.method(Date, 'now', () => now)
  const activity = new Activity()
  let finish!: () => void
  const first = activity.transfer(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve
      }),
  )
  now += 3_600_000
  await assert.rejects(
    activity.transfer(async () => {
      throw new Error('interrupted')
    }),
  )
  now += 3_600_000
  assert.equal(activity.expired(), false)
  finish()
  await first
  assert.equal(activity.expired(), false)
  now += 30 * 60_000
  assert.equal(activity.expired(), true)
})

test('failed login budgets use the source and case-insensitive account and expire after five minutes', async (t) => {
  let now = 1000
  t.mock.method(Date, 'now', () => now)
  const login = (account: string, code: number, ip = '192.0.2.23') =>
    signIn(ip, account, async () => {
      if (code) throw new LoginError(code)
      return 'success'
    })
  for (let i = 0; i < 8; i++) await assert.rejects(login('A', 403), { code: 403 })
  for (let i = 0; i < 5; i++) await assert.rejects(login('A', 404), { code: 404 })
  await assert.rejects(login('a', 0), { status: 429 })
  assert.equal(await login('a', 0, '192.0.2.24'), 'success')
  assert.equal(await login('b', 0), 'success')
  for (let i = 0; i < 3; i++) await assert.rejects(login('b', 400), { code: 400 })
  await assert.rejects(login('c', 0), { status: 429 })
  now += 300_001
  assert.equal(await login('a', 0), 'success')
})

test(
  'expired upload, DSM challenge and public origin work through the HTTP server and gateway',
  { timeout: 15000 },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'dsui-test-'))
    const policy = join(dir, 'policy.json')
    await writeFile(policy, JSON.stringify({ users: { alex: { api: true, from: ['127.0.0.1'] } } }))
    t.after(() => rm(dir, { recursive: true, force: true }))
    let calls = 0
    let tokenHeader
    const upstream = createServer(async (req, res) => {
      let body = ''
      for await (const chunk of req) body += chunk
      const params = new URLSearchParams(body)
      const send = (data: unknown) => res.end(JSON.stringify({ success: true, data }))
      const meta = { path: 'entry.cgi', minVersion: 1, maxVersion: 7 }
      if (params.get('api') === 'SYNO.API.Info')
        return send({ 'SYNO.API.Auth': meta, 'SYNO.Core.Desktop.Initdata': meta })
      if (params.get('method') === 'login') {
        calls++
        const otp = params.get('otp_code')
        if (otp === '123456') return send({ sid: 'fixture-session', synotoken: 'fixture-token' })
        return res.end(JSON.stringify({ success: false, error: { code: otp ? 404 : 403 } }))
      }
      tokenHeader = req.headers['x-syno-token']
      return send({ Session: { is_admin: true } })
    })
    upstream.listen(0, '127.0.0.1')
    await once(upstream, 'listening')
    t.after(() => {
      upstream.closeAllConnections()
      upstream.close()
    })
    const address = upstream.address()
    assert.ok(address && typeof address === 'object')
    const url = 'https://nas.example.test'
    const server = spawn(process.execPath, ['server/index.ts'], {
      env: {
        ...process.env,
        HOST: '127.0.0.1',
        PORT: '0',
        PUBLIC_ORIGIN: '',
        DSUI_PUBLIC_ORIGIN: '',
        DSUI_POLICY_FILE: policy,
        DSM_URL: 'http://127.0.0.1:' + address.port,
        ALLOW_HTTP_DSM: 'true',
        DSM_PUBLIC_URL: url,
      },
    })
    t.after(() => {
      server.kill()
    })
    const [message] = await once(server.stdout, 'data', { signal: AbortSignal.timeout(7000) })
    const port = String(message).match(/port: (\d+)/)?.[1]
    assert.ok(port)
    const origin = 'http://127.0.0.1:' + port
    const post = (op: string, body: unknown = {}) =>
      fetch(origin + '/api/' + op, {
        method: 'POST',
        headers: { 'X-DSUI': '1', origin },
        body: JSON.stringify(body),
      })
    const session = await post('session')
    assert.ok(session.headers.get('content-security-policy')?.includes('frame-src ' + url))
    assert.equal((await session.json()).url, url)
    assert.equal((await post('fileUpload', 'x'.repeat(100_000))).status, 401)
    const login = (otp?: string) => post('login', { user: 'alex', password: 'fake', otp })
    assert.equal((await (await login()).json()).code, 403)
    const verified = await login('123456')
    assert.match(verified.headers.get('set-cookie') || '', /HttpOnly/)
    const active = await verified.json()
    assert.equal(active.admin, true)
    assert.equal(tokenHeader, 'fixture-token')
    assert.equal(active.url, url)
    assert.equal(active.insecure, true)
    for (let i = 0; i < 5; i++) assert.equal((await (await login('wrong')).json()).code, 404)
    const blocked = await login()
    assert.equal(blocked.status, 429)
    assert.equal(blocked.headers.get('retry-after'), '300')
    const gateway = await fetch(origin + '/webapi/entry.cgi', {
      method: 'POST',
      body: new URLSearchParams({ api: 'SYNO.API.Auth', method: 'login', account: 'alex', passwd: 'fake' }),
    })
    assert.equal(gateway.status, 429)
    assert.equal(calls, 7)
  },
)

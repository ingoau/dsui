import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import { once } from 'node:events'
import { gateway, policy } from '../server/gateway.ts'

const fixture = {
  trustedProxies: ['127.0.0.1'],
  users: {
    homeassistant: { interactive: false, api: true, from: ['192.0.2.10'] },
    owner: { from: ['2001:db8::/64'] },
    off: { blocked: true },
  },
}
test('policy checks account and address while keeping service login separate', () => {
  const p = policy(fixture)
  assert.ok(!p.allowed('HomeAssistant', '192.0.2.10', 'interactive'))
  assert.ok(p.allowed('homeassistant', '192.0.2.10', 'api'))
  assert.ok(!p.allowed('homeassistant', '192.0.2.11', 'api'))
  assert.ok(!p.allowed('Off', '192.0.2.10', 'interactive'))
  assert.ok(p.allowed('owner', '2001:db8::3', 'interactive'))
  assert.ok(!p.allowed('owner', '2001:db9::1', 'interactive'))
  assert.ok(!policy().gateway('127.0.0.1'))
  assert.ok(!policy({ defaultInteractive: false }).allowed('other', '127.0.0.1', 'interactive'))
  assert.throws(() => policy({ users: { x: { api: true } } }))
  assert.throws(() => policy({ users: { x: { from: ['bad'] } } }))
  assert.throws(() => policy({ users: { x: { block: true } } }))
  const request = {
    socket: { remoteAddress: '::ffff:127.0.0.1' },
    headers: { 'x-real-ip': '192.0.2.10' },
  } as unknown as IncomingMessage
  assert.equal(p.address(request), '192.0.2.10')
  assert.equal(policy().address(request), '127.0.0.1')
})
async function bind(server: Server) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return 'http://127.0.0.1:' + (server.address() as { port: number }).port
}
test('integration session is opaque, ip-bound, and invalidated by logout', async (t) => {
  const upstream = createServer(async (req, res) => {
    let raw = ''
    for await (const part of req) raw += part
    const body = new URLSearchParams(raw)
    const api = body.get('api')
    const entry = { path: 'entry.cgi', minVersion: 1, maxVersion: 6 }
    let data = {}
    if (api === 'SYNO.API.Info') data = { 'SYNO.API.Auth': entry, 'SYNO.DSM.Info': entry }
    else if (body.get('method') === 'login') data = { sid: 'private', synotoken: 'token' }
    else {
      assert.equal(body.get('_sid'), 'private')
      assert.equal(req.headers.cookie, undefined)
      data = { model: 'DS123' }
    }
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ success: true, data }))
  })
  const target = await bind(upstream)
  const rules = policy({
    ...fixture,
    users: { homeassistant: { interactive: false, api: true, from: ['192.0.2.0/24'] } },
  })
  const proxy = createServer((req, res) => gateway(target, req, res, rules))
  const url = (await bind(proxy)) + '/webapi/entry.cgi'
  t.after(() => {
    proxy.close()
    upstream.close()
  })
  const call = async (args: Record<string, string>, ip = '192.0.2.10') =>
    (
      await fetch(url, { method: 'POST', headers: { 'x-real-ip': ip }, body: new URLSearchParams(args) })
    ).json() as Promise<any>
  const login = { api: 'SYNO.API.Auth', method: 'login', passwd: 'test', account: 'homeassistant' }
  assert.equal((await call({ ...login, account: 'not-configured' })).success, false)
  const account = await call(login)
  assert.deepEqual(Object.keys(account.data), ['sid'])
  assert.notEqual(account.data.sid, 'private')
  const params = { api: 'SYNO.DSM.Info', method: 'getinfo', version: '1', _sid: account.data.sid }
  assert.equal((await call(params)).data.model, 'DS123')
  assert.equal((await call(params, '192.0.2.11')).success, false)
  assert.equal((await call({ ...params, _sid: 'private' })).success, false)
  assert.equal((await call({ ...params, api: 'SYNO.API.Auth', method: 'logout' })).success, true)
  assert.equal((await call(params)).success, false)
})

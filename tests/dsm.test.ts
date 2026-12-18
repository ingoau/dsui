import test from 'node:test'
import assert from 'node:assert/strict'
import { DSM, normalize } from '../server/dsm.ts'
import { operation } from '../server/operations.ts'
import { panels } from '../server/settings.ts'
const client = new DSM('https://nas.example')
test('discover, authenticate, encode and log out without exposing the password in URLs', async (t) => {
  const urls: string[] = []
  const requests: URLSearchParams[] = []
  const schema = { path: 'entry.cgi', requestFormat: 'JSON', minVersion: 1, maxVersion: 7 }
  const queue = [
    { 'SYNO.API.Auth': schema, 'SYNO.Core.User': schema },
    { sid: 'session', synotoken: 'test-token' },
    { users: [{ name: 'Alex', expired: 'now' }] },
    {},
  ]
  t.mock.method(globalThis, 'fetch', async (url: URL, args: RequestInit) => {
    urls.push(url.href)
    requests.push(args.body as URLSearchParams)
    return Response.json({ success: true, data: queue.shift() })
  })
  await client.login('Alex', 'pass+word', '012345')
  assert.equal((await operation(client, 'users', {}))[0].disabled, true)
  await client.logout()
  assert.equal(requests[1].get('passwd'), 'pass+word')
  assert.equal(requests[1].get('otp_code'), '012345')
  assert.equal(requests[2].get('type'), '"local"')
  assert.equal(requests[2].get('_sid'), 'session')
  assert.match(urls[2], /SynoToken=test-token/)
  assert.ok(!urls.join('').includes('pass'))
})
test('settings validate fields, check concurrent edits and read back changes', async (t) => {
  const values = { enable: true, portnum: 22, password: 'private' }
  let writes = 0
  t.mock.method(client, 'call', async (_: string, m: string, p: any) => {
    if (m === 'set') {
      writes++
      Object.assign(values, p)
    }
    return values
  })
  const change = { id: 'sftp', changes: { portnum: 2222 }, previous: { portnum: 22 } }
  await assert.rejects(operation(client, 'save', { ...change, changes: { portnum: -1 } }))
  await assert.rejects(operation(client, 'save', { ...change, previous: { portnum: 23 } }))
  await assert.rejects(operation(client, 'save', { ...change, changes: { password: 'abc' } }))
  const saved = await operation(client, 'save', change)
  assert.equal(saved.portnum, 2222)
  assert.ok(!('password' in saved))
  assert.equal(writes, 1)
  assert.equal(new Set(panels.map((x) => x.id)).size, panels.length)
})
test('reject unknown operations, invalid file paths and unsupported APIs', async () => {
  await assert.rejects(operation(client, 'unknown', {}), /Unknown/)
  await assert.rejects(operation(client, 'files', { path: '/folder/../other' }), /Invalid/)
  await assert.rejects(operation(client, 'storage', {}), /advertise/)
})
test('normalize DSM metrics in MB per second', () => {
  const result = normalize('metrics', {
    cpu: { user_load: 15, system_load: 2 },
    memory: { real_usage: 20 },
    network: [{ device: 'total', rx: 12000000, tx: 3000000 }],
  }) as any[]
  assert.equal(result[0].down, 12)
  assert.equal(result[0].cpu, 17)
})

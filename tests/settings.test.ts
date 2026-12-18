import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DSM } from '../server/dsm.ts'
import { operation } from '../server/operations.ts'

test('web settings protect the connected DSM port and HTTP session without blocking other edits', async () => {
  const c = new DSM('https://nas.example:5001')
  c.admin = true
  const web = { http_port: 5000, https_port: 5001, enable_https_redirect: false, enable_ssdp: true }
  let writes = 0
  c.call = async (api, method, params) => {
    assert.equal(api, 'SYNO.Core.Web.DSM')
    if (method === 'set') {
      writes++
      Object.assign(web, params)
    }
    return web
  }
  const save = (changes: Partial<typeof web>) =>
    operation(c, 'save', { id: 'web', previous: { ...web }, changes })
  await assert.rejects(save({ https_port: 5555, enable_ssdp: false }), /port 5001.*DSM_URL/)
  c.base = 'http://nas.example:5000'
  await assert.rejects(save({ http_port: 5555 }), /port 5000.*DSM_URL/)
  await assert.rejects(save({ enable_https_redirect: true }), /DSM_URL to HTTPS/)
  assert.equal(writes, 0)

  await save({ https_port: 443, enable_ssdp: false })
  c.base = 'https://nas.example'
  await assert.rejects(save({ https_port: 5001 }), /port 443.*DSM_URL/)
  await save({ http_port: 8080, enable_https_redirect: true })
  assert.equal(writes, 2)
  assert.deepEqual(web, { http_port: 8080, https_port: 443, enable_https_redirect: true, enable_ssdp: false })
})

test('enabling a firewall checks current rules and default policy on every interface', async () => {
  const c = new DSM('https://nas.example:5001')
  c.admin = true
  const fw = { profile_name: 'Home', enable_firewall: false }
  const rule = { enable: true, policy: 'drop' }
  const profile = {
    name: 'Home',
    global: { policy: 'allow', rules: [{ enable: true, policy: 'allow' }] },
    eth0: { policy: 'allow', rules: [rule] },
  }
  const writes: boolean[] = []
  c.call = async (api, method, params: any) => {
    if (api === 'SYNO.Core.Security.Firewall.Profile') {
      assert.equal(method, 'get')
      assert.deepEqual(params, { name: fw.profile_name })
      return { profile }
    }
    assert.equal(api, 'SYNO.Core.Security.Firewall')
    if (method === 'set') {
      writes.push(params.enable_firewall)
      fw.enable_firewall = params.enable_firewall
    }
    return fw
  }
  const toggle = (enabled: boolean) =>
    operation(c, 'save', { id: 'firewall', previous: { ...fw }, changes: { enable_firewall: enabled } })
  await assert.rejects(toggle(true), /connection test in DSM/)
  rule.enable = false
  profile.global.policy = 'drop'
  await assert.rejects(toggle(true), /connection test in DSM/)
  profile.global.policy = 'allow'
  profile.eth0.policy = 'drop'
  await assert.rejects(toggle(true), /connection test in DSM/)
  assert.deepEqual(writes, [])
  profile.eth0.policy = 'allow'
  await toggle(true)
  rule.enable = true
  await toggle(false)
  assert.deepEqual(writes, [true, false])
})

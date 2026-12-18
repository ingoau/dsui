import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DSM } from '../server/dsm.ts'
import { access } from '../server/access.ts'
import { operation } from '../server/operations.ts'

test('a differently cased login cannot disable or demote itself', async () => {
  const c = new DSM('https://example.invalid')
  c.admin = true
  c.user = 'Alex'
  const calls: string[] = []
  c.call = async (api, method, params: any) => {
    calls.push(api + '.' + method)
    if (method === 'set') assert.equal(params.name, 'Jamie')
    return {}
  }
  await assert.rejects(operation(c, 'account', { name: 'alex', disabled: true }), /own account/)
  await assert.rejects(
    operation(c, 'membership', { user: 'alex', group: 'Administrators', member: false }),
    /own administrator access/,
  )
  assert.deepEqual(calls, [])
  await operation(c, 'account', { name: 'Jamie', disabled: true })
  assert.deepEqual(calls, ['SYNO.Core.User.set'])
})

test('Access requires a current revision and confirmation before changing a share', async () => {
  const c = new DSM('https://example.invalid')
  const share = {
    name: 'docs',
    vol_path: '/volume1',
    desc: 'A',
    quota_value: 1024,
    enable_recycle_bin: true,
    recycle_bin_admin_only: true,
    hidden: false,
    hide_unreadable: false,
  }
  let writes = 0
  c.call = async (api, method, p: any) => {
    assert.equal(api, 'SYNO.Core.Share')
    if (method === 'list') return { shares: [share] }
    assert.equal(method, 'set')
    writes++
    assert.equal(p.shareinfo.share_quota, 2048)
    assert.equal(p.shareinfo.hide_unreadable, true)
    share.hide_unreadable = p.shareinfo.hide_unreadable
    share.quota_value = p.shareinfo.share_quota
  }
  const { rows, revision } = await access(c, 'shares', {})
  const request = {
    revision,
    index: 0,
    verb: 'update',
    draft: { ...rows![0], quota: '2048', hideUnreadable: true },
  }
  await assert.rejects(access(c, 'shares', request), /Review/)
  await assert.rejects(access(c, 'shares', { ...request, confirmed: true, revision: 'old' }), /Reload/)
  assert.equal(writes, 0)
  await access(c, 'shares', { ...request, confirmed: true })
  assert.equal(writes, 1)
})

test('Access keeps opaque NFS properties server side and preserves unrelated rules', async () => {
  const c = new DSM('https://example.invalid')
  const rule = {
    client: '192.0.2.8',
    root_squash: 'guest',
    privilege: 'ro',
    security_flavor: { sys: true },
    internal: 'private',
  }
  let rules = [rule, { ...rule, client: '192.0.2.9' }]
  c.call = async (_, method, p: any) => {
    if (method === 'load') return { rule: rules }
    assert.equal(method, 'save')
    rules = p.rule
  }
  const result = await access(c, 'nfs', { name: 'docs' })
  assert.ok(!JSON.stringify(result).includes('private'))
  await access(c, 'nfs', {
    name: 'docs',
    confirmed: true,
    revision: result.revision,
    verb: 'remove',
    index: 1,
  })
  assert.deepEqual(rules, [rule])
})

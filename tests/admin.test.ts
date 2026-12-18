import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DSM } from '../server/dsm.ts'
import { admin } from '../server/admin.ts'
import { createAdminDemo } from '../src/AdminDemo.ts'
import type { Data } from '../server/model.ts'

test('Power schedules keep both lists and preserve device fields, reject overlaps and stale revisions', async () => {
  const c = new DSM('https://example.invalid')
  const initial = { enabled: true, hour: 9, min: 15, weekdays: '1,3,5', extra: 'preserved' }
  let schedules = { poweron_tasks: [initial], poweroff_tasks: [] }
  let writes = 0
  c.call = async (api, method, params: any) => {
    assert.equal(api, 'SYNO.Core.Hardware.PowerSchedule')
    if (method === 'load') return structuredClone(schedules)
    assert.equal(method, 'save')
    schedules = params
    writes++
  }
  const area = 'powerSchedule'
  const { revision, rows } = await admin(c, { area })
  assert.equal(rows![0].time, '09:15')
  assert.ok(!JSON.stringify(rows).includes('preserved'))
  const request = {
    area,
    revision,
    confirmed: true,
    verb: 'create',
    draft: { type: 'poweroff_tasks', enabled: true, time: '09:15', days: '1' },
  }
  await assert.rejects(admin(c, request), /Another enabled/)
  request.draft.time = '23:30'
  await admin(c, request)
  assert.deepEqual(schedules.poweron_tasks, [initial])
  assert.deepEqual(schedules.poweroff_tasks, [{ hour: 23, min: 30, enabled: true, weekdays: '1' }])
  await assert.rejects(admin(c, request), /changed/)
  assert.equal(writes, 1)
})

test('Reverse proxy changes retain unprojected headers and ACLs', async () => {
  const c = new DSM('https://example.invalid')
  let entry = {
    UUID: 'id',
    description: 'drive',
    frontend: { fqdn: 'drive.test', port: 443, protocol: 1, acl: 'private', https: { hsts: true } },
    backend: { fqdn: 'localhost', port: 80, protocol: 0 },
    customize_headers: [{ name: 'x', value: 'private' }],
  }
  c.call = async (_, method, p: any) => {
    if (method === 'list') return { entries: [entry] }
    assert.equal(method, 'update')
    entry = p.entry
  }
  const area = 'reverse'
  const { revision, rows } = await admin(c, { area })
  assert.ok(!JSON.stringify(rows).includes('private'))
  const body = {
    area,
    verb: 'update',
    index: 0,
    confirmed: true,
    revision,
    draft: { ...rows![0], targetPort: '70000' },
  }
  await assert.rejects(admin(c, body), /65535/)
  await admin(c, { ...body, draft: { ...body.draft, targetPort: '8080' } })
  assert.equal(entry.backend.port, 8080)
  assert.equal(entry.frontend.acl, 'private')
  assert.equal(entry.customize_headers[0].value, 'private')
})

test('The firewall editor preserves other adapters and blocks live edits which can remove admin access', async () => {
  const c = new DSM('https://example.invalid')
  c.info['SYNO.Core.Security.Firewall.Profile.Apply'] = { path: 'entry.cgi', minVersion: 1, maxVersion: 1 }
  const rule = {
    name: 'Home',
    port_group: 'all',
    ports: 'all',
    protocol: 'all',
    source_ip_group: 'all',
    source_ip: 'all',
    policy: 'allow',
    enable: true,
    port_direction: 'destination',
  }
  let profile = {
    name: 'Default',
    global: { policy: 'drop', rules: [rule] },
    eth0: { policy: 'allow', rules: [] },
  }
  const writes: string[] = []
  c.call = async (api, method, p: any) => {
    if (method === 'get')
      return api.endsWith('Profile')
        ? structuredClone(profile)
        : { profile_name: 'Default', enable_firewall: true }
    writes.push(method)
    if (method === 'set') profile = p.profile
    return method === 'start' ? { task_id: 'task' } : { finish: true }
  }
  const area = 'firewall'
  const { revision } = await admin(c, { area })
  const b = { area, revision, confirmed: true, index: 0, verb: 'remove' }
  await assert.rejects(admin(c, b), /block your connection/)
  assert.deepEqual(writes, [])
  await admin(c, {
    ...b,
    verb: 'create',
    draft: {
      name: 'Media',
      enabled: true,
      policy: 'allow',
      source: '192.0.2.1',
      protocol: 'tcp',
      ports: '5555',
    },
  })
  assert.deepEqual(writes, ['set', 'start', 'status', 'stop'])
  assert.deepEqual(profile.global.rules[0], rule)
  assert.deepEqual(profile.eth0, { policy: 'allow', rules: [] })
})

test('Quotas require a complete list, preserve unrelated users and ignore changes in usage', async () => {
  const c = new DSM('https://example.invalid')
  let items = [
    { username: 'alex', quota_size: 0 },
    { username: 'jamie', quota_size: 400 },
  ]
  let total = 3,
    used = 30
  c.call = async (_, method, p: any) => {
    if (method === 'list') return { total, items: items.map((x) => ({ ...x, quota_used: used++ })) }
    items = p.quotas
  }
  const query = { area: 'quotas', name: 'Docs' }
  await assert.rejects(admin(c, query), /Incomplete/)
  total = 2
  const { revision } = await admin(c, query)
  await admin(c, { ...query, confirmed: true, revision, index: 0, verb: 'update', draft: { quota: '80' } })
  assert.deepEqual(items, [
    { username: 'alex', quota_size: 80 * 1024 ** 2 },
    { username: 'jamie', quota_size: 400 },
  ])
})

test('Demo settings changes only affect the selected share and session', () => {
  const data = { users: [{ name: 'alex' }, { name: 'jamie' }] } as Data
  const a = createAdminDemo(data),
    b = createAdminDemo(data)
  const q = { area: 'permissions', name: 'Media' }
  const { revision } = a(q)
  a({ ...q, index: 1, verb: 'update', confirmed: true, revision, draft: { permission: 'Deny' } })
  assert.equal(a(q).rows![1].permission, 'Deny')
  assert.equal(a({ ...q, name: 'Other' }).rows![1].permission, 'Read only')
  assert.equal(b(q).rows![1].permission, 'Read only')
})

test('Account deletion requires exact confirmation and refuses the current or built-in user', async () => {
  const c = new DSM('https://example.invalid')
  c.user = 'Alex'
  let users = [{ name: 'alex' }, { name: 'admin' }, { name: 'jamie' }]
  let deletes = 0
  c.call = async (_, method, p: any) => {
    if (method === 'list') return { users }
    assert.equal(method, 'delete')
    assert.equal(p.name, 'jamie')
    deletes++
    users = users.filter((u) => u.name !== p.name)
  }
  const area = 'users'
  const { revision } = await admin(c, { area })
  const remove = (index: number, confirmation: string) =>
    admin(c, { area, index, verb: 'remove', draft: { confirmation }, revision, confirmed: true })
  await assert.rejects(remove(0, 'alex'), /cannot be removed/)
  await assert.rejects(remove(1, 'admin'), /cannot be removed/)
  await assert.rejects(remove(2, 'Jamie'), /exact account/)
  assert.equal(deletes, 0)
  await remove(2, 'jamie')
  assert.equal(deletes, 1)
})

test('Email recipient updates retain SMTP secrets on the server and refuse unexpected profile payloads', async () => {
  const c = new DSM('https://example.invalid')
  let mail: unknown[] = ['user@example.test']
  c.call = async (_, method, p: any) => {
    if (method === 'get')
      return { mail, enable_mail: true, smtp_auth: { password: 'smtp-private-test-credential' } }
    assert.deepEqual(p, { mail: ['a@example.test', 'b@example.test'] })
    mail = p.mail
  }
  const area = 'recipients'
  const first = await admin(c, { area })
  assert.ok(!JSON.stringify(first).includes('smtp-private-test-credential'))
  const write = (addresses: string) =>
    admin(c, {
      area,
      revision: first.revision,
      index: 0,
      verb: 'update',
      confirmed: true,
      draft: { addresses },
    })
  await assert.rejects(write(''), /Disable email/)
  await assert.rejects(write('a@example.test, A@example.test'), /twice/)
  await write('a@example.test, b@example.test')
  mail = [{ name: 'unexpected' }]
  await assert.rejects(admin(c, { area }), /profiles/)
})

test('Ethernet changes protect the management address and scope VLAN writes to a secondary adapter', async () => {
  const c = new DSM('https://192.0.2.5:5001')
  const ports = [
    {
      ifname: 'eth0',
      ip: '192.0.2.5',
      use_dhcp: true,
      is_default_gateway: true,
      enable_vlan: false,
      mtu: 1500,
    },
    {
      ifname: 'eth1',
      ip: '198.51.100.12',
      use_dhcp: true,
      is_default_gateway: false,
      enable_vlan: false,
      mtu: 1500,
    },
  ]
  let writes = 0
  c.call = async (api, method, p: any) => {
    assert.equal(api, 'SYNO.Core.Network.Ethernet')
    if (method === 'list') return ports
    assert.equal(method, 'set')
    assert.equal(p.configs.length, 1)
    assert.equal(p.configs[0].ifname, 'eth1')
    assert.equal(p.configs[0].vlan_id, 20)
    Object.assign(ports[1], p.configs[0])
    writes++
  }
  const area = 'ethernet'
  const { rows, revision } = await admin(c, { area })
  const b = {
    area,
    index: 1,
    revision,
    verb: 'update',
    confirmed: true,
    draft: { ...rows![1], tagged: true, vlan: '20' },
  }
  await assert.rejects(admin(c, { ...b, index: 0 }), /Manage this entry/)
  await assert.rejects(admin(c, { ...b, draft: { ...b.draft, vlan: '4095' } }), /4094/)
  assert.equal(writes, 0)
  await admin(c, b)
  assert.equal(writes, 1)
  c.base = 'https://192.0.2.8'
  assert.ok((await admin(c, { area })).rows!.every((r) => r.readOnly))
})

test('static Ethernet and bond addresses must stay outside the entire management subnet', async () => {
  const c = new DSM('https://192.0.2.10')
  c.info['SYNO.Core.Network.Bond'] = { minVersion: 1, maxVersion: 2, path: 'entry.cgi' }
  const ports = ['eth0', 'eth1', 'eth2'].map((ifname, i) => ({
    ifname,
    ip: i ? '' : '192.0.2.10',
    mask: i ? '' : '255.255.255.0',
    use_dhcp: true,
    is_default_gateway: i === 0,
    enable_vlan: false,
    mtu: 1500,
  }))
  const calls: string[] = []
  c.call = async (api, method, params: any) => {
    if (method === 'list') return api.endsWith('.Bond') ? [] : ports
    calls.push(method)
    if (method === 'set') Object.assign(ports[1], params.configs[0])
    return {}
  }
  const change = async (area: 'ethernet' | 'bonds', address: string, mask: string) => {
    const { rows, newEntry, revision } = await admin(c, { area })
    const initial = area === 'bonds' ? { ...newEntry, members: 'eth1,eth2' } : rows![1]
    return admin(c, {
      area,
      revision,
      index: 1,
      confirmed: true,
      verb: area === 'bonds' ? 'create' : 'update',
      draft: { ...initial, dhcp: false, address, mask },
    })
  }
  for (const area of ['ethernet', 'bonds'] as const) {
    await assert.rejects(change(area, '192.0.2.130', '255.255.255.128'), /overlaps/)
    await assert.rejects(change(area, '192.0.3.10', '255.255.254.0'), /overlaps/)
  }
  ports[0].mask = ''
  await assert.rejects(change('ethernet', '192.0.3.10', '255.255.255.0'), /management subnet mask/)
  assert.deepEqual(calls, [])
  ports[0].mask = '255.255.255.0'
  await change('ethernet', '192.0.3.10', '255.255.255.0')
  assert.deepEqual(calls, ['set'])
})

test('Bonds exclude the active route and require a successful DSM feasibility check before creation or removal', async () => {
  const c = new DSM('https://192.0.2.10')
  c.info['SYNO.Core.Network.Bond'] = { minVersion: 1, maxVersion: 2, path: 'entry.cgi' }
  const ports = ['eth0', 'eth1', 'eth2'].map((ifname, i) => ({
    ifname,
    ip: i ? '' : '192.0.2.10',
    use_dhcp: true,
    is_default_gateway: i === 0,
    enable_vlan: false,
    mtu: 1500,
  }))
  let bonds: Record<string, unknown>[] = []
  const calls: string[] = []
  c.call = async (api, method, p: any) => {
    if (method === 'list') return api.endsWith('.Bond') ? bonds : ports
    calls.push(method)
    if (method === 'create')
      bonds = [
        {
          ifname: 'bond0',
          mode: p.mode,
          slaves: p.slaves.map((ifname: string) => ({ ifname })),
          ...p.ipconfig,
        },
      ]
    if (method === 'delete') bonds = []
    return {}
  }
  const area = 'bonds'
  const { newEntry, revision } = await admin(c, { area })
  const create = (members: string) =>
    admin(c, { area, revision, verb: 'create', confirmed: true, draft: { ...newEntry, members } })
  await assert.rejects(create('eth0,eth1'), /two available/)
  assert.deepEqual(calls, [])
  await create('eth1,eth2')
  const state = await admin(c, { area })
  assert.equal(state.rows![0].members, 'eth1, eth2')
  await admin(c, { area, index: 0, revision: state.revision, verb: 'remove', confirmed: true })
  assert.deepEqual(calls, ['create_check', 'create', 'delete_check', 'delete'])
})

test('Windows ACL writes target only the server-derived root and refuse a self-denial', async () => {
  const c = new DSM('https://example.invalid')
  c.user = 'admin'
  let deny = true
  const acl: Record<string, any>[] = []
  const calls: string[] = []
  c.call = async (api, method, p: any) => {
    if (api === 'SYNO.Core.Share')
      return { shares: [{ name: 'Docs', vol_path: '/volume1', is_aclmode: true }] }
    if (api === 'SYNO.Core.User') return { users: [{ name: 'jamie' }] }
    if (method === 'get') return { acl, is_acl: true, change_permission: true, is_inherited: true }
    calls.push(method)
    assert.equal(p.file_path, '/volume1/Docs')
    assert.equal(p.acl_recur, false)
    if (method === 'check_self_denied') return { is_denied: deny }
    assert.equal(method, 'set')
    acl.push({ ...p.rules[0], level: 0 })
    return {}
  }
  const q = { area: 'acl', name: 'Docs' }
  await assert.rejects(admin(c, { ...q, name: 'Docs_SYNOFM_other' }), /shared folder/)
  const { newEntry, revision } = await admin(c, q)
  const b = {
    ...q,
    revision,
    verb: 'create',
    confirmed: true,
    draft: { ...newEntry, name: 'jamie', file_path: '/volume1/other' },
  }
  await assert.rejects(admin(c, b), /keep access/)
  deny = false
  await admin(c, b)
  assert.deepEqual(calls, ['check_self_denied', 'check_self_denied', 'set'])
  assert.equal(acl[0].permission.read_data, true)
  assert.equal(acl[0].permission.take_ownership, false)
})

test('Account quotas send only one changed share, with MiB units', async () => {
  const c = new DSM('https://example.invalid')
  let quota = 128
  c.call = async (_, method, p: any) => {
    if (method === 'get')
      return {
        group_quota: [{ volume: '/volume1', support_share_quota: true, shares: [{ name: 'Docs', quota }] }],
      }
    assert.deepEqual(p, { name: 'editors', group_quota: [{ share: 'Docs', quota: 2048 }] })
    quota = 2048
  }
  const q = { area: 'accountQuota', name: 'editors', groups: true }
  const { revision } = await admin(c, q)
  await admin(c, { ...q, verb: 'update', index: 0, revision, confirmed: true, draft: { quota: '2048' } })
})

test('Editing a single mail profile keeps other profiles and private SMTP keys out of the projected rows', async () => {
  const c = new DSM('https://example.invalid')
  let profiles = [
    { name: 'Ops', profile_id: 1, config: { mail: 'a@example.test' } },
    { name: 'Alerts', profile_id: 5, config: { mail: 'alerts@example.test', key: 'private-test-key' } },
  ]
  c.call = async (_, method, p: any) => {
    if (method === 'get') return { profiles, enable_mail: true }
    profiles = p.profiles
  }
  const q = { area: 'recipients' }
  const { rows, revision } = await admin(c, q)
  assert.ok(!JSON.stringify(rows).includes('private-test-key'))
  await admin(c, {
    ...q,
    verb: 'update',
    confirmed: true,
    index: 0,
    revision,
    draft: { addresses: 'a@example.test, b@example.test' },
  })
  assert.equal(profiles[0].config.mail, 'a@example.test;b@example.test')
  assert.equal(profiles[1].config.key, 'private-test-key')
})

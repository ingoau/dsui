import type { Data } from '../server/model.ts'

type Row = Record<string, string | boolean>
type Request = {
  area: string
  name?: string
  groups?: boolean
  verb?: string
  index?: number
  draft?: Row
  confirmed?: boolean
  revision?: string
}

// Each simulated session owns its configuration. Never keep submitted passwords.
export function createAdminDemo(data: Data) {
  const overrides = new Map<string, Row[]>()
  const revisions = new Map<string, number>()
  function initial(area: string, groups?: boolean): Row[] {
    switch (area) {
      case 'recipients':
        return [{ name: 'Recipients', addresses: 'alex@example.com' }]
      case 'rules':
        return [
          { name: 'Volume running low on space', severity: 'Warning', group: 'Storage', readOnly: true },
          { name: 'Drive health status changed', severity: 'Critical', group: 'Storage', readOnly: true },
          { name: 'Backup finished', severity: 'Information', group: 'Hyper Backup', readOnly: true },
          { name: 'Account blocked', severity: 'Warning', group: 'Security', readOnly: true },
        ]
      case 'webhooks':
        return []
      case 'users':
        return data.users.map((u) => ({
          name: u.name,
          description: u.description,
          email: u.email ?? '',
          self: u.name === 'alex',
          removable: !['alex', 'admin', 'guest'].includes(u.name),
        }))
      case 'groups':
        return data.groups.map((g) => ({
          ...g,
          removable: !['administrators', 'users', 'http'].includes(g.name),
        }))
      case 'shares':
        return data.shares.map((s) => ({
          name: s.name,
          volume: s.volume,
          desc: s.description || '',
          bin: s.bin,
          hidden: false,
          admin: true,
          quota: '0',
          acl: true,
        }))
      case 'permissions':
        return (groups ? data.groups : data.users).map((u, i) => ({
          name: u.name,
          permission: ['Read & write', 'Read only', 'Read only', 'Not set', 'Deny'][i] ?? 'Not set',
          admin: i === 0,
          readOnly: i === 0,
        }))
      case 'quotas':
        return data.users.map((u, i) => ({
          name: u.name,
          quota: i === 1 ? '102400' : '0',
          used: String(i * 203),
        }))
      case 'nfs':
        return [
          {
            client: '192.168.1.0/24',
            privilege: 'ro',
            squash: 'guest',
            sys: true,
            kerberos: false,
            integrity: false,
            privacy: false,
            async: false,
            insecure: false,
            crossmnt: false,
          },
        ]
      case 'powerSchedule':
        return [
          { type: 'poweron_tasks', days: '1,2,3,4,5', time: '07:30', enabled: true },
          { type: 'poweroff_tasks', days: '5', time: '22:00', enabled: false },
        ]
      case 'firewall':
        return [
          {
            name: 'Home network',
            policy: 'allow',
            source: '192.168.1.0/24',
            ports: 'all',
            protocol: 'all',
            adapter: 'global',
            enabled: true,
          },
          {
            name: 'File sharing',
            policy: 'allow',
            source: '192.168.2.2',
            ports: '445',
            protocol: 'tcp',
            adapter: 'global',
            enabled: true,
          },
        ]
      case 'cert':
        return [
          {
            name: 'nas.example.com',
            desc: 'Home',
            primary: true,
            issuer: "Let's Encrypt",
            expires: '2027-02-22',
            service: 'DSM, File Station',
          },
          {
            name: 'drive.example.com',
            desc: 'Drive',
            primary: false,
            issuer: "Let's Encrypt",
            expires: '2027-02-20',
            service: 'Synology Drive',
          },
        ]
      case 'reverse':
        return [
          {
            name: 'Drive',
            source: 'drive.example.com',
            sourceProtocol: '1',
            sourcePort: '443',
            target: 'localhost',
            targetPort: '10003',
            targetProtocol: '1',
            hsts: true,
            restricted: false,
            headers: '0',
          },
        ]
      case 'ethernet':
        return data.interfaces.map((n, i) => ({
          name: n.name,
          address: n.ip,
          mask: '255.255.255.0',
          gateway: i ? '' : '192.168.1.1',
          primary: !i,
          dhcp: false,
          vlan: i ? '30' : '',
          mtu: '1500',
          status: n.status,
          readOnly: true,
        }))
      case 'bonds':
        return []
      default:
        throw Error('Unknown admin area.')
    }
  }
  return (b: Request) => {
    const { area, groups, name, verb, index = -1, draft = {} } = b
    const key = JSON.stringify([area, groups === true, name])
    const base = initial(area, groups)
    const saved = overrides.get(key)
    const rows = !saved
      ? base
      : ['users', 'groups', 'shares', 'permissions', 'quotas'].includes(area)
        ? base.map((r) => saved.find((s) => s.name === r.name) ?? r)
        : [...saved]
    const revision = revisions.get(key) ?? 0
    if (!verb) return { rows: structuredClone(rows), revision: String(revision) }
    if (!b.confirmed || b.revision !== String(revision))
      throw Error('Settings changed. Reload before saving.')
    const row = rows[index]
    if (verb !== 'create' && (!row || row.readOnly)) throw Error('This entry cannot be edited.')
    if (verb === 'password') return { message: 'Demo password request completed. No password was stored.' }
    if (verb === 'remove') {
      if (area === 'users' || area === 'groups') {
        if (!row.removable || draft.confirmation !== row.name) throw Error('Confirm the exact account name.')
        data[area] = data[area].filter((u) => u.name !== row.name)
      }
      rows.splice(index, 1)
    } else {
      const entry = { ...row, ...draft }
      if (area === 'nfs') {
        if (!entry.sys && !entry.kerberos && !entry.integrity && !entry.privacy)
          throw Error('Choose at least one authentication method.')
        if (rows.some((x, i) => i !== index && entry.client === x.client))
          throw Error('This client already has a rule.')
      }
      if (area === 'powerSchedule' && !entry.days) throw Error('Select at least one day.')
      if (area === 'cert' && entry.primary)
        rows.forEach((r, i) => {
          rows[i] = { ...r, primary: false }
        })
      if (area === 'reverse' && entry.sourceProtocol === '0') entry.hsts = false
      if (area === 'firewall') entry.adapter ||= 'global'
      if (verb === 'create') rows.push(entry)
      else rows[index] = entry
      if (area === 'users')
        data.users = data.users.map((u) =>
          u.name === entry.name
            ? { ...u, email: String(entry.email), description: String(entry.description) }
            : u,
        )
      if (area === 'groups')
        data.groups = data.groups.map((g) =>
          g.name === entry.name ? { ...g, description: String(entry.description) } : g,
        )
      if (area === 'shares')
        data.shares = data.shares.map((s) =>
          s.name === entry.name ? { ...s, bin: !!entry.bin, description: String(entry.desc) } : s,
        )
    }
    overrides.set(key, rows)
    revisions.set(key, revision + 1)
    return { message: 'Saved in this demo session.' }
  }
}

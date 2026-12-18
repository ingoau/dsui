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
  const acl = {
    owner: 'user',
    name: '',
    policy: 'allow',
    level: '0',
    this_folder: true,
    child_files: false,
    child_folders: false,
    all_descendants: false,
    read_data: true,
    read_attr: true,
    read_ext_attr: true,
    read_perm: true,
    exe_file: true,
  }
  const overrides = new Map<string, Row[]>()
  const revisions = new Map<string, number>()
  function initial(area: string, groups?: boolean): Row[] {
    switch (area) {
      case 'acl':
        return [
          { ...acl, name: 'editors', owner: 'group', write_data: true, child_files: true },
          {
            ...acl,
            name: 'administrators',
            owner: 'group',
            readOnly: true,
            change_perm: true,
            take_ownership: true,
          },
        ]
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
          hidden: s.hidden ?? false,
          hideUnreadable: s.hideUnreadable ?? false,
          admin: s.binAdminOnly ?? true,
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
      case 'accountQuota':
        return data.shares.map((s) => ({ name: s.name, target: 'share', quota: '0' }))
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
          dhcp: !!i,
          dns: '',
          tagged: !!i,
          vlan: i ? '30' : '',
          mtu: '1500',
          status: n.status,
          readOnly: !i,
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
    if (!verb) {
      const newEntry =
        area === 'acl'
          ? acl
          : area === 'bonds' && !rows.length
            ? {
                available: 'LAN 3,LAN 4',
                members: '',
                mode: 'active-backup',
                tagged: false,
                vlan: '',
                dhcp: true,
                address: '',
                dns: '',
                gateway: '',
                mask: '255.255.255.0',
                mtu: '1500',
              }
            : undefined
      return { rows: structuredClone(rows), revision: String(revision), newEntry }
    }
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
      if (area === 'bonds' && verb === 'create') {
        if (String(entry.members).split(',').length < 2) throw Error('Select two interfaces.')
        entry.name = 'Bond 1'
      }
      if (
        (area === 'ethernet' || area === 'bonds') &&
        entry.tagged &&
        !(Number(entry.vlan) >= 1 && Number(entry.vlan) <= 4094)
      )
        throw Error('Choose a VLAN ID between 1 and 4094.')
      if (
        area === 'acl' &&
        verb === 'create' &&
        !data[entry.owner === 'user' ? 'users' : 'groups'].some((u) => u.name === entry.name)
      )
        throw Error('Enter the name of a local account.')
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
          s.name === entry.name
            ? {
                ...s,
                bin: !!entry.bin,
                description: String(entry.desc),
                hidden: !!entry.hidden,
                hideUnreadable: !!entry.hideUnreadable,
                binAdminOnly: !!entry.admin,
              }
            : s,
        )
    }
    overrides.set(key, rows)
    revisions.set(key, revision + 1)
    return { message: 'Saved in this demo session.' }
  }
}

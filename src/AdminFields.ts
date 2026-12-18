export type Values = Record<string, string | boolean>
export type AdminArea =
  | 'users'
  | 'groups'
  | 'shares'
  | 'quotas'
  | 'accountQuota'
  | 'permissions'
  | 'acl'
  | 'nfs'
  | 'cert'
  | 'reverse'
  | 'firewall'
  | 'ethernet'
  | 'bonds'
  | 'powerSchedule'
  | 'recipients'
  | 'rules'
  | 'webhooks'
export type Operation = 'create' | 'update' | 'password' | 'remove'
type Kind = 'text' | 'password' | 'email' | 'days' | 'ports' | 'number' | 'port' | 'time' | 'toggle'
export type Field = [string, string, (Kind | Record<string, string>)?, boolean?]
type Config = {
  title: string
  fields: Field[]
  warning?: string
  newRow?: Values
  action?: string
  empty?: string
}
const protocols = { 0: 'HTTP', 1: 'HTTPS' }
const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export const weekDays = days
export const schedules: Record<string, string> = { poweron_tasks: 'Start up', poweroff_tasks: 'Shut down' }
export const squash: Record<string, string> = {
  guest: 'Map root to guest',
  all_guest: 'Map all users to guest',
  admin: 'Map root to admin',
  all_admin: 'Map all users to admin',
  root: 'No mapping',
}
export const passwordFields: Field[] = [
  ['current', 'Current password', 'password'],
  ['password', 'New password', 'password'],
  ['repeat', 'Confirm new password', 'password'],
]
const network: Field[] = [
  ['dhcp', 'Automatic IPv4 (DHCP)', 'toggle'],
  ['address', 'IPv4 address'],
  ['mask', 'Subnet mask'],
  ['gateway', 'Gateway', 'text', true],
  ['dns', 'DNS server', 'text', true],
  ['tagged', 'Enable VLAN tagging', 'toggle'],
  ['vlan', 'VLAN ID (1–4094)', 'number'],
  ['mtu', 'MTU (1280–9000)', 'number'],
]
const modes = {
  'active-backup': 'Active / standby',
  'balance-alb': 'Adaptive load balancing',
  '802.3ad': 'IEEE 802.3ad (LACP)',
  'balance-xor': 'Balance XOR',
}
const ovsModes = {
  'ovs-active-backup': 'Active / standby',
  'balance-tcp': 'Balance TCP',
  'balance-slb': 'Balance SLB',
}
const aclRights: Record<string, string> = {
  read_data: 'List folder and read data',
  write_data: 'Create files and write data',
  exe_file: 'Traverse folders and execute files',
  append_data: 'Create folders and append data',
  delete: 'Delete',
  delete_sub: 'Delete subfolders and files',
  read_attr: 'Read attributes',
  write_attr: 'Write attributes',
  read_ext_attr: 'Read extended attributes',
  write_ext_attr: 'Write extended attributes',
  read_perm: 'Read permissions',
  change_perm: 'Change permissions',
  take_ownership: 'Take ownership',
}
const aclTargets: Record<string, string> = {
  this_folder: 'This folder',
  child_files: 'Child files',
  child_folders: 'Child folders',
  all_descendants: 'All descendants',
}
export const areas: Record<AdminArea, Config> = {
  acl: {
    title: 'Windows ACL',
    action: 'Add entry',
    fields: [
      ['owner', 'Principal', { user: 'Local user', group: 'Local group' }],
      ['name', 'Account name'],
      ['policy', 'Access', { allow: 'Allow', deny: 'Deny' }],
      ...Object.entries({ ...aclTargets, ...aclRights }).map(([key, label]): Field => [key, label, 'toggle']),
    ],
    warning:
      'This edits the access control list of the shared folder. Review the targets and inherited access before applying.',
  },
  recipients: {
    title: 'Email recipients',
    fields: [['addresses', 'Email addresses', 'text', true]],
    warning: 'Each recipient may receive private information about this NAS.',
  },
  rules: { title: 'Notification rules', fields: [] },
  webhooks: { title: 'Webhook providers', fields: [], empty: 'No webhook providers configured.' },
  groups: { title: 'General', fields: [['description', 'Description', 'text', true]] },
  users: {
    title: 'Profile',
    fields: [
      ['description', 'Description', 'text', true],
      ['email', 'Email', 'email', true],
    ],
  },
  shares: {
    title: 'General',
    fields: [
      ['desc', 'Description', 'text', true],
      ['hidden', 'Hide in network browsing', 'toggle'],
      ['hideUnreadable', 'Hide files and subfolders from users without permission', 'toggle'],
      ['bin', 'Enable recycle bin', 'toggle'],
      ['admin', 'Only administrators can access the recycle bin', 'toggle'],
      ['quota', 'Shared folder quota (MB, 0 for unlimited)', 'number'],
    ],
  },
  permissions: {
    title: 'Permissions',
    fields: [
      [
        'permission',
        'Direct access',
        { 'Read & write': 'Read & write', 'Read only': 'Read only', Deny: 'Deny', 'Not set': 'Not set' },
      ],
    ],
    warning: 'A denial overrides grants from other groups. This changes direct access to the shared folder.',
  },
  quotas: { title: 'User quotas', fields: [['quota', 'Quota (MiB, 0 for unlimited)', 'number']] },
  accountQuota: { title: 'Quotas', fields: [['quota', 'Quota (MiB, 0 for unlimited)', 'number']] },
  nfs: {
    title: 'NFS rules',
    action: 'Add rule',
    fields: [
      ['client', 'Client hostname, IP or subnet'],
      ['privilege', 'Access', { ro: 'Read only', rw: 'Read & write' }],
      ['squash', 'Squash', squash],
      ['sys', 'System authentication', 'toggle'],
      ['kerberos', 'Kerberos', 'toggle'],
      ['integrity', 'Kerberos with integrity', 'toggle'],
      ['privacy', 'Kerberos with privacy', 'toggle'],
      ['async', 'Enable asynchronous writes', 'toggle'],
      ['insecure', 'Allow non-privileged source ports', 'toggle'],
      ['crossmnt', 'Allow access to mounted subfolders', 'toggle'],
    ],
    newRow: {
      client: '',
      privilege: 'ro',
      squash: 'guest',
      sys: true,
      kerberos: false,
      integrity: false,
      privacy: false,
      async: false,
      crossmnt: false,
      insecure: false,
    },
    warning:
      'NFS clients can access this export without signing in to DSUI. Check the source, access and user mapping.',
    empty: 'No clients have NFS access to this share.',
  },
  cert: {
    title: 'Certificates',
    fields: [
      ['desc', 'Description', 'text', true],
      ['primary', 'Use as the default certificate', 'toggle'],
    ],
    warning:
      'Changing the certificate may temporarily interrupt connections and require clients to trust the new certificate.',
  },
  powerSchedule: {
    title: 'Power schedule',
    action: 'Add schedule',
    fields: [
      ['type', 'Action', schedules],
      ['time', 'NAS local time', 'time'],
      ['days', 'Repeat on', 'days'],
      ['enabled', 'Enabled', 'toggle'],
    ],
    newRow: { type: 'poweron_tasks', time: '07:00', days: '1,2,3,4,5', enabled: true },
    warning: 'Schedules use the NAS clock. A scheduled shutdown disconnects users and can interrupt backups.',
    empty: 'No scheduled startup or shutdown events.',
  },
  reverse: {
    title: 'Reverse proxy',
    action: 'Create rule',
    fields: [
      ['name', 'Description'],
      ['sourceProtocol', 'Source protocol', protocols],
      ['source', 'Source hostname'],
      ['sourcePort', 'Source port', 'port'],
      ['hsts', 'Enable HSTS', 'toggle'],
      ['targetProtocol', 'Destination protocol', protocols],
      ['target', 'Destination hostname or IP'],
      ['targetPort', 'Destination port', 'port'],
    ],
    newRow: {
      name: '',
      source: '',
      sourcePort: '443',
      sourceProtocol: '1',
      hsts: false,
      targetProtocol: '0',
      target: 'localhost',
      targetPort: '8080',
    },
    warning:
      'Check both endpoints. New proxy rules can make a private service reachable without an access profile.',
  },
  firewall: {
    title: 'Firewall rules',
    action: 'Add rule',
    fields: [
      ['name', 'Rule name'],
      ['policy', 'Action', { allow: 'Allow', drop: 'Deny' }],
      ['source', 'Source IP, subnet or all'],
      ['protocol', 'Protocol', { all: 'All', tcp: 'TCP', udp: 'UDP' }],
      ['ports', 'Ports or ranges, separated by commas'],
      ['enabled', 'Enabled', 'toggle'],
    ],
    newRow: { name: '', policy: 'allow', source: '', protocol: 'tcp', ports: '', enabled: false },
    warning:
      'Changes to the active profile can interrupt access to the NAS. Check the rule order before applying.',
  },
  ethernet: {
    title: 'Ethernet & VLANs',
    fields: network,
    warning:
      'Changing the address or VLAN disconnects clients using this port. Configure the corresponding VLAN on your switch.',
  },
  bonds: {
    title: 'Link aggregation',
    fields: [['members', 'Member ports', 'ports'], ['mode', 'Bond mode', modes], ...network],
    action: 'Create bond',
    empty: 'No bonded interfaces.',
    warning:
      'Changing a bond disrupts connections on its member ports. LACP and static aggregation require matching switch settings.',
  },
}

export function fieldsFor(area: AdminArea, verb: Operation, draft: Values) {
  return (verb === 'password' ? passwordFields : areas[area].fields)
    .map((f): Field => (f[0] === 'mode' && draft.ovs ? ['mode', 'Bond mode', ovsModes] : f))
    .filter(([key]) => {
      if (area === 'acl' && (key === 'owner' || key === 'name')) return verb === 'create'
      if (key === 'members') return verb === 'create'
      if (['address', 'mask', 'gateway', 'dns'].includes(key)) return !draft.dhcp
      if (key === 'vlan') return !!draft.tagged
      if (key === 'current') return !!draft.self
      if (key === 'quota') return !draft.noQuota
      if (key === 'hsts') return draft.sourceProtocol === '1'
      if (key === 'hideUnreadable') return typeof draft.hideUnreadable === 'boolean'
      if (key === 'admin') return !!draft.bin
      if (key === 'primary') return !draft.wasDefault
      return true
    })
}

export function dayNames(value: string) {
  if (value === '0,1,2,3,4,5,6') return 'Every day'
  if (value === '1,2,3,4,5') return 'Weekdays'
  if (value === '0,6') return 'Weekends'
  return value
    .split(',')
    .filter(Boolean)
    .map((x) => days[Number(x)])
    .join(', ')
}

// Reads like “TCP port 445” or “All ports” instead of DSM's raw “ALL · all”.
function firewallPorts(row: Values) {
  const protocol = row.protocol && row.protocol !== 'all' ? String(row.protocol).toUpperCase() + ' ' : ''
  const ports = String(row.ports ?? '').trim()
  if (!ports || ports === 'all') return protocol ? protocol + 'all ports' : 'All ports'
  return protocol + (/[,-]/.test(ports) ? 'ports ' : 'port ') + ports
}
export function detail(area: AdminArea, row: Values): [string, string] {
  const name = String(row.name || '')
  const join = (...vs: unknown[]) => vs.filter(Boolean).join(' · ')
  const endpoint = (key: string) =>
    (row[key + 'Protocol'] === '1' ? 'https' : 'http') + '://' + row[key] + ':' + row[key + 'Port']
  switch (area) {
    case 'users':
    case 'groups':
      return [name, join(row.description, row.email)]
    case 'recipients':
      return [name, String(row.addresses || 'No recipients')]
    case 'rules':
    case 'webhooks':
      return [name, join(row.group, row.severity, row.source)]
    case 'shares':
      return [
        name,
        join(
          row.volume,
          row.acl ? 'Windows ACL' : '',
          row.hidden ? 'Hidden' : '',
          row.bin ? 'Recycle bin on' : 'Recycle bin off',
          row.quota && row.quota !== '0' ? row.quota + ' MB limit' : '',
        ),
      ]
    case 'accountQuota':
    case 'quotas':
      return [
        name,
        join(row.used && row.used + ' MiB used', row.quota === '0' ? 'Unlimited' : row.quota + ' MiB limit'),
      ]
    case 'acl':
      return [
        join(name, row.owner, row.policy === 'allow' ? 'Allow' : 'Deny'),
        join(
          Number(row.level) > 0 ? 'Inherited' : 'Explicit',
          Object.keys(aclTargets)
            .filter((k) => row[k])
            .map((k) => aclTargets[k])
            .join(', '),
          Object.keys(aclRights)
            .filter((k) => row[k])
            .map((k) => aclRights[k])
            .join(', '),
        ),
      ]
    case 'permissions':
      return [
        name,
        join(
          row.admin ? 'Administrator' : '',
          row.permission,
          row.inherited && row.inherited !== '-' ? 'Inherited ' + row.inherited : '',
        ),
      ]
    case 'nfs':
      return [
        String(row.client),
        join(
          row.privilege === 'rw' ? 'Read & write' : 'Read only',
          squash[String(row.squash)],
          row.sys ? 'System' : '',
          row.kerberos ? 'Kerberos' : '',
          row.privacy ? 'Privacy' : '',
          row.integrity ? 'Integrity' : '',
        ),
      ]
    case 'cert':
      return [
        join(name, row.primary ? 'Default' : ''),
        join(row.desc, row.issuer, row.expires && 'Expires ' + row.expires, row.service),
      ]
    case 'powerSchedule':
      return [
        join(schedules[String(row.type)], row.time),
        join(dayNames(String(row.days)), row.enabled ? 'Enabled' : 'Disabled'),
      ]
    case 'reverse':
      return [
        name,
        join(
          endpoint('source') + ' → ' + endpoint('target'),
          row.hsts ? 'HSTS' : '',
          row.restricted ? 'Access profile' : '',
          Number(row.headers) > 0 ? row.headers + ' headers' : '',
        ),
      ]
    case 'firewall':
      return [
        join(name || row.adapter, row.enabled ? '' : 'Disabled'),
        join(
          row.policy === 'allow' ? 'Allow' : row.policy === 'drop' ? 'Deny' : row.policy,
          !row.source || row.source === 'all' ? 'From any address' : 'From ' + row.source,
          firewallPorts(row),
          !row.adapter || row.adapter === 'global' ? 'All interfaces' : row.adapter,
        ),
      ]
    case 'ethernet':
    case 'bonds':
      return [
        join(name, row.primary ? 'Default route' : '', row.tagged && 'VLAN ' + row.vlan),
        join(
          row.status,
          row.address,
          row.dhcp ? 'DHCP' : '',
          row.mask,
          row.gateway && 'Gateway ' + row.gateway,
          row.mtu && 'MTU ' + row.mtu,
          row.mode,
          row.members,
        ),
      ]
  }
}

export const adminPanels: import('../server/settings.ts').Panel[] = [
  ['powerSchedule', 'Hardware & power', 'Hardware.PowerSchedule'],
  ['ethernet', 'Network', 'Network.Ethernet'],
  ['bonds', 'Network', 'Network.Bond'],
].map(([id, group, suffix]) => ({
  id,
  title: areas[id as AdminArea].title,
  group,
  api: 'SYNO.Core.' + suffix,
  method: 'list',
  sample: {},
  edit: [],
}))

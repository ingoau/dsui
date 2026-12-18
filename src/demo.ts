import { createAdminDemo } from './AdminDemo.ts'
import { createFileDemo } from './fileDemo.ts'
import { createProtectionDemo } from './protectionDemo.ts'
import { panels } from '../server/settings.ts'
import type { Data, Entry, Metric } from '../server/model.ts'
const TB = 1e12
const now = Date.now()
export function sample(time: number, index: number): Metric {
  const noise = (n: number) => Math.abs(Math.sin(n * 87.1234) * 123.456) % 1
  const wave = (n: number) => Math.sin(n / 4) * 6 + Math.cos(n / 2) * 4 + noise(n) * 9
  return {
    time,
    cpu: Math.round(12 + wave(index)),
    ram: Math.round(39 + wave(index / 3) * 0.5),
    down: Math.max(1, 26 + wave(index) * 1.45 + Math.sin(index / 8) * 8),
    up: Math.max(0.5, 9 + wave(index + 120) * 0.61 + Math.sin(index / 7) * 5),
    disk: Math.round(24 + wave(index + 5) * 2),
  }
}
const shares = [
  { name: 'Media', used: 8.2, description: 'Movies, music and photos' },
  { name: 'Backups', used: 4.1, description: 'Device and system backups' },
  { name: 'Documents', used: 2.6, description: 'Shared documents' },
  { name: 'Projects', used: 0, description: 'Team workspace' },
  { name: 'homes', used: 0, description: 'Personal folders' },
].map((s) => ({ ...s, used: s.used * TB, volume: '/volume1', bin: true }))
export const demo: Data = {
  system: {
    name: 'DiskStation',
    model: 'DS1813+',
    version: '7.1.1-42962',
    uptime: '24 days, 6 hours',
    temp: 39,
    cpu: 'Intel Atom D2700',
    ram: 4e9,
  },
  storage: {
    volumes: [{ name: 'Volume 1', used: 14.9 * TB, total: 24 * TB, fs: 'Btrfs', status: 'Normal' }],
    pools: [{ name: 'Storage pool 1', raid: 'SHR-2 · 2-drive fault tolerance', status: 'Normal' }],
    drives: [1, 2, 3, 4, 5, 6, 7, 8].map((i) => ({
      name: 'Drive ' + i,
      model: 'WD Red Plus · WD40EFPX',
      temp: [34, 36, 35, 33, 34, 32, 36, 35][i - 1],
      size: 4 * TB,
      status: 'Normal',
      smart: 'Healthy',
    })),
  },
  metrics: [
    ...Array.from({ length: 1440 }, (_, i) => sample(now - (1440 - i) * 60000, i)),
    { time: now, cpu: 18, ram: 42, down: 42.8, up: 12.4, disk: 28 },
  ],
  shares,
  logs: [
    ['Backup completed successfully', 'Hyper Backup', 3],
    ['Signed in from 192.168.1.24', 'alex', 14],
    ['Shared folder “Projects” created', 'alex', 46],
    ['Scheduled S.M.A.R.T. test passed', 'Storage Manager', 150],
    ['Package update available', 'Package Center', 260],
    ['File indexing completed', 'System', 360],
    ['Signed in from 192.168.1.32', 'jamie', 441],
    ['Connection attempt blocked', 'Security', 612],
    ['Snapshot created for Documents', 'System', 893],
  ].map(([message, user, age]) => ({
    message: String(message),
    user: String(user),
    time: now - Number(age) * 60000,
    level: age === 612 ? 'warning' : 'info',
  })),
  users: ['alex', 'jamie', 'sam', 'backup', 'guest'].map((name, i) => ({
    name,
    email: i < 3 ? name + '@example.com' : '',
    description: ['Alex Morgan', 'Jamie Lee', 'Sam Park', 'Backup service', 'Guest account'][i],
    disabled: i === 4,
  })),
  groups: ['administrators', 'users', 'http', 'editors'].map((name, i) => ({
    name,
    description: ['System administrators', 'All users', 'Web services', 'Media editors'][i],
  })),
  packages: [
    'Hyper Backup',
    'Synology Photos',
    'File Station',
    'Container Manager',
    'Synology Drive Server',
    'Snapshot Replication',
    'Download Station',
  ].map((name, i) => ({
    id: name.replaceAll(' ', ''),
    name,
    version: ['4.1.2', '1.7.0', '1.4.2', '24.0.2', '3.5.1', '7.4.3', '4.0.1'][i],
    status: i === 3 ? 'Stopped' : 'Running',
  })),
  connections: [
    { user: 'alex', ip: '192.168.1.24', protocol: 'DSM', time: '09:12' },
    { user: 'jamie', ip: '192.168.1.32', protocol: 'SMB', time: '08:44' },
  ],
  interfaces: [
    { name: 'LAN 1', ip: '192.168.1.100', mac: '00:11:32:AB:CD:10', status: 'Connected', speed: '1 Gbps' },
    { name: 'LAN 2', ip: '', mac: '00:11:32:AB:CD:11', status: 'Disconnected', speed: '' },
  ],
}
export const demoFiles: Entry[] = shares.flatMap(({ name }, i) => [
  { path: '/' + name, name, folder: true, size: 0, modified: now },
  ...[
    ['Movies', 'Music', 'Photos'],
    ['Laptops', 'Archive'],
    ['Reports', 'Invoices'],
    ['Design', 'Engineering'],
    ['alex', 'jamie'],
  ][i].flatMap((dir, j) => [
    {
      path: '/' + name + '/' + dir,
      name: dir,
      folder: true,
      size: 0,
      modified: now - (i + j + 1) * 86400000,
    },
    {
      path: '/' + name + '/' + dir + '/Notes.txt',
      name: 'Notes.txt',
      folder: false,
      size: 42,
      modified: now - 86400000,
    },
  ]),
  {
    path: '/' + name + '/Readme.txt',
    name: 'Readme.txt',
    folder: false,
    size: 42,
    modified: now - 7200000,
  },
])

// Each demo session gets a fresh in-memory DSM. Reads never cross the network.
export function createDemo() {
  const data = structuredClone(demo)
  let files = [...demoFiles]
  const contents = new Map<string, Blob>()
  const fileDemo = createFileDemo(
    () => files,
    (entries) => {
      files = entries
    },
    contents,
  )
  const adminDemo = createAdminDemo(data)
  const protection = createProtectionDemo(data)
  const memberships = new Map<string, Set<string>>()
  const settings = new Map(panels.map((p) => [p.id, p.sample]))
  async function request(op: string, b: any = {}) {
    if (fileDemo.has(op)) return fileDemo.request(op, b)
    if (op === 'admin') return adminDemo(b)
    if (op === 'protection') return protection(b)
    if (op === 'catalog')
      return [
        {
          id: 'CloudSync',
          name: 'Cloud Sync',
          version: '2.7.0',
          previous: '',
          description: 'Synchronize folders with cloud storage.',
          size: 124000000,
          dependencies: [],
          quick: true,
        },
        {
          id: 'HyperBackup',
          name: 'Hyper Backup',
          version: '4.2.0',
          previous: '4.1.2',
          description: 'Backup and recovery for your shared folders.',
          size: 93000000,
          dependencies: [],
          quick: true,
        },
      ].filter((o) => o.version !== data.packages.find((p) => p.id === o.id)?.version)
    if (op === 'installPackage') {
      const pkg = data.packages.find((p) => p.id === b.id)
      data.packages = [
        ...data.packages.filter((p) => p.id !== b.id),
        { ...(pkg || { id: b.id, name: 'Cloud Sync', status: 'Stopped' }), version: b.version },
      ]
      return { accepted: true }
    }
    if (op === 'panel') return settings.get(b.id)
    if (op === 'save') {
      const next = { ...settings.get(b.id), ...b.changes }
      settings.set(b.id, next)
      if (b.id === 'lan') data.system = { ...data.system, name: next.server_name as string }
      return next
    }
    if (op === 'files') return files.filter((f) => f.path.slice(0, f.path.lastIndexOf('/')) === b.path)
    if (op === 'download') return contents.get(b.path) ?? new Blob(['Welcome to DSUI — NAS demo file.\n'])
    if (op === 'members' || op === 'membership') {
      const group = b.group || b.name
      const members =
        memberships.get(group) ??
        new Set(data.users.filter((_, i) => group === 'users' || i === 0).map((u) => u.name))
      if (op === 'membership') {
        if (b.member) members.add(b.user)
        else members.delete(b.user)
        memberships.set(group, members)
      }
      return { users: [...members].map((name) => ({ name })) }
    }
    if (op === 'permission')
      return {
        items: (b.groups ? data.groups : data.users).map((u, i) => ({
          name: u.name,
          is_admin: i === 0,
          is_writable: i === 0,
          is_readonly: i > 0 && i < 3,
          is_deny: i >= 3,
        })),
      }
    if (op === 'snapshots') return { snapshots: [] }
    if (op === 'fileTask') {
      const tree = files.filter((f) => f.path === b.path || f.path.startsWith(b.path + '/'))
      const dest = b.target + b.path.slice(b.path.lastIndexOf('/'))
      if (b.action !== 'delete') {
        if (files.some((f) => f.path === dest)) throw Error('That name already exists in this folder.')
        for (const entry of tree) {
          const path = dest + entry.path.slice(b.path.length)
          files.push({ ...entry, path })
          if (contents.has(entry.path)) contents.set(path, contents.get(entry.path)!)
        }
      }
      if (b.action !== 'copy') {
        files = files.filter((f) => !tree.includes(f))
        tree.forEach((f) => contents.delete(f.path))
      }
      return { finished: true }
    }
    if (op === 'upload') {
      const form = b as FormData,
        file = form.get('file') as File
      b = { name: file.name, path: form.get('path'), file }
    }
    if (['rename', 'mkdir', 'upload', 'createShare'].includes(op)) {
      const parent = op === 'rename' ? b.path.substring(0, b.path.lastIndexOf('/')) : b.path || ''
      const path = parent + '/' + b.name
      if (!b.name.trim() || b.name.includes('/') || files.some((f) => f.path === path))
        throw Error('Choose a unique name without slashes.')
      if (op === 'rename') {
        files = files.map((f) => {
          if (f.path !== b.path && !f.path.startsWith(b.path + '/')) return f
          const replacement = path + f.path.slice(b.path.length)
          if (contents.has(f.path)) {
            contents.set(replacement, contents.get(f.path)!)
            contents.delete(f.path)
          }
          return { ...f, path: replacement, name: b.path === f.path ? b.name : f.name }
        })
      } else {
        if (b.file) contents.set(path, b.file)
        files.push({
          path,
          name: b.name,
          folder: !b.file,
          size: b.file?.size || 0,
          modified: Date.now(),
        })
      }
    }
    if (
      ['createUser', 'createGroup'].includes(op) &&
      data[op === 'createUser' ? 'users' : 'groups']!.some((u) => u.name === b.name)
    )
      throw Error('Name already exists.')
    if (op === 'createShare') data.shares = [...data.shares, { ...b, used: 0 }]
    if (op === 'createUser')
      data.users = [...data.users, { name: b.name, email: b.email, description: b.description }]
    if (op === 'createGroup') data.groups = [...data.groups, { name: b.name, description: b.description }]
    if (op === 'account')
      data.users = data.users.map((u) => (u.name === b.name ? { ...u, disabled: b.disabled } : u))
    if (op === 'package')
      data.packages = data.packages.map((p) =>
        p.id === b.id ? { ...p, status: b.action === 'start' ? 'Running' : 'Stopped' } : p,
      )
  }

  return { data, request }
}

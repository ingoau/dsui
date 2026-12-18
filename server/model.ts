export type Metric = { time: number; cpu: number; ram: number; down: number; up: number; disk: number }
export type Volume = { path?: string; name: string; used: number; total: number; fs: string; status: string }
export type Drive = { name: string; model: string; size: number; temp: number; status: string; smart: string }
export type Storage = {
  volumes: Volume[]
  drives: Drive[]
  pools: { name: string; raid: string; status: string }[]
}
export type Share = {
  name: string
  description: string
  volume: string
  bin: boolean
  hidden?: boolean
  hideUnreadable?: boolean
  binAdminOnly?: boolean
  used?: number
}
export type Entry = { path: string; name: string; folder: boolean; size: number; modified: number }
export type Log = { time: number; user: string; message: string; level: string }
export type Account = { name: string; email?: string; description: string; disabled?: boolean }
// DSM can return a different spelling from the one used at sign-in. Keep the
// original for display and requests, but compare principals consistently.
export const canonicalAccount = (name: string) => name.normalize('NFKC').trim().toLowerCase()
export const sameAccount = (a: string, b: string) => canonicalAccount(a) === canonicalAccount(b)

export type Data = {
  system: {
    name: string
    model: string
    version: string
    uptime: string
    temp: number
    temperatureWarning?: boolean
    cpu: string
    ram: number
  }
  storage: Storage
  metrics: Metric[]
  shares: Share[]
  logs: Log[]
  users: Account[]
  groups: Account[]
  packages: {
    startable?: boolean
    launch?: string
    update?: boolean
    portal?: string
    id: string
    name: string
    version: string
    status: string
  }[]
  connections: { user: string; ip: string; protocol: string; time: string }[]
  interfaces: { name: string; ip: string; mac: string; speed: string; status: string }[]
}
export type AppEntry = { id: string; title: string; launch: string; url?: string; standalone: boolean }
// DSM's package ordering can change between polls without changing any application.
export function packageFingerprint(packages: Data['packages']) {
  return packages
    .map((p) => JSON.stringify([p.id, p.version, p.status]))
    .sort()
    .join('\n')
}
export type Session = {
  apps?: AppEntry[]
  mode: 'demo' | 'live' | 'login'
  user: string
  url: string
  insecure?: boolean
  apis?: string[]
  admin?: boolean
}
export type Resource = keyof Data
export const resources: Resource[] = [
  'system',
  'metrics',
  'storage',
  'shares',
  'logs',
  'interfaces',
  'connections',
  'users',
  'groups',
  'packages',
]

import { Agent } from 'undici'
import { readFileSync } from 'node:fs'
export const transport = process.env.DSM_CERT_FILE
  ? {
      dispatcher: new Agent({
        connect: {
          ca: readFileSync(process.env.DSM_CERT_FILE),
          allowPartialTrustChain: true,
          servername: process.env.DSM_TLS_NAME,
        },
      }),
    }
  : {}
import type { AppEntry, Data, Resource } from './model.ts'

export class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}
export class LoginError extends HttpError {
  code: number
  constructor(code: number) {
    super(
      400,
      code === 403
        ? 'Enter your two-factor code.'
        : code === 404
          ? 'Invalid two-factor code.'
          : code === 400
            ? 'Incorrect username or password.'
            : 'Login rejected by DSM (' + code + ').',
    )
    this.code = code
  }
}
type Method = { path: string; minVersion: number; maxVersion: number; requestFormat?: string }
type Params = Record<string, unknown>
const auth = 'SYNO.API.Auth'
export class DSM {
  base: string
  user = ''
  sid = ''
  token = ''
  apps: AppEntry[] = []
  admin = false
  session = 'DSUI-' + crypto.randomUUID().slice(0, 12)
  info: Record<string, Method> = {}
  constructor(base: string) {
    this.base = base
  }

  async login(account: string, passwd: string, otp_code?: string, options: Record<string, string> = {}) {
    this.info = await this.call('SYNO.API.Info', 'query', { query: 'all' })
    const result = await this.call(
      auth,
      'login',
      {
        ...options,
        account,
        passwd,
        session: this.session,
        format: 'sid',
        enable_syno_token: 'yes',
        ...(otp_code ? { otp_code } : {}),
      },
      6,
    )
    if (!result?.sid) throw new HttpError(502, 'DSM did not issue a session.')
    this.user = account
    this.sid = result.sid
    this.token = result.synotoken || ''
    return result
  }
  async logout() {
    if (this.sid) await this.call(auth, 'logout', { session: this.session }, 6)
  }
  async call(
    api: string,
    method: string,
    params: Params = {},
    version?: number,
    file?: File,
    download = false,
  ) {
    const discovery = api === 'SYNO.API.Info'
    const meta = discovery
      ? { path: 'query.cgi', minVersion: 1, maxVersion: 1, requestFormat: '' }
      : this.info[api]
    if (
      !meta ||
      !Object.hasOwn(meta, 'path') ||
      !/^[\w./-]+\.cgi$/.test(meta.path) ||
      meta.path.includes('..')
    )
      throw new HttpError(400, 'This version of DSM does not advertise ' + api + '.')
    const url = new URL('/webapi/' + meta.path, this.base)
    const v = Math.min(meta.maxVersion, Math.max(meta.minVersion, version ?? meta.maxVersion))
    const body = file ? new FormData() : new URLSearchParams()
    const reserved = { api, method, version: String(v) }
    for (const [k, value] of Object.entries(reserved)) body.set(k, value)
    if (this.sid) body.set('_sid', this.sid)
    if (this.token) url.searchParams.set('SynoToken', this.token)
    const json = meta.requestFormat === 'JSON' && api !== auth
    for (const [k, x] of Object.entries(params))
      body.set(k, json || typeof x === 'object' ? JSON.stringify(x) : String(x))
    if (body instanceof FormData && file) body.set('file', file, file.name)
    const response = await fetch(url, {
      method: 'POST',
      headers: this.token ? { 'X-SYNO-TOKEN': this.token } : undefined,
      body,
      signal: AbortSignal.timeout(download ? 86400000 : file ? 300000 : 20000),
      redirect: 'error',
      ...transport,
    })
    if (!response.ok) throw new HttpError(502, 'DSM responded with HTTP ' + response.status + '.')
    if (
      download &&
      (!response.headers.get('content-type')?.includes('json') || response.headers.has('content-disposition'))
    )
      return response
    const result = (await response.json()) as any
    if (result.success === false || result.error) {
      const code = result.error?.code
      if (code === 3790 && api === 'SYNO.Core.Hardware.Led.Brightness')
        throw new HttpError(400, 'LED brightness controls are unavailable on this NAS (DSM 3790).')
      if (api === auth && method === 'login') throw new LoginError(code)
      if ([106, 107, 119].includes(code)) throw new HttpError(401, 'DSM session ended. Sign in again.')
      throw new HttpError(
        400,
        code === 105
          ? 'This account does not have permission.'
          : 'DSM rejected ' + api + ' · ' + method + ' (code ' + code + ').',
      )
    }
    return result.data ?? result
  }
}

const local = { type: 'local', offset: 0, limit: -1, sort_by: 'name', sort_direction: 'ASC' }
export const reads: Record<Resource, [string, string, Params?, number?]> = {
  system: ['SYNO.Core.System', 'info'],
  metrics: ['SYNO.Core.System.Utilization', 'get'],
  storage: ['SYNO.Storage.CGI.Storage', 'load_info'],
  shares: ['SYNO.Core.Share', 'list', { additional: ['hidden', 'encryption', 'recyclebin', 'share_quota'] }],
  logs: ['SYNO.Core.SyslogClient.Log', 'list', { logtype: 'system', offset: 0, limit: 200 }, 1],
  users: ['SYNO.Core.User', 'list', { ...local, additional: ['description', 'email', 'expired'] }, 1],
  groups: ['SYNO.Core.Group', 'list', { ...local, additional: ['description'] }, 1],
  interfaces: ['SYNO.Core.Network.Interface', 'list'],
  packages: [
    'SYNO.Core.Package',
    'list',
    {
      additional: [
        'status',
        'installed_info',
        'startable',
        'install_type',
        'dsm_apps',
        'available_operation',
      ],
      ignore_hidden: false,
    },
    2,
  ],
  connections: ['SYNO.Core.CurrentConnection', 'list', {}, 1],
}
function total(value: any) {
  const a = Array.isArray(value) ? value : [value ?? {}]
  return a.find((i) => i.device === 'total' || i.name === 'total') ?? a[0] ?? {}
}
function items(raw: any, ...keys: string[]): any[] {
  for (const k of keys) if (Array.isArray(raw[k])) return raw[k]
  if (Array.isArray(raw)) return raw
  throw new HttpError(502, 'Unexpected data format from DSM.')
}
export function normalize(key: Resource, d: any): Data[Resource] {
  switch (key) {
    case 'system':
      return {
        name: d.hostname || d.server_name || 'DiskStation',
        model: d.model || 'Synology NAS',
        version: d.firmware_ver?.replace(/^DSM +/i, ''),
        uptime: uptime(d.up_time),
        temp: Number(d.sys_temp),
        temperatureWarning:
          [true, 1, 'yes', 'true'].includes(d.temperature_warning) ||
          [true, 1, 'yes', 'true'].includes(d.sys_tempwarn),
        cpu: [d.cpu_vendor, d.cpu_series].filter(Boolean).join(' '),
        ram: (Number(d.ram_size) / 1024) * 1e9,
      }
    case 'metrics': {
      const net = total(d.network),
        disk = total(d.disk?.total ?? d.disk?.disk ?? d.disk)
      return [
        {
          time: Date.now(),
          cpu: ['user_load', 'system_load', 'other_load'].reduce((n, k) => n + Number(d.cpu?.[k] || 0), 0),
          ram: Number(d.memory?.real_usage),
          down: Number(net.rx) / 1e6,
          up: Number(net.tx) / 1e6,
          disk: Number(disk.utilization ?? disk.util),
        },
      ]
    }
    case 'storage':
      return {
        volumes: items(d, 'volumes').map((v, i) => ({
          name: v.display_name || 'Volume ' + (i + 1),
          path: /^volume_?[0-9]+$/.test(v.id) ? '/' + v.id.replace('_', '') : undefined,
          fs: v.fs_type,
          status: v.status,
          total: Number(v.size?.total),
          used: Number(v.size?.used),
        })),
        drives: items(d, 'disks').map((v, i) => ({
          name: v.name || v.id || 'Disk ' + (i + 1),
          model: v.model,
          status: v.status,
          smart: v.smart_status,
          temp: Number(v.temp),
          size: Number(v.size_total),
        })),
        pools: (d.storagePools ?? []).map((p: any, i: number) => ({
          name: p.display_name || 'Storage pool ' + (i + 1),
          status: p.status,
          raid: String(p.raidType || p.raid_type || p.device_type || '').replaceAll('_', ' '),
        })),
      }
    case 'shares':
      return items(d, 'shares').map((s) => ({
        name: s.name,
        description: s.desc ?? s.description,
        volume: s.vol_path,
        bin: s.enable_recycle_bin,
        used: s.share_quota_used >= 0 ? s.share_quota_used * 1048576 : undefined,
      }))
    case 'logs':
      return items(d, 'items', 'logs').map((l) => ({
        time: new Date(l.time).valueOf(),
        message: l.descr || l.msg || l.message,
        level: l.level || 'info',
        user: l.who || l.user || 'System',
      }))
    case 'users':
    case 'groups':
      return items(d, key).map((u) => ({
        name: u.name,
        email: u.email,
        description: u.description || u.desc,
        disabled: u.expired === 'now',
      }))
    case 'interfaces':
      return items(d, 'ifaces', 'interfaces', 'items').map((n) => ({
        name: n.display_name || n.ifname || n.id,
        ip: n.ip || n.ipv4?.ip,
        mac: n.mac,
        speed: n.speed ? String(n.speed) + ' Mbps' : '',
        status: n.status || n.link_status || (n.ip ? 'Connected' : 'Unknown'),
      }))
    case 'connections':
      return items(d, 'connections', 'items', 'connection')
        .filter((c) => c.is_current_connected !== false)
        .map((c) => ({
          user: c.who || c.user || c.username || c.name,
          ip: c.from || c.ip || c.address,
          protocol: c.protocol || c.type,
          time: c.time || c.login_time,
        }))
    case 'packages':
      return items(d, 'packages')
        .map((p) => ({
          id: p.id,
          startable: p.additional?.startable,
          launch: launchName(p.additional?.dsm_apps),
          update: !!p.additional?.available_operation?.upgrade,
          name: p.dname || p.name || p.id,
          version: p.version,
          status: p.additional?.status?.status || p.additional?.status || p.status || 'Installed',
        }))
        .map((p) => ({ ...p, status: typeof p.status === 'string' ? p.status : 'Installed' }))
  }
}
// DSM also lists nested dialogs, controllers and tray widgets here. Only expose a top-level entry.
export function launchName(classes: unknown) {
  if (typeof classes !== 'string') return
  return classes
    .split(/\s+/)
    .find(
      (name) =>
        /^SYNO(?:\.[\w$]+){1,8}\.(Instance|Application)$/.test(name) &&
        !/\.(Tray|TrayApp|Component|Controller|AppPrivilege|ContainerDetail|Widget|Dialog)\./.test(name),
    )
}
export async function listFiles(client: DSM, path: string) {
  const data = await client.call(
    'SYNO.FileStation.List',
    path ? 'list' : 'list_share',
    {
      ...(path ? { folder_path: path } : {}),
      additional: ['size', 'time'],
      limit: 0,
      offset: 0,
      sort_by: 'name',
      sort_direction: 'asc',
    },
    2,
  )
  return items(data, 'files', 'shares').map((f) => ({
    name: f.name,
    path: f.path,
    folder: !!f.isdir,
    size: Number(f.additional?.size),
    modified: Number(f.additional?.time?.mtime) * 1000,
  }))
}
function uptime(value: string) {
  const match = /^(\d+):(\d+):(\d+)$/.exec(value)
  if (!match) return value
  const hrs = +match[1],
    days = Math.floor(hrs / 24)
  return days ? days + 'd ' + (hrs % 24) + 'h ' + match[2] + 'm' : hrs + 'h ' + match[2] + 'm'
}

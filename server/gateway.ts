import { BlockList, isIP } from 'node:net'
import { readFileSync } from 'node:fs'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { DSM, HttpError, LoginError, transport } from './dsm.ts'
import { canonicalAccount as canonical } from './model.ts'
import { signIn } from './session.ts'

function ranges(values: unknown) {
  if (!Array.isArray(values)) throw Error('Expected a list of addresses or CIDRs')
  const list = new BlockList()
  for (const value of values) {
    const [ip, bits, ...rest] = String(value).split('/')
    const version = isIP(ip)
    if (!version || rest.length || (bits !== undefined && !/^\d+$/.test(bits)))
      throw Error('Invalid address in DSUI policy')
    const family = version === 4 ? 'ipv4' : 'ipv6'
    if (bits === undefined) list.addAddress(ip, family)
    else list.addSubnet(ip, Number(bits), family)
  }
  return (ip: string) => !!isIP(ip) && list.check(ip, isIP(ip) === 4 ? 'ipv4' : 'ipv6')
}
const ensure = (ok: unknown) => {
  if (!ok)
    throw Error('Invalid DSUI account policy. Check field names, types and explicit API address lists.')
}
export function policy(config: any = {}) {
  ensure(
    config &&
      typeof config === 'object' &&
      !Array.isArray(config) &&
      Object.keys(config).every((k) => ['trustedProxies', 'users', 'defaultInteractive'].includes(k)),
  )
  const trusted = ranges(config.trustedProxies ?? [])
  const users = config.users ?? {}
  ensure(
    typeof users === 'object' &&
      !Array.isArray(users) &&
      (config.defaultInteractive === undefined || typeof config.defaultInteractive === 'boolean'),
  )
  const permissions = new Map<
    string,
    { api: boolean; interactive: boolean; allows: (input: string) => boolean }
  >()
  for (const [name, rule] of Object.entries<any>(users)) {
    ensure(
      name &&
        name === canonical(name) &&
        rule &&
        typeof rule === 'object' &&
        Object.keys(rule).every((k) => ['api', 'interactive', 'from', 'blocked'].includes(k)),
    )
    for (const flag of ['api', 'interactive', 'blocked'])
      ensure(rule[flag] === undefined || typeof rule[flag] === 'boolean')
    if (rule.api) ensure(rule.from?.length)
    permissions.set(name, {
      api: !!rule.api && !rule.blocked,
      interactive: !rule.blocked && (rule.interactive ?? true),
      allows: rule.from === undefined ? () => true : ranges(rule.from),
    })
  }
  return {
    address(req: IncomingMessage) {
      const peer = req.socket.remoteAddress || ''
      const addr = trusted(peer) ? req.headers['x-real-ip'] : peer
      if (typeof addr !== 'string' || !isIP(addr)) throw new HttpError(403, 'Missing or invalid client IP.')
      return addr.replace(/^::ffff:(?=\d+\.)/i, '')
    },
    allowed(account: string, ip: string, channel: 'api' | 'interactive') {
      if (!isIP(ip) || typeof account !== 'string' || !canonical(account) || /[\0-\x1f]/.test(account))
        return false
      const rule = permissions.get(canonical(account))
      return rule
        ? rule[channel] && rule.allows(ip)
        : channel === 'interactive' && config.defaultInteractive !== false
    },
    gateway(ip: string) {
      return [...permissions.values()].some((r) => r.api && r.allows(ip))
    },
  }
}
export const access = policy(
  process.env.DSUI_POLICY_FILE ? JSON.parse(readFileSync(process.env.DSUI_POLICY_FILE, 'utf8')) : {},
)
const ttl = 30 * 60_000
type Client = { dsm: DSM; address: string; last: number }
const connections = new Map<string, Client>()
function drop(sid: string) {
  const old = connections.get(sid)
  connections.delete(sid)
  if (old) void old.dsm.logout().catch(() => {})
}
setInterval(() => {
  for (const [key, value] of connections) if (Date.now() - value.last >= ttl) drop(key)
}, 60_000).unref()

async function parameters(req: IncomingMessage) {
  const url = new URL(req.url!, 'http://localhost')
  const params = url.searchParams
  const form = (req.headers['content-type'] || '').split(';')[0]
  if (req.method === 'POST') {
    if (form !== 'application/x-www-form-urlencoded') throw new HttpError(415, 'Expected form data.')
    const buffers: Buffer[] = []
    let size = 0
    for await (const buf of req) {
      size += buf.length
      if (size > 1024 * 1024) throw new HttpError(413, 'Form too large.')
      buffers.push(buf)
    }
    for (const [key, value] of new URLSearchParams(Buffer.concat(buffers).toString())) {
      if (['api', 'method', 'version', 'action'].includes(key) && params.get(key) === value) continue
      params.append(key, value)
    }
  }
  const keys = [...params.keys()].map((k) => k.toLowerCase())
  if (new Set(keys).size !== keys.length || keys.some((k) => !/^[a-z0-9_.-]+$/.test(k)))
    throw new HttpError(400, 'Invalid fields.')
  return { path: url.pathname, params }
}
// Service clients get an opaque, IP-bound handle. Never forward browser cookies or a client-supplied DSM SID.
export async function gateway(base: string, req: IncomingMessage, res: ServerResponse, policyRules = access) {
  res.setHeader('Content-Type', 'application/json')
  const json = (data: unknown) => res.end(JSON.stringify(data))
  const fail = (code: number) => json({ success: false, error: { code } })
  try {
    const ip = policyRules.address(req)
    if (
      !base ||
      !policyRules.gateway(ip) ||
      req.headers.origin ||
      req.headers['sec-fetch-site'] ||
      !['POST', 'GET'].includes(req.method || '')
    )
      return fail(105)
    const { path, params } = await parameters(req)
    const api = params.get('api') || '',
      method = params.get('method') || ''
    if (api === 'SYNO.API.Info' && method === 'query') {
      const info = await new DSM(base).call(api, 'query', { query: params.get('query') || 'all' })
      return json({ success: true, data: info })
    }
    if (api === 'SYNO.API.Auth' && method === 'login') {
      const name = params.get('account') || ''
      if (
        req.method !== 'POST' ||
        !policyRules.allowed(name, ip, 'api') ||
        !params.get('passwd') ||
        connections.size >= 256
      )
        return fail(400)
      const dsm = new DSM(base)
      const result = await signIn(ip, name, () =>
        dsm.login(
          name,
          params.get('passwd')!,
          params.get('otp_code') || undefined,
          Object.fromEntries(
            ['device_id', 'device_name', 'enable_device_token']
              .filter((k) => params.has(k))
              .map((k) => [k, params.get(k)!]),
          ),
        ),
      )
      const sid = crypto.randomUUID()
      connections.set(sid, { dsm, address: ip, last: Date.now() })
      return json({
        success: true,
        data: {
          sid,
          ...(result.did ? { did: result.did } : {}),
          ...(result.device_id ? { device_id: result.device_id } : {}),
        },
      })
    }
    const key = params.get('_sid') || ''
    const live = connections.get(key)
    if (!live || live.address !== ip || !policyRules.allowed(live.dsm.user, ip, 'api')) return fail(119)
    if (Date.now() - live.last >= ttl) {
      drop(key)
      return fail(119)
    }
    if (api === 'SYNO.API.Auth' && method === 'logout') {
      drop(key)
      return json({ success: true, data: {} })
    }
    const meta = live.dsm.info[api]
    if (
      !meta ||
      !Object.hasOwn(live.dsm.info, api) ||
      !/^SYNO\.(?!API\.)[\w.]+$/.test(api) ||
      !/^\w+$/.test(method) ||
      !/^([\w-]+\/)*[\w-]+\.cgi$/.test(meta.path) ||
      path !== '/webapi/' + meta.path
    )
      return fail(102)
    live.last = Date.now()
    params.set('_sid', live.dsm.sid)
    params.delete('SynoToken')
    const url = new URL(path, base)
    if (live.dsm.token) url.searchParams.set('SynoToken', live.dsm.token)
    const result = await fetch(url, {
      method: 'POST',
      body: params,
      redirect: 'error',
      ...transport,
      signal: AbortSignal.timeout(120000),
    })
    if (!result.ok || !result.body) return fail(100)
    const type = result.headers.get('content-type')?.split(';')[0] || ''
    res.setHeader(
      'Content-Type',
      /^application\/json|^text\/plain|^image\/(png|jpeg|webp)$/.test(type)
        ? type
        : 'application/octet-stream',
    )
    await pipeline(Readable.fromWeb(result.body as any), res)
  } catch (e) {
    if (res.headersSent) return res.destroy()
    if (e instanceof LoginError) return fail(e.code)
    if (e instanceof HttpError && e.status === 429) {
      res.statusCode = 429
      res.setHeader('Retry-After', '300')
      return fail(407)
    }
    return fail(e instanceof HttpError && e.status === 400 ? 400 : 100)
  }
}

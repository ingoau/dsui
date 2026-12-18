import { setTimeout as delay } from 'node:timers/promises'
import { isIP } from 'node:net'
import { DSM, HttpError } from './dsm.ts'
import {
  bool,
  check,
  confirm,
  field,
  integer,
  list,
  one,
  text,
  type Screen,
  type RecordData,
} from './access.ts'

const profiles = 'SYNO.Core.Security.Firewall.Profile'
const apply = profiles + '.Apply'

async function activate(c: DSM, name: string) {
  const { task_id } = await c.call(apply, 'start', { name, profile_applying: false }, 1)
  if (!task_id) return
  for (let i = 0; i < 30; i++) {
    const result = await c.call(apply, 'status', { task_id }, 1)
    if (result.finish === true) {
      await c.call(apply, 'stop', { task_id }, 1)
      confirm(!result.error && result.success !== false)
      return
    }
    await delay(400)
  }
  throw new HttpError(
    504,
    'DSM has not finished applying this profile. Check the firewall in DSM before retrying.',
  )
}

function ports(value: unknown) {
  const spec = field(value, 'ports', 192)
  if (spec !== 'all') {
    for (const range of spec.split(',')) {
      const [start, end = start, ...rest] = range.split('-')
      check(
        !rest.length && integer(start, 1, 65535) <= integer(end, 1, 65535),
        'Use ports or ascending port ranges.',
      )
    }
  }
  return spec
}

function ipGroup(source: string) {
  if (source === 'all') return 'all'
  const [ip, bits, ...other] = source.split('/')
  const family = isIP(ip)
  check(family && !other.length, 'Use one IP, a CIDR network or all.')
  if (bits === undefined) return 'ip'
  integer(bits, 0, family === 4 ? 32 : 128)
  return 'netmask'
}

const protocols = ['all', 'tcp', 'udp']
const policies = ['allow', 'drop']
function describe(rule: RecordData, adapter: string) {
  const simple =
    ['all', 'custom'].includes(rule.port_group) &&
    ['all', 'ip', 'netmask'].includes(rule.source_ip_group) &&
    rule.port_direction === 'destination' &&
    protocols.includes(rule.protocol) &&
    policies.includes(rule.policy) &&
    typeof rule.enable === 'boolean'
  return {
    name: text(rule.name),
    adapter,
    source: rule.source_ip_group === 'all' ? 'all' : text(rule.source_ip),
    ports: rule.port_group === 'all' ? 'all' : text(rule.ports),
    protocol: text(rule.protocol),
    policy: text(rule.policy),
    enabled: rule.enable === true,
    readOnly: !simple,
  }
}

async function readProfile(c: DSM, fw: RecordData) {
  const name = field(fw.profile_name, 'firewall profile name in DSM')
  const config = await c.call(profiles, 'get', { name }, 1)
  const profile = config.profile ?? config
  check(
    profile.name === name && profile.global && Array.isArray(profile.global.rules),
    'This DSM uses a different firewall layout. Manage rules in DSM.',
  )
  const adapters = Object.entries<RecordData>(profile).filter(
    ([, block]) => block && Array.isArray(block.rules),
  )
  const entries = adapters.flatMap(([adapter, block]) =>
    list(block.rules).map((rule, position) => ({ adapter, rule, position })),
  )
  return { name, profile, enabled: bool(fw.enable_firewall), adapters, entries }
}

const mayBlock = (rule: RecordData) => rule.enable !== false && rule.policy !== 'allow'
const connectionWarning =
  'This change could block your connection. Apply it with the firewall connection test in DSM.'

export async function checkFirewallEnable(c: DSM, fw: RecordData) {
  // Enabling a profile activates every adapter's rules and unmatched-traffic policy.
  const { adapters, entries } = await readProfile(c, fw)
  check(
    adapters.every(([, block]) => block.policy === 'allow') && !entries.some(({ rule }) => mayBlock(rule)),
    connectionWarning,
  )
}

export async function firewall(c: DSM): Promise<Screen> {
  const read = async () => readProfile(c, await c.call('SYNO.Core.Security.Firewall', 'get', {}, 1))
  const { name, profile, enabled, entries } = await read()
  const canApply = !enabled || !!c.info[apply]
  const rows = entries.map(({ rule, adapter }) => {
    const row = describe(rule, adapter)
    return { ...row, readOnly: row.readOnly || !canApply }
  })
  return {
    source: { profile, enabled },
    rows,
    message:
      name +
      ' · ' +
      (enabled ? 'Enabled' : 'Disabled') +
      ' · The first matching rule applies. New rules go at the end of the global list.' +
      (enabled && canApply
        ? ' Use DSM for changes that could block access, including revoking an active allow rule or enabling a deny rule.'
        : '') +
      (!canApply ? ' This version requires DSM to apply changes.' : ''),
    async action(verb, i, d) {
      check(canApply, 'Apply changes in DSM.')
      const current = entries[i]
      const adapter = current?.adapter ?? 'global'
      const rules = profile[adapter].rules as RecordData[]
      const index = current?.position ?? rules.length
      if (verb === 'remove') rules.splice(index, 1)
      else {
        const source = field(d.source, 'source')
        const port = ports(d.ports)
        const rule = {
          log: false,
          ...current?.rule,
          name: field(d.name, 'rule name', 80),
          policy: one(d.policy, policies),
          protocol: one(d.protocol, protocols),
          enable: bool(d.enabled),
          port_group: port === 'all' ? 'all' : 'custom',
          ports: port,
          port_direction: 'destination',
          source_ip_group: ipGroup(source),
          source_ip: source,
        }
        check(!rules.some((r, j) => j !== index && r.name === rule.name), 'This rule name is already in use.')
        rules[index] = rule
      }
      // A live rewrite that can revoke management access needs DSM's own
      // connection test. DSUI is often behind a proxy with another client IP.
      if (enabled) {
        const mayRevoke = (r: RecordData) => r?.enable && r.policy === 'allow'
        const newBlock = verb !== 'remove' && mayBlock(rules[index])
        check(!mayRevoke(current?.rule) && !newBlock, connectionWarning)
      }
      await c.call(profiles, 'set', { profile, profile_applying: false }, 1)
      const updated = await read()
      const after = list(updated.profile[adapter]?.rules)
      confirm(
        updated.name === name &&
          after.length === rules.length &&
          rules.every(
            (r, j) => JSON.stringify(describe(r, adapter)) === JSON.stringify(describe(after[j], adapter)),
          ),
      )
      if (enabled) await activate(c, name)
    },
  }
}

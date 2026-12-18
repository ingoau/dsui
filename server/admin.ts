import { DSM, HttpError } from './dsm.ts'
import {
  access,
  withRevision,
  check,
  bool,
  text,
  field,
  host,
  one,
  integer,
  list,
  confirm,
  type RecordData,
  type Screen,
} from './access.ts'
import { firewall } from './adminFirewall.ts'
import { adapters } from './adminNetwork.ts'
import { acl } from './adminAcl.ts'

// PowerSchedule replaces both lists in one call. Retain the original objects
// (including any model-specific properties) and only edit the selected task.
async function power(c: DSM): Promise<Screen> {
  const api = 'SYNO.Core.Hardware.PowerSchedule'
  const read = async () => {
    const raw = await c.call(api, 'load')
    return { poweron_tasks: list(raw.poweron_tasks), poweroff_tasks: list(raw.poweroff_tasks) }
  }
  const source = await read()
  const types = ['poweron_tasks', 'poweroff_tasks'] as const
  const flatten = (s: typeof source) =>
    types.flatMap((type) => s[type].map((value, position) => ({ type, position, value })))
  const entries = flatten(source)
  const project = ({ type, value }: (typeof entries)[number]) => ({
    type,
    time: text(value.hour).padStart(2, '0') + ':' + text(value.min).padStart(2, '0'),
    days: text(value.weekdays).split(',').sort().join(','),
    enabled: value.enabled === true,
  })
  const rows = entries.map(project)
  return {
    rows,
    source,
    message: 'Times follow the NAS clock. Shutdown disconnects everyone and can interrupt transfers.',
    async action(verb, index, d) {
      const before = entries[index]
      if (before) source[before.type].splice(before.position, 1)
      if (verb !== 'remove') {
        const type = one(d.type, [...types]) as (typeof types)[number]
        check(typeof d.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(d.time), 'Enter a valid time.')
        const [hour, min] = d.time.split(':').map(Number)
        const days = field(d.days, 'days', 13).split(',').sort()
        check(
          days.every((day) => /^[0-6]$/.test(day)) && new Set(days).size === days.length,
          'Choose the days of the week.',
        )
        const value = { ...before?.value, hour, min, enabled: bool(d.enabled), weekdays: days.join(',') }
        check(
          !value.enabled ||
            !flatten(source).some(
              ({ value: r }) =>
                r.enabled &&
                r.hour === hour &&
                r.min === min &&
                text(r.weekdays)
                  .split(',')
                  .some((day) => days.includes(day)),
            ),
          'Another enabled schedule uses this time.',
        )
        const pos = before?.type === type ? before.position : source[type].length
        source[type].splice(pos, 0, value)
      }
      await c.call(api, 'save', source)
      const comparable = (s: typeof source) =>
        JSON.stringify(
          flatten(s)
            .map((x) => JSON.stringify(project(x)))
            .sort(),
        )
      confirm(comparable(await read()) === comparable(source))
    },
  }
}

async function certificates(c: DSM): Promise<Screen> {
  const api = 'SYNO.Core.Certificate.CRT'
  const read = async () => list((await c.call(api, 'list', {}, 1)).certificates)
  const all = await read()
  const rows = all.map((r) => ({
    name: text(r.subject?.common_name) || text(r.desc) || text(r.id),
    desc: text(r.desc),
    issuer: text(r.issuer?.common_name),
    expires: text(r.valid_till),
    service: Array.isArray(r.services)
      ? r.services
          .map((s: RecordData) => text(s.display_name ?? s.service))
          .filter(Boolean)
          .join(', ')
      : '',
    primary: r.is_default === true,
    readOnly: !r.id || typeof r.is_default !== 'boolean',
  }))
  return {
    rows,
    source: all.map((x, i) => ({ ...rows[i], id: x.id })),
    message:
      'Changing the default may restart web services. A new certificate may require updating the pinned trust settings for DSUI.',
    async action(_, i, d) {
      const id = field(all[i].id, 'certificate ID')
      const desc = field(d.desc, 'description', 128, true)
      const primary = bool(d.primary)
      check(primary || !rows[i].primary, 'To change the default, select a different certificate.')
      await c.call(api, 'set', { id, desc, ...(primary && !rows[i].primary ? { as_default: true } : {}) }, 1)
      const updated = (await read()).find((r) => r.id === id)
      confirm(updated && text(updated.desc) === desc && updated.is_default === primary)
    },
  }
}

async function reverse(c: DSM): Promise<Screen> {
  const api = 'SYNO.Core.AppPortal.ReverseProxy'
  const read = async () => list((await c.call(api, 'list', {}, 1)).entries)
  const all = await read()
  const project = (r: RecordData) => ({
    name: text(r.description),
    source: text(r.frontend?.fqdn),
    sourcePort: text(r.frontend?.port),
    sourceProtocol: text(r.frontend?.protocol),
    target: text(r.backend?.fqdn),
    targetPort: text(r.backend?.port),
    targetProtocol: text(r.backend?.protocol),
    hsts: r.frontend?.https?.hsts === true,
    restricted: !!r.frontend?.acl,
    headers: text(r.customize_headers?.length ?? 0),
    readOnly: !r.UUID || ![0, 1].includes(r.frontend?.protocol) || ![0, 1].includes(r.backend?.protocol),
  })
  return {
    rows: all.map(project),
    source: all,
    message:
      'A proxy can expose an internal service. Existing access controls, headers and timeouts are preserved. New rules have no access profile.',
    async action(verb, i, d) {
      const r = all[i]
      if (verb === 'remove') {
        await c.call(api, 'delete', { uuids: [r.UUID] }, 1)
        confirm(!(await read()).some((entry) => entry.UUID === r.UUID))
        return
      }
      const description = field(d.name, 'rule name', 128)
      const source = host(d.source)
      const port = integer(d.sourcePort, 1, 65535)
      const protocol = integer(d.sourceProtocol, 0, 1)
      check(
        !all.some(
          (x, j) =>
            i !== j &&
            (x.description === description || (x.frontend?.fqdn === source && x.frontend?.port === port)),
        ),
        'This name or source is already in use.',
      )
      const entry = {
        ...(r ?? {
          proxy_connect_timeout: 60,
          proxy_read_timeout: 60,
          proxy_send_timeout: 60,
          proxy_http_version: 1,
          proxy_intercept_errors: false,
          customize_headers: [],
        }),
        description,
        frontend: {
          acl: null,
          ...r?.frontend,
          fqdn: source,
          port,
          protocol,
          https: { ...r?.frontend?.https, hsts: protocol === 1 && bool(d.hsts) },
        },
        backend: {
          ...r?.backend,
          fqdn: host(d.target),
          port: integer(d.targetPort, 1, 65535),
          protocol: integer(d.targetProtocol, 0, 1),
        },
      }
      await c.call(api, verb, { entry }, 1)
      const after = (await read()).find((x) => (r ? x.UUID === r.UUID : x.description === description))
      const expected = project(entry)
      confirm(
        after &&
          Object.entries(expected).every(
            ([key, value]) => key === 'readOnly' || project(after)[key as keyof typeof expected] === value,
          ),
      )
    },
  }
}

async function recipients(c: DSM): Promise<Screen> {
  const api = 'SYNO.Core.Notification.Mail.Conf'
  const read = async () => {
    const conf = await c.call(api, 'get', {}, 2)
    if (Array.isArray(conf.profiles)) {
      const profiles = list(conf.profiles)
      check(
        profiles.every((p) => p.profile_id != null && typeof p.config?.mail === 'string'),
        'This DSM uses a different recipient format. Edit notification profiles in DSM.',
      )
      return { profiles, active: conf.enable_mail === true }
    }
    check(
      Array.isArray(conf.mail) && conf.mail.every((v: unknown) => typeof v === 'string'),
      'This DSM uses notification profiles. Edit recipients in DSM under Control Panel → Notification.',
    )
    return { mail: conf.mail as string[], active: conf.enable_mail === true }
  }
  const source = await read()
  return {
    rows: source.profiles
      ? source.profiles.map((p) => ({
          name: text(p.name) || 'Recipients',
          addresses: p.config.mail.split(';').filter(Boolean).join(', '),
        }))
      : [{ name: 'Recipients', addresses: source.mail.join(', ') }],
    source,
    message:
      'Use commas to separate addresses. Each recipient may receive private information about this NAS.',
    async action(_, i, d) {
      const addresses = field(d.addresses, 'recipients', 2048, true).trim()
      const mail = addresses ? addresses.split(',').map((value: string) => value.trim()) : []
      check(!source.active || mail.length > 0, 'Disable email delivery before removing all recipients.')
      check(
        mail.every((value: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value) && value.length <= 254),
        'Check the recipient addresses.',
      )
      check(new Set(mail.map((v) => v.toLowerCase())).size === mail.length, 'A recipient is listed twice.')
      if (source.profiles) {
        const profiles = source.profiles.map((p, j) =>
          i === j ? { ...p, config: { ...p.config, mail: mail.join(';') } } : p,
        )
        await c.call(api, 'set', { profiles }, 2)
        const after = await read()
        confirm(
          after.active === source.active &&
            after.profiles &&
            profiles.every((p) =>
              after.profiles!.some((r) => r.profile_id === p.profile_id && r.config.mail === p.config.mail),
            ),
        )
      } else {
        await c.call(api, 'set', { mail }, 1)
        const current = await read()
        confirm(current.active === source.active && JSON.stringify(current.mail) === JSON.stringify(mail))
      }
    },
  }
}

async function notifications(c: DSM, rules: boolean): Promise<Screen> {
  const result = await c.call(
    rules ? 'SYNO.Core.Notification.Advance.FilterSettings' : 'SYNO.Core.Notification.Push.Webhook.Provider',
    'list',
  )
  const all = list(rules ? result.All : result.list)
  return {
    rows: all.map((r, i) => ({
      name: text(r.title ?? r.name ?? r.provider) || (rules ? 'Event ' : 'Provider ') + (i + 1),
      group: text(r.group ?? r.appid),
      severity: text(r.level),
      source: rules ? text(r.source) : '',
      readOnly: true,
    })),
    message: rules
      ? 'Manage delivery profiles in DSM under Control Panel → Notification → Rules.'
      : 'Webhook addresses and credentials are hidden. Manage providers in DSM under Control Panel → Notification.',
    async action() {
      throw new HttpError(400, 'Manage notification profiles in DSM.')
    },
  }
}

export async function admin(c: DSM, b: RecordData) {
  check(b && typeof b === 'object' && typeof b.area === 'string', 'Choose an admin area.')
  const op = b.area
  switch (op) {
    case 'acl':
      return withRevision(c, op, b, () => acl(c, b), ['create', 'update', 'remove'])
    case 'recipients':
      return withRevision(c, op, b, () => recipients(c), ['update'])
    case 'rules':
    case 'webhooks':
      return withRevision(c, op, b, () => notifications(c, op === 'rules'), [])
    case 'powerSchedule':
      return withRevision(c, op, b, () => power(c), ['create', 'update', 'remove'])
    case 'reverse':
      return withRevision(c, op, b, () => reverse(c), ['create', 'update', 'remove'])
    case 'cert':
      return withRevision(c, op, b, () => certificates(c), ['update'])
    case 'firewall':
      return withRevision(c, op, b, () => firewall(c), ['create', 'update', 'remove'])
    case 'ethernet':
      return withRevision(c, op, b, () => adapters(c, false), ['update'])
    case 'bonds':
      return withRevision(c, op, b, () => adapters(c, true), ['create', 'update', 'remove'])
    default:
      return access(c, op, b)
  }
}

import { createHash } from 'node:crypto'
import { isIP } from 'node:net'
import { DSM, HttpError, reads } from './dsm.ts'
import { canonicalAccount, sameAccount } from './model.ts'

// Keep transport objects and opaque fields on the server. Only the display
// projection and a revision travel to the browser. This is particularly
// important for list-replacement APIs (ACLs, NFS and firewall rules).
export type RecordData = Record<string, any>
type Row = Record<string, string | boolean>
type Verb = 'create' | 'update' | 'remove' | 'password'
export type Screen = {
  rows: Row[]
  newEntry?: Row
  source?: unknown
  message?: string
  action: (verb: Verb, index: number, draft: RecordData) => Promise<string | void>
}
function check(v: unknown, message = 'Invalid input.'): asserts v {
  if (!v) throw new HttpError(400, message)
}
function field(v: unknown, label: string, length = 255, empty = false) {
  check(
    typeof v === 'string' && !/[\x00-\x1f\x7f]/.test(v) && v.length <= length && (empty || !!v.trim()),
    'Check ' + label + '.',
  )
  return v
}
function text(v: unknown) {
  return typeof v === 'string' || typeof v === 'number' ? String(v) : ''
}
function name(v: unknown) {
  const value = field(v, 'name')
  check(!/[\/\\]/.test(value) && value !== '.' && value !== '..', 'Invalid name.')
  return value
}
function bool(v: unknown) {
  check(typeof v === 'boolean')
  return v
}
function one(v: unknown, allowed: string[]) {
  check(typeof v === 'string' && allowed.includes(v), 'Choose an available option.')
  return v
}
function integer(v: unknown, min: number, max: number) {
  check(
    (typeof v === 'number' || typeof v === 'string') &&
      /^\d+$/.test(String(v)) &&
      Number.isSafeInteger(Number(v)) &&
      Number(v) >= min &&
      Number(v) <= max,
    'Enter a value from ' + min + ' to ' + max + '.',
  )
  return Number(v)
}
function domain(v: unknown) {
  const host = field(v, 'hostname', 253)
  check(
    host.split('.').every((part) => /^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/i.test(part)) &&
      !/^[\d.]+$/.test(host),
    'Invalid hostname.',
  )
  return host
}
function host(v: unknown) {
  return typeof v === 'string' && isIP(v) ? v : domain(v)
}
function network(v: unknown) {
  const s = field(v, 'IP address or subnet')
  const [address, bits, ...other] = s.split('/')
  const family = isIP(address)
  check(family && other.length === 0, 'Enter an IP address or subnet.')
  if (bits !== undefined) integer(bits, 0, family === 4 ? 32 : 128)
  return s
}
function email(v: unknown, empty = false) {
  const value = field(v, 'email address', 254, empty)
  check(!value || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value), 'Enter a valid email address.')
  return value
}
function list(x: unknown): RecordData[] {
  if (!Array.isArray(x) || x.some((r) => !r || typeof r !== 'object' || Array.isArray(r)))
    throw new HttpError(502, 'DSM returned an unfamiliar list. Use Control Panel for this operation.')
  return x
}
function checkedList(v: RecordData) {
  const rows = list(v.items)
  check(!v.total || Number(v.total) === rows.length, 'Incomplete list from DSM. No changes have been made.')
  return rows
}
function replace(rows: RecordData[], index: number, verb: Verb, build: (original: RecordData) => RecordData) {
  const next = [...rows]
  if (verb === 'create') next.push(build({}))
  else if (verb === 'remove') next.splice(index, 1)
  else if (verb === 'update') next[index] = build(rows[index])
  else throw new HttpError(400, 'Unsupported list operation.')
  return next
}
function confirm(ok: unknown) {
  if (!ok) throw new HttpError(409, 'DSM did not confirm the new values. Reload before trying again.')
}
function revision(state: unknown) {
  return createHash('sha256').update(JSON.stringify(state)).digest('hex')
}

async function shares(c: DSM): Promise<Screen> {
  const fetch = async () =>
    list(
      (
        await c.call(
          'SYNO.Core.Share',
          'list',
          {
            additional: [
              'hidden',
              'recyclebin',
              'share_quota',
              'is_aclmode',
              'encryption',
              'advance_setting',
            ],
          },
          1,
        )
      ).shares,
    )
  const all = await fetch()
  function show(s: RecordData) {
    const quota = Number(s.quota_value)
    return {
      name: text(s.name),
      volume: text(s.vol_path),
      desc: text(s.desc),
      bin: s.enable_recycle_bin === true,
      admin: s.recycle_bin_admin_only === true,
      hidden: s.hidden === true,
      ...(typeof s.hide_unreadable === 'boolean' ? { hideUnreadable: s.hide_unreadable } : {}),
      quota: Number.isSafeInteger(quota) && quota >= 0 && s.quota_value != null ? String(quota) : '',
      acl: s.is_aclmode === true,
      readOnly: !!s.is_usb_share || !s.vol_path,
    }
  }
  return {
    rows: all.map(show),
    async action(verb, i, d) {
      const before = show(all[i])
      check(verb === 'update' && !before.readOnly)
      const settings: RecordData = {
        name: before.name,
        vol_path: before.volume,
        desc: field(d.desc, 'description', 64, true),
        hidden: bool(d.hidden),
        ...(before.hideUnreadable !== undefined ? { hide_unreadable: bool(d.hideUnreadable) } : {}),
        enable_recycle_bin: bool(d.bin),
        recycle_bin_admin_only: d.bin && bool(d.admin),
      }
      if (before.quota !== '' && before.quota !== d.quota)
        settings.share_quota = integer(d.quota, 0, 2147483647)
      await c.call('SYNO.Core.Share', 'set', { name: before.name, shareinfo: settings }, 1)
      const after = (await fetch()).map(show).find((x) => x.name === before.name)
      confirm(
        after &&
          after.desc === d.desc &&
          after.bin === d.bin &&
          after.hidden === d.hidden &&
          (before.hideUnreadable === undefined || after.hideUnreadable === d.hideUnreadable) &&
          (!d.bin || after.admin === d.admin) &&
          (settings.share_quota === undefined || Number(after.quota) === settings.share_quota),
      )
    },
  }
}

async function permissions(c: DSM, b: RecordData): Promise<Screen> {
  const target = { name: name(b.name), user_group_type: b.groups === true ? 'local_group' : 'local_user' }
  const read = async () =>
    checkedList(
      await c.call(
        'SYNO.Core.Share.Permission',
        'list',
        { ...target, action: 'enum', offset: 0, limit: -1, with_inherit: true, is_unite_permission: false },
        1,
      ),
    )
  const all = await read()
  const policy = (r: RecordData) =>
    r.is_custom
      ? 'Custom'
      : r.is_deny
        ? 'Deny'
        : r.is_writable
          ? 'Read & write'
          : r.is_readonly
            ? 'Read only'
            : 'Not set'
  const rows = all.map((r) => ({
    name: text(r.name),
    permission: policy(r),
    inherited: text(r.inherit),
    admin: !!r.is_admin,
    readOnly:
      !!r.is_custom ||
      !!r.is_admin ||
      (sameAccount(text(r.name), c.user) && b.groups !== true) ||
      (canonicalAccount(text(r.name)) === 'administrators' && b.groups === true),
  }))
  const custom = all.some((r) => r.is_custom)
  return {
    rows,
    source: all,
    message: custom
      ? 'Open Windows ACL to inspect and edit custom entries. Changes here affect only the selected principal.'
      : 'These are direct share permissions. Other user and group rules may also apply.',
    async action(verb, i, d) {
      check(
        verb === 'update' && !rows[i].readOnly,
        'Use Windows ACL for custom rules and DSM for administrator access.',
      )
      const level = one(d.permission, ['Read & write', 'Read only', 'Deny', 'Not set'])
      // Share.Permission.set is a patch list. Resending unmodified entries
      // would turn custom permissions into standard permissions.
      const permissions = [
        {
          name: rows[i].name,
          is_custom: false,
          is_deny: level === 'Deny',
          is_writable: level === 'Read & write',
          is_readonly: level === 'Read only',
        },
      ]
      await c.call('SYNO.Core.Share.Permission', 'set', { ...target, permissions }, 1)
      const after = (await read()).find((r) => r.name === rows[i].name)
      confirm(after && policy(after) === level)
    },
  }
}

async function nfs(c: DSM, b: RecordData): Promise<Screen> {
  const api = 'SYNO.Core.FileServ.NFS.SharePrivilege'
  const share_name = name(b.name)
  const read = async () => list((await c.call(api, 'load', { share_name }, 1)).rule)
  const all = await read()
  const modes = ['guest', 'all_guest', 'admin', 'all_admin', 'root']
  const rows = all.map((r) => ({
    client: text(r.client),
    privilege: text(r.privilege),
    squash: text(r.root_squash),
    async: r.async === true,
    crossmnt: r.crossmnt === true,
    insecure: r.insecure === true,
    sys: r.security_flavor?.sys === true,
    kerberos: r.security_flavor?.kerberos === true,
    integrity: r.security_flavor?.kerberos_integrity === true,
    privacy: r.security_flavor?.kerberos_privacy === true,
    readOnly: !modes.includes(r.root_squash) || !r.security_flavor || !['rw', 'ro'].includes(r.privilege),
  }))
  return {
    rows,
    source: all,
    message:
      'Each export grants access to an NFS client. “No mapping” retains root access. Enable NFS in File services before mounting.',
    async action(verb, i, d) {
      check(verb === 'create' || !rows[i].readOnly)
      const rule = replace(all, i, verb, (r) => {
        const client = String(d.client).includes('/')
          ? network(d.client)
          : d.client === '*'
            ? '*'
            : host(d.client)
        const security_flavor = {
          sys: bool(d.sys),
          kerberos: bool(d.kerberos),
          kerberos_integrity: bool(d.integrity),
          kerberos_privacy: bool(d.privacy),
        }
        check(Object.values(security_flavor).some(Boolean), 'Choose at least one authentication method.')
        return {
          ...r,
          client,
          privilege: one(d.privilege, ['ro', 'rw']),
          root_squash: one(d.squash, modes),
          async: bool(d.async),
          crossmnt: bool(d.crossmnt),
          insecure: bool(d.insecure),
          security_flavor: { ...r.security_flavor, ...security_flavor },
        }
      })
      check(new Set(rule.map((x) => x.client)).size === rule.length, 'This client already has a rule.')
      await c.call(api, 'save', { share_name, rule }, 1)
      const updated = await read()
      confirm(
        updated.length === rule.length &&
          rule.every((r) =>
            updated.some(
              (x) =>
                x.client === r.client &&
                x.privilege === r.privilege &&
                x.root_squash === r.root_squash &&
                x.async === r.async &&
                x.insecure === r.insecure &&
                x.crossmnt === r.crossmnt &&
                Object.keys(r.security_flavor ?? {}).every(
                  (k) => x.security_flavor?.[k] === r.security_flavor[k],
                ),
            ),
          ),
      )
    },
  }
}

async function accounts(c: DSM, group = false): Promise<Screen> {
  const kind = group ? 'groups' : 'users'
  const api = group ? 'SYNO.Core.Group' : 'SYNO.Core.User'
  const read = async () => {
    const data = await c.call(...reads[kind])
    const all = list(data[kind])
    check(
      !data.total || Number(data.total) === all.length,
      'Incomplete list from DSM. Reload before editing.',
    )
    return all
  }
  const reserved = group ? ['administrators', 'users', 'http'] : ['admin', 'guest', canonicalAccount(c.user)]
  const rows = (await read()).map((r) => ({
    name: text(r.name),
    email: text(r.email),
    description: text(r.description),
    expired: text(r.expired),
    self: !group && sameAccount(text(r.name), c.user),
    removable:
      !!r.name && !r.is_system && !r.is_internal && !reserved.includes(canonicalAccount(text(r.name))),
  }))
  return {
    rows,
    async action(verb, i, d) {
      const user = rows[i].name
      if (verb === 'remove') {
        check(
          rows[i].removable && d?.confirmation === user,
          'Enter the exact account name. Built-in accounts and your own account cannot be removed.',
        )
        await c.call(api, 'delete', { name: group ? [user] : user }, 1)
        confirm(!(await read()).some((r) => r.name === user))
        return
      }
      if (verb === 'password') {
        const password = field(d.password, 'new password', 1024)
        if (rows[i].self)
          await c.call(
            'SYNO.Core.NormalUser',
            'set',
            { old_password: field(d.current, 'current password', 1024), password },
            2,
          )
        else await c.call('SYNO.Core.User', 'set', { name: user, password }, 1)
        return 'DSM accepted the password request.'
      }
      check(verb === 'update')
      const description = field(d.description, 'description', 255, true)
      const data = group ? { new_name: user, description } : { description, email: email(d.email, true) }
      await c.call(api, 'set', { name: user, ...data }, 1)
      const updated = (await read()).find((x) => x.name === user)
      confirm(
        updated && text(updated.description) === description && (group || text(updated.email) === data.email),
      )
    },
  }
}
async function quotas(c: DSM, b: RecordData): Promise<Screen> {
  const api = 'SYNO.Core.Share.Quota'
  const share = name(b.name)
  // Per-user quotas are bytes on the wire. The separate share-level API
  // already speaks MB. Convert only the selected user's limit on writes.
  const MiB = 1024 ** 2
  const read = async () => {
    const all = checkedList(await c.call(api, 'list', { name: share, offset: 0, limit: -1 }, 1))
    const rows = all.map((r) => ({
      name: name(r.username ?? r.name),
      quota: String(integer(r.quota_size, 0, Number.MAX_SAFE_INTEGER)),
      used: text(r.quota_used),
    }))
    check(new Set(rows.map((x) => x.name)).size === rows.length, 'Duplicate names in the DSM quota list.')
    return rows
  }
  const rows = await read()
  return {
    rows: rows.map((r) => ({
      name: r.name,
      quota: String(Number(r.quota) / MiB),
      used: r.used ? String(Math.ceil(Number(r.used) / MiB)) : '',
    })),
    source: rows.map(({ name, quota }) => ({ name, quota })),
    message: 'A quota of 0 removes the individual limit. Shared folder and volume limits still apply.',
    async action(verb, i, d) {
      check(verb === 'update')
      const quotas = rows.map((r, j) => ({
        username: r.name,
        quota_size:
          i === j ? integer(d.quota, 0, Math.floor(Number.MAX_SAFE_INTEGER / MiB)) * MiB : Number(r.quota),
      }))
      await c.call(api, 'set', { name: share, quotas }, 1)
      const current = await read()
      confirm(
        quotas.every((q) => current.some((u) => u.name === q.username && Number(u.quota) === q.quota_size)),
      )
    },
  }
}

async function accountQuota(c: DSM, b: RecordData): Promise<Screen> {
  const account = name(b.name)
  const key = b.groups === true ? 'group_quota' : 'user_quota'
  const api = 'SYNO.Core.Quota'
  const read = async () => {
    const result = await c.call(
      api,
      'get',
      { name: account, support_share_quota: true, ...(b.groups === true ? { subject_type: 'group' } : {}) },
      1,
    )
    return list(result[key] ?? result.quota).flatMap((volume) => {
      const shared = volume.support_share_quota === true
      return (shared ? list(volume.shares) : [volume]).map((item) => ({
        name: text(shared ? item.name : volume.volume),
        target: shared ? 'share' : 'volume',
        quota: text(item.quota ?? 0),
        readOnly:
          (!!volume.deduped && volume.quota_status === 'v1') ||
          volume.readonly === true ||
          item.quota === undefined ||
          Number(item.quota) < 0,
      }))
    })
  }
  const rows = await read()
  return {
    rows,
    message:
      'Quotas are in MiB. Setting 0 removes this limit. Other group and volume limits can still apply.',
    async action(_, i, d) {
      const { name: target, target: scope } = rows[i]
      const quota = integer(d.quota, 0, 2147483647)
      await c.call(api, 'set', { name: account, [key]: [{ [scope]: target, quota }] }, 1)
      confirm(
        (await read()).some((r) => r.name === target && r.target === scope && Number(r.quota) === quota),
      )
    },
  }
}

export { check, field, text, bool, one, integer, host, list, replace, confirm }

const pending = new Set<string>()
export async function withRevision(
  c: DSM,
  op: string,
  b: RecordData,
  load: () => Promise<Screen>,
  allowed: Verb[],
) {
  const write = b.verb !== undefined
  if (write) {
    check(b.confirmed === true && typeof b.revision === 'string', 'Review this change before saving.')
    if (pending.has(c.base)) throw new HttpError(409, 'Another change is in progress. Refresh and retry.')
    pending.add(c.base)
  }
  try {
    const screen = await load()
    const token = revision([op, b.name, b.groups === true, screen.source ?? screen.rows])
    if (!write)
      return { rows: screen.rows, newEntry: screen.newEntry, message: screen.message, revision: token }
    if (token !== b.revision) throw new HttpError(409, 'Settings changed in DSM. Reload before saving.')
    const verb = one(b.verb, allowed) as Verb
    const i = verb === 'create' ? -1 : integer(b.index, 0, screen.rows.length - 1)
    check(i < 0 || !screen.rows[i].readOnly, 'Manage this entry in DSM.')
    check(verb === 'remove' || (b.draft && typeof b.draft === 'object' && !Array.isArray(b.draft)))
    return { message: (await screen.action(verb, i, b.draft)) || 'Saved and verified in DSM.' }
  } finally {
    if (write) pending.delete(c.base)
  }
}
export async function access(c: DSM, op: string, b: RecordData) {
  switch (op) {
    case 'shares':
      return withRevision(c, op, b, () => shares(c), ['update'])
    case 'permissions':
      return withRevision(c, op, b, () => permissions(c, b), ['update'])
    case 'nfs':
      return withRevision(c, op, b, () => nfs(c, b), ['create', 'update', 'remove'])
    case 'users':
      return withRevision(c, op, b, () => accounts(c), ['update', 'password', 'remove'])
    case 'groups':
      return withRevision(c, op, b, () => accounts(c, true), ['update', 'remove'])
    case 'quotas':
      return withRevision(c, op, b, () => quotas(c, b), ['update'])
    case 'accountQuota':
      return withRevision(c, op, b, () => accountQuota(c, b), ['update'])
    default:
      throw new HttpError(404, 'Unknown access operation.')
  }
}

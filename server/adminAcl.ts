import { setTimeout as wait } from 'node:timers/promises'
import { DSM, HttpError, reads } from './dsm.ts'
import { canonicalAccount } from './model.ts'
import { bool, check, confirm, field, list, one, text, type Screen, type RecordData } from './access.ts'

const rights = [
  'read_data',
  'write_data',
  'exe_file',
  'append_data',
  'delete',
  'delete_sub',
  'read_attr',
  'write_attr',
  'read_ext_attr',
  'write_ext_attr',
  'read_perm',
  'change_perm',
  'take_ownership',
]
const inheritance = ['child_files', 'child_folders', 'this_folder', 'all_descendants']

// Only share roots discovered through this session are ever passed to Core.ACL.
// DSM accepts a batch separator in file_path, so names containing it are excluded.
export async function acl(c: DSM, b: RecordData): Promise<Screen> {
  const name = field(b.name, 'share name')
  check(
    !/[\\/]/.test(name) && name !== '.' && name !== '..' && !name.includes('_SYNOFM_'),
    'Choose a shared folder.',
  )
  const share = list(
    (
      await c.call(
        'SYNO.Core.Share',
        'list',
        { additional: ['is_aclmode', 'encryption', 'is_force_readonly'] },
        1,
      )
    ).shares,
  ).find((r) => r.name === name)
  check(
    share && /^\/volume\d+$/.test(share.vol_path) && share.is_aclmode === true,
    'This folder does not use Windows ACLs.',
  )
  const api = 'SYNO.Core.ACL'
  const path = share.vol_path + '/' + name
  const read = () => c.call(api, 'get', { type: 'all', file_path: path }, 1)
  const state = await read()
  const all = list(state.acl)
  const explicit = all.filter((r) => r.level === 0)
  const complete =
    (!state.total || Number(state.total) === all.length) &&
    all.every(
      (r) =>
        Number.isInteger(r.level) &&
        r.level >= 0 &&
        r.owner_name &&
        r.owner_type &&
        ['allow', 'deny'].includes(r.permission_type) &&
        r.permission &&
        r.inherit,
    )
  const writable =
    complete &&
    state.is_acl === true &&
    state.change_permission === true &&
    typeof state.is_inherited === 'boolean' &&
    !share.is_force_readonly &&
    share.encryption !== 1
  const protectedNames = [canonicalAccount(c.user), 'administrators', 'admin']
  const rows = all.map((r) => ({
    name: text(r.owner_name),
    owner: text(r.owner_type),
    policy: text(r.permission_type),
    level: text(r.level),
    readOnly:
      !writable ||
      r.level !== 0 ||
      r.owner_is_internal === true ||
      !['user', 'group'].includes(r.owner_type) ||
      protectedNames.includes(canonicalAccount(text(r.owner_name))) ||
      !rights.every((k) => typeof r.permission?.[k] === 'boolean') ||
      !inheritance.every((k) => typeof r.inherit?.[k] === 'boolean'),
    ...Object.fromEntries(rights.map((k) => [k, r.permission?.[k] === true])),
    ...Object.fromEntries(inheritance.map((k) => [k, r.inherit?.[k] === true])),
  }))
  const describe = (r: RecordData) => ({
    owner_type: r.owner_type,
    owner_name: r.owner_name,
    permission_type: r.permission_type,
    permission: r.permission,
    inherit: r.inherit,
  })
  const normalized = (rules: RecordData[]) =>
    rules
      .map((r) =>
        JSON.stringify([
          r.owner_type,
          r.owner_name,
          r.permission_type,
          ...rights.map((k) => r.permission?.[k]),
          ...inheritance.map((k) => r.inherit?.[k]),
        ]),
      )
      .sort()
      .join('\n')
  return {
    rows,
    source: { all, writable, inherited: state.is_inherited },
    newEntry: writable
      ? {
          owner: 'user',
          name: '',
          policy: 'allow',
          ...Object.fromEntries(
            rights.map((k) => [
              k,
              ['read_data', 'exe_file', 'read_attr', 'read_ext_attr', 'read_perm'].includes(k),
            ]),
          ),
          this_folder: true,
          child_files: false,
          child_folders: false,
          all_descendants: false,
        }
      : undefined,
    message:
      'Changes target explicit rules on the share root. Inherited entries and protected principals are read only. Existing child permissions are never recursively replaced.',
    async action(verb, index, d) {
      check(writable, 'Edit these permissions in DSM.')
      const rules = explicit.map(describe)
      const i = verb === 'create' ? rules.length : explicit.indexOf(all[index])
      check(i >= 0)
      if (verb === 'remove') rules.splice(i, 1)
      else {
        let target = rules[i]
        if (verb === 'create') {
          const owner_type = one(d.owner, ['user', 'group'])
          const owner_name = field(d.name, 'local account')
          check(
            !protectedNames.includes(canonicalAccount(owner_name)),
            'Edit administrator permissions in DSM.',
          )
          const kind = owner_type === 'group' ? 'groups' : 'users'
          check(
            list((await c.call(...reads[kind]))[kind]).some((x) => x.name === owner_name && !x.is_internal),
            'Select a local account.',
          )
          target = { owner_type, owner_name, permission_type: 'allow', permission: {}, inherit: {} }
        }
        const permission_type = one(d.policy, ['allow', 'deny'])
        const permission = { ...target.permission },
          inherit = { ...target.inherit }
        for (const k of rights) permission[k] = bool(d[k])
        for (const k of inheritance) inherit[k] = bool(d[k])
        check(
          rights.some((k) => permission[k]) &&
            (inherit.this_folder || inherit.child_files || inherit.child_folders),
          'Select at least one right and one target.',
        )
        check(
          !inherit.all_descendants || inherit.child_files || inherit.child_folders,
          'Choose child files or folders to apply the rule to descendants.',
        )
        check(
          !rules.some(
            (r, j) =>
              i !== j &&
              r.owner_name === target.owner_name &&
              r.owner_type === target.owner_type &&
              r.permission_type === permission_type,
          ),
          'An entry for this principal and action already exists. Edit that entry instead.',
        )
        rules[i] = { ...target, permission_type, permission, inherit }
      }
      const params = {
        file_path: path,
        files: path,
        dirPaths: '/' + name,
        change_acl: true,
        rules,
        inherited: state.is_inherited,
        acl_recur: false,
      }
      const checkResult = await c.call(api, 'check_self_denied', params, 1)
      check(
        checkResult.is_denied === false,
        'DSM could not confirm that you will keep access. No changes were made.',
      )
      const result = await c.call(api, 'set', params, 1)
      if (result.task_id) {
        let finished = false
        for (let n = 0; n < 30 && !finished; n++) {
          const status = await c.call(api, 'status', { task_id: result.task_id }, 1)
          confirm(!status.error && status.success !== false)
          finished = status.finished === true
          if (!finished) await wait(300)
        }
        if (!finished)
          throw new HttpError(504, 'DSM is still processing the ACL change. Reload before retrying.')
      }
      const after = await read()
      confirm(
        after.is_inherited === state.is_inherited &&
          normalized(list(after.acl).filter((r) => r.level === 0)) === normalized(rules),
      )
    },
  }
}

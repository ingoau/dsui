import { extraApps } from './extraApps.ts'
import { publicShareOperation, publicShareOps } from './publicShares.ts'
import { resourceHistory } from './history.ts'
import { catalog, installPackage, installedPackages } from './apps.ts'
import { monitor } from './monitor.ts'
import { admin } from './admin.ts'
import { checkFirewallEnable } from './adminFirewall.ts'
import { protection } from './protection.ts'
import { fileOperation, fileOps } from './files.ts'
import { DSM, HttpError, listFiles, normalize, reads } from './dsm.ts'
import { panels, cleanSettings, validValue } from './settings.ts'
import { canonicalAccount, sameAccount, type Resource } from './model.ts'
function requireValue(ok: unknown, msg = 'Invalid parameters.'): asserts ok {
  if (!ok) throw new HttpError(400, msg)
}
function path(value: unknown): string {
  requireValue(
    typeof value === 'string' &&
      /^\/[^\0]+$/.test(value) &&
      !value
        .split('/')
        .slice(1)
        .some((name) => ['.', '..', ''].includes(name)),
    'Invalid path.',
  )
  return value
}
function name(value: unknown): string {
  requireValue(
    typeof value === 'string' &&
      !!value.trim() &&
      !/[\/\\\0]/.test(value) &&
      !['.', '..'].includes(value) &&
      value.length <= 255,
    'Invalid name.',
  )
  return value
}
export async function operation(c: DSM, op: string, b: any) {
  if (publicShareOps.has(op)) return publicShareOperation(c, op, b)
  if (fileOps.has(op)) return fileOperation(c, op, b)
  if (
    c.admin === false &&
    (op.startsWith('monitor/') ||
      [
        'admin',
        'protection',
        'catalog',
        'installPackage',
        'package',
        'adminAccess',
        'createShare',
        'createUser',
        'createGroup',
        'account',
        'membership',
        'members',
        'permission',
        'power',
        'snapshots',
        'panel',
        'save',
        'users',
        'groups',
        'connections',
        'interfaces',
        'logs',
        'packages',
      ].includes(op))
  )
    throw new HttpError(403, 'Administrator privileges required.')
  if (op.startsWith('monitor/')) return monitor(c, op.slice(8), b)
  if (op === 'admin') return admin(c, b)
  if (op === 'protection') return protection(c, b.action, b)
  if (op === 'notifications') {
    const d = await c.call('SYNO.Core.DSMNotify', 'notify', { action: 'load' }, 1)
    return (Array.isArray(d.items) ? d.items : []).slice(0, 100).map((event: any) => {
      const message = [event.message, event.msg, event.title, event.subject, event.content].find(
        (v) => typeof v === 'string' && v.trim(),
      )
      const time = Number(event.time || event.timestamp || event.sendTime)
      return {
        message: message || 'New notification in DSM',
        level: String(event.level ?? 'info'),
        user: 'DSM',
        time: Number.isFinite(time) ? (time < 1e11 ? time * 1000 : time) : 0,
      }
    })
  }
  if (op === 'resourceHistory') return resourceHistory(c, b.range)
  if (op === 'extraApps') return extraApps(c, b)
  if (op === 'catalog') return catalog(c)
  if (op === 'installPackage') return installPackage(c, b)
  if (op === 'packages') return installedPackages(c)
  if (op === 'system') {
    const d = await c.call(...reads.system)
    const network = await c.call('SYNO.Core.Network', 'get').catch(() => ({}))
    return normalize('system', { ...d, server_name: network.server_name })
  }
  if (Object.hasOwn(reads, op)) return normalize(op as Resource, await c.call(...reads[op as Resource]))
  if (op === 'panel' || op === 'save') {
    const p = panels.find((p) => p.id === b.id)
    requireValue(p, 'Unknown control panel.')
    const read = async () => cleanSettings(await c.call(p.api, p.method, p.params ?? {}, p.version))
    const current = await read()
    if (op === 'panel') return current
    const fields = Object.entries(b.changes ?? {})
    requireValue(fields.length)
    for (const [k, x] of fields) {
      requireValue(validValue(p, k, x) && typeof current[k] === typeof x)
      requireValue(current[k] === b.previous?.[k], 'This setting changed in DSM. Refresh and try again.')
    }
    const config = Object.fromEntries(
      p.edit.filter((k) => validValue(p, k, current[k])).map((k) => [k, current[k]]),
    )
    const next = { ...config, ...b.changes }
    if (p.id === 'smb')
      requireValue(next.smb_min_protocol <= next.smb_max_protocol, 'Minimum SMB version exceeds maximum.')
    if (p.id === 'web') {
      const url = new URL(c.base)
      const https = url.protocol === 'https:'
      const port = Number(url.port || (https ? 443 : 80))
      const active = https ? 'https_port' : 'http_port'
      requireValue(
        current[active] !== port || next[active] === port,
        'DSUI connects to DSM on port ' + port + '. Change this port in DSM and update DSM_URL.',
      )
      requireValue(
        https || current.enable_https_redirect || !next.enable_https_redirect,
        'DSUI connects to DSM over HTTP. Switch DSM_URL to HTTPS before enabling redirects.',
      )
    }
    if (p.id === 'firewall' && !current.enable_firewall && next.enable_firewall)
      await checkFirewallEnable(c, current)
    await c.call(p.api, 'set', next, p.version)
    const updated = await read()
    if (fields.some(([k, v]) => updated[k] !== v))
      throw new HttpError(409, 'DSM did not confirm all changes. Refresh to check the current values.')
    return updated
  }
  switch (op) {
    case 'files':
      return listFiles(c, b.path === '' ? '' : path(b.path))
    case 'fileTask': {
      requireValue(['copy', 'move', 'delete'].includes(b.action))
      const source = path(b.path)
      requireValue(source.split('/').length > 2, 'A shared folder cannot be changed here.')
      const deleting = b.action === 'delete'
      const target = deleting ? '' : path(b.target)
      if (!deleting)
        requireValue(
          target !== source &&
            !target.startsWith(source + '/') &&
            target !== source.slice(0, source.lastIndexOf('/')),
          'Choose a different destination.',
        )
      const service = deleting ? 'SYNO.FileStation.Delete' : 'SYNO.FileStation.CopyMove'
      const spec = deleting
        ? { path: [source], recursive: true }
        : { path: [source], dest_folder_path: target, remove_src: b.action === 'move' }
      const task = await c.call(service, 'start', spec, 2)
      requireValue(typeof task.taskid === 'string', 'DSM returned no task ID. Refresh before retrying.')
      return { taskid: task.taskid }
    }
    case 'fileStatus': {
      const service = b.action === 'delete' ? 'SYNO.FileStation.Delete' : 'SYNO.FileStation.CopyMove'
      const status = await c.call(service, 'status', { taskid: name(b.taskid) }, 2)
      if (status.error || status.errors?.length)
        throw new HttpError(
          409,
          'File Station could not complete the operation. Check the destination and permissions.',
        )
      return { finished: status.finished === true, progress: Number(status.progress || 0) }
    }
    case 'mkdir':
      await c.call(
        'SYNO.FileStation.CreateFolder',
        'create',
        { folder_path: [path(b.path)], name: [name(b.name)], force_parent: false },
        2,
      )
      break
    case 'rename':
      requireValue(path(b.path).split('/').length > 2)
      await c.call('SYNO.FileStation.Rename', 'rename', { path: [path(b.path)], name: [name(b.name)] }, 2)
      break
    case 'download':
      return c.call(
        'SYNO.FileStation.Download',
        'download',
        { path: [path(b.path)], mode: 'download' },
        2,
        undefined,
        true,
      )
    case 'upload':
      requireValue(b.file instanceof File)
      name(b.file.name)
      await c.call(
        'SYNO.FileStation.Upload',
        'upload',
        { path: path(b.path), create_parents: false, overwrite: false },
        2,
        b.file,
      )
      break
    case 'package':
      requireValue(['start', 'stop'].includes(b.action))
      await c.call('SYNO.Core.Package.Control', b.action, { id: name(b.id) })
      break
    case 'createShare': {
      requireValue(typeof b.volume === 'string' && /^\/volume\d+$/.test(b.volume))
      const { description = '', hidden = false, hideUnreadable = false, bin, binAdminOnly = true } = b
      requireValue(typeof description === 'string')
      requireValue([hidden, hideUnreadable, bin, binAdminOnly].every((flag) => typeof flag === 'boolean'))
      const share = name(b.name)
      // Like Share.set, create takes settings in shareinfo. The outer name is
      // encoded separately by DSM.call according to the advertised request format.
      const shareinfo = {
        name: share,
        name_org: '',
        desc: description,
        vol_path: b.volume,
        hidden,
        hide_unreadable: hideUnreadable,
        enable_recycle_bin: bin,
        recycle_bin_admin_only: bin && binAdminOnly,
      }
      await c.call('SYNO.Core.Share', 'create', { name: share, shareinfo }, 1)
      // DSM includes hide_unreadable in the advance_setting fields.
      const result = await c
        .call(
          'SYNO.Core.Share',
          'list',
          { shareType: 'all', additional: ['hidden', 'recyclebin', 'advance_setting'] },
          1,
        )
        .catch((error) => {
          if (error instanceof HttpError && error.status === 401) throw error
          return undefined
        })
      const saved = result?.shares?.find((item: { name: string }) => item.name === share)
      if (
        !saved ||
        saved.vol_path !== shareinfo.vol_path ||
        (saved.desc ?? '') !== description ||
        (saved.hidden ?? false) !== hidden ||
        (saved.hide_unreadable ?? false) !== hideUnreadable ||
        saved.enable_recycle_bin !== bin ||
        (bin && saved.recycle_bin_admin_only !== binAdminOnly)
      )
        throw new HttpError(
          409,
          'DSM accepted the request, but DSUI could not verify the new folder settings. Check Shared folders before trying again.',
        )
      break
    }
    case 'createUser':
      requireValue(typeof b.password === 'string' && b.password.length)
      await c.call(
        'SYNO.Core.User',
        'create',
        {
          name: name(b.name),
          password: b.password,
          description: String(b.description),
          email: String(b.email),
          notify_by_email: false,
          send_password: false,
        },
        1,
      )
      break
    case 'createGroup':
      await c.call('SYNO.Core.Group', 'create', { name: name(b.name), description: String(b.description) }, 1)
      break
    case 'account': {
      const user = name(b.name)
      requireValue(typeof b.disabled === 'boolean')
      requireValue(!sameAccount(user, c.user), 'You cannot disable your own account here.')
      await c.call('SYNO.Core.User', 'set', { name: user, expired: b.disabled ? 'now' : 'normal' }, 1)
      break
    }
    case 'membership': {
      const group = name(b.group),
        user = name(b.user)
      requireValue(
        typeof b.member === 'boolean' && canonicalAccount(group) !== 'users',
        'The default users group is automatic.',
      )
      requireValue(
        !(sameAccount(user, c.user) && canonicalAccount(group) === 'administrators' && !b.member),
        'You cannot remove your own administrator access here.',
      )
      const task = await c.call(
        'SYNO.Core.User.Group',
        'join',
        { name: user, join_group: b.member ? [group] : [], leave_group: b.member ? [] : [group] },
        1,
      )
      if (task.task_id) {
        for (let i = 0; i < 20; i++) {
          const state = await c.call('SYNO.Core.User.Group', 'join_status', { task_id: task.task_id }, 1)
          if (state.success === false) throw new HttpError(400, 'DSM could not update the group.')
          if (state.finish) break
          await new Promise((resolve) => setTimeout(resolve, 350))
        }
      }
      const updated = await c.call('SYNO.Core.Group.Member', 'list', { group, ingroup: true }, 1)
      requireValue(
        updated.users.some((m: any) => typeof m.name === 'string' && sameAccount(m.name, user)) === b.member,
        'Membership unconfirmed. Reopen the group to check its status.',
      )
      return { users: updated.users.map((u: any) => ({ name: u.name })) }
    }
    case 'members':
      return cleanSettings(
        await c.call('SYNO.Core.Group.Member', 'list', { group: name(b.name), ingroup: true }, 1),
      )
    case 'permission':
      return cleanSettings(
        await c.call(
          'SYNO.Core.Share.Permission',
          'list',
          {
            name: name(b.name),
            user_group_type: b.groups ? 'local_group' : 'local_user',
            action: 'enum',
            offset: 0,
            limit: 1000,
            with_inherit: false,
            is_unite_permission: false,
          },
          1,
        ),
      )
    case 'snapshots':
      return cleanSettings(await c.call('SYNO.Core.Share.Snapshot', 'list', { name: name(b.name) }, 2))
    case 'power':
      requireValue(['shutdown', 'reboot'].includes(b.action))
      await c.call('SYNO.Core.System', b.action)
      break
    default:
      throw new HttpError(404, 'Unknown operation.')
  }
  return { ok: true }
}

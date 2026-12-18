import { useEffect, useState } from 'react'
import {
  Plus,
  ChevronRight,
  Database,
  ShieldCheck,
  Folder,
  Network,
  Users,
  Settings2,
  Lock,
  HardDrive,
  Search,
  Bell,
  ArrowLeft,
  Box,
  PlugZap,
  UserRound,
  FolderCog,
} from 'lucide-react'
import { panels, options, validValue, type Panel } from '../server/settings.ts'
import { useApp, Wait, Dialog, Switch, ErrorBox, DSMlink, Action, Status, CardHead } from './ui'
import { HealthCard, StorageCard, Traffic, Resources, ActivityRow } from './Dashboard'
import { go, nice, bytes } from './format'
import type { Resource } from '../server/model.ts'
const names: Record<string, string> = {
  enable_samba: 'Enable SMB file service',
  enable_nfs: 'Enable NFS',
  enable_nfs_v4: 'Enable NFSv4',
  enable_afp: 'Enable AFP',
  enable_ssh: 'Enable SSH',
  enable_telnet: 'Enable Telnet',
  enable_ftp: 'Enable FTP',
  enable_ftps: 'Enable FTPS',
  smb_min_protocol: 'Minimum SMB protocol',
  smb_max_protocol: 'Maximum SMB protocol',
  ssh_port: 'SSH port',
  enable_csrf_protection: 'Enable CSRF protection',
  enable_https_redirect: 'Redirect HTTP to HTTPS',
  enable_hsts: 'Enable HSTS',
  portnum: 'Port number',
  rc_power_config: 'Restart automatically after a power failure',
  internal_hd_idletime: 'Internal drive idle time (minutes)',
  usb_idletime: 'USB drive idle time (minutes)',
  dual_fan_speed: 'Fan mode',
  dns_manual: 'Configure DNS manually',
  dns_primary: 'Preferred DNS server',
  dns_secondary: 'Alternative DNS server',
  enable_wstransfer: 'Enable WS-Discovery',
  enable_zram: 'Enable memory compression',
  default_vol: 'Default volume',
  within_mins: 'Time window (minutes)',
  expire_day: 'Days until unblocked',
  timeout: 'Timeout',
  enable_ip_conflict_detect: 'Detect IP conflicts',
  reflink_copy_enable: 'Enable fast file clone',
}
const fieldLabel = (k: string) =>
  names[k] ||
  (/^(wol\d)$/.test(k)
    ? 'Wake on LAN ' + k.slice(3)
    : nice(k).replace(
        /\b(smb|nfs|dsm|dns|ip|ntp|lan|ups|ssh|ssl|tls|ftp|sftp|usb|led|http|https|sso)\b/gi,
        (s) => s.toUpperCase(),
      ))
function Value({ v }: { v: any }) {
  if (v == null || v === '') return <span className="muted">—</span>
  if (typeof v === 'boolean') return <span>{v ? 'Enabled' : 'Disabled'}</span>
  if (typeof v !== 'object') return <span className="value">{String(v)}</span>
  return (
    <details>
      <summary>
        {Object.keys(v).length} {Array.isArray(v) ? 'items' : 'fields'}
      </summary>
      <Fields values={v} />
    </details>
  )
}
function Fields({ values }: { values: any }) {
  return (
    <div className="fields">
      {Object.entries(values ?? {}).map(([k, v]: [string, any]) => (
        <div className="setting" key={k}>
          <b>{Array.isArray(values) ? String(v?.name ?? v?.title ?? v?.id ?? +k + 1) : fieldLabel(k)}</b>
          <Value v={v} />
        </div>
      ))}
      {!Object.keys(values ?? {}).length && <div className="empty">No entries</div>}
    </div>
  )
}
function SettingsPanel({ panel: p }: { panel: Panel }) {
  const { run, session } = useApp()
  const [saved, load] = useState<Record<string, any>>(),
    [error, fail] = useState('')
  const [changes, change] = useState<Record<string, any>>({})
  const [reload, retry] = useState(0)
  useEffect(() => {
    let active = true
    fail('')
    run('panel', { id: p.id, reload: reload > 0 })
      .then((v) => {
        if (active) load(v)
      })
      .catch((e) => {
        if (active) fail(e.message)
      })
    return () => {
      active = false
    }
  }, [reload])
  const canEdit = (k: string) => !!saved && validValue(p, k, saved[k])
  const fields = p.edit.filter(canEdit)
  const other = Object.fromEntries(Object.entries(saved ?? {}).filter(([k]) => !canEdit(k)))
  function update(k: string, v: unknown) {
    const next = { ...changes, [k]: v }
    if (saved?.[k] === v) delete next[k]
    change(next)
  }
  return (
    <article className="card panel">
      <div className="toolbar">
        <button className="textLink" onClick={() => go('control')}>
          <ArrowLeft />
          All settings
        </button>
        <DSMlink />
      </div>
      <div className="toolbar">
        <h2>{p.title}</h2>
        <button
          className="btn"
          onClick={() => {
            change({})
            retry(reload + 1)
          }}
        >
          Reload
        </button>
      </div>
      {!saved || error ? (
        <ErrorBox error={error} retry={() => retry(reload + 1)} />
      ) : (
        <>
          {fields.map((k) => {
            const x = changes[k] ?? saved[k]
            return (
              <div className="setting" key={k}>
                <b>{fieldLabel(k)}</b>
                {options[k] ? (
                  <select
                    aria-label={fieldLabel(k)}
                    value={x}
                    onChange={(e) => update(k, typeof x === 'number' ? +e.target.value : e.target.value)}
                  >
                    {Object.entries(options[k]).map(([n, t]) => (
                      <option key={n} value={n}>
                        {t}
                      </option>
                    ))}
                  </select>
                ) : typeof x === 'boolean' ? (
                  <Switch label={fieldLabel(k)} checked={x} change={(value) => update(k, value)} />
                ) : (
                  <input
                    aria-label={fieldLabel(k)}
                    type={typeof saved[k] === 'number' ? 'number' : 'text'}
                    value={x}
                    onChange={(e) =>
                      update(
                        k,
                        typeof saved[k] === 'number' && e.target.value !== ''
                          ? Number(e.target.value)
                          : e.target.value,
                      )
                    }
                  />
                )}
              </div>
            )
          })}
          {Object.keys(changes).length > 0 && (
            <footer className="saveBar">
              <button className="btn" onClick={() => change({})}>
                Discard
              </button>
              <Action
                label="Apply changes"
                title={'Review ' + p.title}
                act={async () => {
                  const result = await run('save', {
                    id: p.id,
                    changes,
                    previous: Object.fromEntries(Object.keys(changes).map((k) => [k, saved[k]])),
                  })
                  load(result)
                  change({})
                }}
              >
                {['lan', 'web', 'firewall', 'proxy', 'quick'].includes(p.id) && (
                  <p className="danger">Changing network access can interrupt your connection.</p>
                )}
                <Fields values={changes} />
              </Action>
            </footer>
          )}
          {Object.keys(other).length > 0 && (
            <div className="other">
              {fields.length ? (
                <details>
                  <summary>Additional DSM values · read only</summary>
                  <Fields values={other} />
                </details>
              ) : (
                <>
                  <p>Read only{session.mode === 'live' ? ' · Use DSM for changes.' : ''}</p>
                  <Fields values={Array.isArray(saved) ? saved : other} />
                </>
              )}
            </div>
          )}
          {!Object.keys(saved).length && <div className="empty">No entries</div>}
        </>
      )}
    </article>
  )
}
const groups = [...new Set(panels.map((p) => p.group))]
const groupIcons = [FolderCog, Users, Network, ShieldCheck, PlugZap, Settings2, Bell, Box]
function PanelIndex({ group }: { group?: string }) {
  const { session } = useApp()
  const [filter, set] = useState('')
  const q = filter.toLowerCase().trim()
  const list = panels.filter(
    (p) =>
      (!group || p.group === group) &&
      [p.title, p.group, p.api, ...p.edit.map(fieldLabel)].join(' ').toLowerCase().includes(q),
  )
  return (
    <>
      <div className="toolbar">
        <div className="searchField">
          <Search />
          <input
            aria-label="Search settings"
            placeholder="Find a setting…"
            value={filter}
            onChange={(e) => set(e.target.value)}
          />
        </div>
        <DSMlink label="DSM Control Panel" />
      </div>
      {!group && !q && (
        <div className="topLinks">
          {[
            ['System information', 'system'],
            ['Shared folders', 'shares'],
            ['Users & groups', 'users'],
            ['Network interfaces', 'network'],
            ['Storage Manager', 'storage'],
            ['Packages', 'packages'],
          ].map(([t, k]) => (
            <button key={k} className="btn" onClick={() => go(k)}>
              {t}
              <ChevronRight />
            </button>
          ))}
        </div>
      )}
      <div className="panels">
        {groups.map((name, i) => {
          const entries = list.filter((p) => p.group === name)
          if (!entries.length) return null
          const Icon = groupIcons[i]
          return (
            <article className="card section" key={name}>
              <h2>
                <Icon />
                {name}
              </h2>
              {entries.map((p) => (
                <button key={p.id} onClick={() => go('control', p.id)}>
                  <span>{p.title}</span>
                  {session.mode === 'live' && !session.apis?.includes(p.api) ? (
                    <small>Unavailable</small>
                  ) : (
                    !p.edit.length && <Lock />
                  )}
                  <ChevronRight />
                </button>
              ))}
            </article>
          )
        })}
      </div>
      {!list.length && <div className="empty">No settings found</div>}
    </>
  )
}
export function ControlPanel() {
  const { part } = useApp()
  const current = panels.find((p) => p.id === part)
  return current ? <SettingsPanel key={part} panel={current} /> : <PanelIndex />
}
function Detail({ op, name, close }: { op: string; name: string; close: () => void }) {
  const { run, data } = useApp()
  const [values, set] = useState<any>(),
    [error, fail] = useState(''),
    [groups, tab] = useState(false)
  useEffect(() => {
    let active = true
    set(undefined)
    fail('')
    run(op, { name, groups })
      .then((v) => {
        if (active) set(v)
      })
      .catch((e) => {
        if (active) fail(e.message)
      })
    return () => {
      active = false
    }
  }, [groups])
  const access = op === 'permission'
  return (
    <Dialog title={name + ' · ' + (access ? 'Permissions' : nice(op))} close={close} wide>
      {access && (
        <div className="tabs">
          <button className={!groups ? 'active' : ''} onClick={() => tab(false)}>
            Users
          </button>
          <button className={groups ? 'active' : ''} onClick={() => tab(true)}>
            Groups
          </button>
        </div>
      )}
      {!values ? (
        <ErrorBox error={error} />
      ) : op === 'members' && Array.isArray(values.users) ? (
        <>
          {(data.users ?? []).map((u) => {
            const member = values.users.some((m: any) => (m.name || m) === u.name)
            return (
              <div key={u.name} className="row">
                <UserRound />
                <div className="rowTitle">
                  <b>{u.name}</b>
                  <small>{u.description}</small>
                </div>
                {member && <Status value="Member" />}
                {name !== 'users' && (
                  <Action
                    label={member ? 'Remove' : 'Add'}
                    danger={member}
                    title={
                      member
                        ? 'Remove ' + u.name + ' from ' + name + '?'
                        : 'Add ' + u.name + ' to ' + name + '?'
                    }
                    act={async () =>
                      set(await run('membership', { user: u.name, group: name, member: !member }))
                    }
                  />
                )}
              </div>
            )
          })}
        </>
      ) : access && Array.isArray(values.items) ? (
        <>
          {values.items.map((x: any) => (
            <div className="row" key={x.name}>
              {groups ? <Users /> : <UserRound />}
              <div className="rowTitle">
                <b>{x.name}</b>
                {x.is_admin && <small>Administrator</small>}
              </div>
              <span>
                {x.is_custom
                  ? 'Custom'
                  : x.is_deny
                    ? 'No access'
                    : x.is_writable
                      ? 'Read & write'
                      : x.is_readonly
                        ? 'Read only'
                        : 'Not set'}
              </span>
            </div>
          ))}
          {!values.items.length && <div className="empty">No permissions set</div>}
          <footer>
            <DSMlink label="Manage permissions in DSM" />
          </footer>
        </>
      ) : (
        <Fields values={values} />
      )}
    </Dialog>
  )
}
function Create({ type, close }: { type: string; close: () => void }) {
  const { run, notice, session, data } = useApp()
  const [busy, set] = useState(false),
    [error, fail] = useState(''),
    [bin, toggle] = useState(true)
  const share = type === 'Share',
    user = type === 'User'
  const title = share ? 'shared folder' : type.toLowerCase()
  return (
    <Dialog title={'Create ' + title} close={() => !busy && close()}>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault()
          set(true)
          try {
            await run('create' + type, { ...Object.fromEntries(new FormData(e.currentTarget)), bin })
            close()
            notice('Created ' + title)
          } catch (e) {
            fail((e as Error).message)
          } finally {
            set(false)
          }
        }}
      >
        <label>
          Name
          <input name="name" required pattern="[^/]+" maxLength={64} autoFocus />
        </label>
        <label>
          Description
          <input name="description" />
        </label>
        {share && (
          <>
            <label>
              Volume
              <select name="volume">
                {(data.storage?.volumes || []).map((v, i) => (
                  <option key={i} value={v.path ?? '/volume' + (i + 1)}>
                    {v.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="setting">
              <b>Enable recycle bin</b>
              <Switch label="Recycle bin" checked={bin} change={toggle} />
            </div>
          </>
        )}
        {user && (
          <>
            <label>
              Email
              <input type="email" name="email" />
            </label>
            <label>
              Password
              <input type="password" autoComplete="new-password" name="password" required />
            </label>
          </>
        )}
        {error && <ErrorBox error={error} />}
        <p>
          {session.mode === 'live'
            ? 'This creates a ' + title + ' on your NAS.'
            : 'This change only affects the demo session.'}
        </p>
        <button disabled={busy} className="btn primary">
          {busy ? 'Creating…' : 'Create ' + title}
        </button>
      </form>
    </Dialog>
  )
}
function ListView({ kind }: { kind: Resource }) {
  const { data, run, session } = useApp()
  const [filter, set] = useState(''),
    [create, open] = useState(''),
    [detail, show] = useState<[string, string]>()
  const users = kind === 'users' || kind === 'groups',
    shares = kind === 'shares',
    logs = kind === 'logs'
  const type = shares ? 'Share' : kind === 'groups' ? 'Group' : 'User'
  const rows = ((data[kind] as any[]) || []).filter((x) =>
    Object.values(x).some((v) => String(v).toLowerCase().includes(filter.toLowerCase())),
  )
  return (
    <article className="card panel">
      {users && (
        <div className="tabs">
          {['users', 'groups'].map((k) => (
            <button className={kind === k ? 'active' : ''} key={k} onClick={() => go('users', k)}>
              {nice(k)}
            </button>
          ))}
        </div>
      )}
      <div className="toolbar">
        <div className="searchField">
          <Search />
          <input
            value={filter}
            aria-label="Filter"
            onChange={(e) => set(e.target.value)}
            placeholder={'Search ' + (logs ? 'activity' : kind) + '…'}
          />
        </div>
        <div className="inline">
          {(users || shares) && (
            <button className="btn primary" onClick={() => open(type)}>
              <Plus />
              Create {shares ? 'folder' : type.toLowerCase()}
            </button>
          )}
          <DSMlink
            app={
              kind === 'packages'
                ? 'SYNO.SDS.PkgManApp.Instance'
                : logs
                  ? 'SYNO.SDS.LogCenter.Instance'
                  : undefined
            }
          />
        </div>
      </div>
      <Wait forKey={kind}>
        {!rows.length && <div className="empty">No entries found</div>}
        {rows.map((r, i) => {
          if (logs) return <ActivityRow key={i} entry={r} />
          const Icon = shares ? Folder : users ? (kind === 'users' ? UserRound : Users) : Box
          const running = /running|^run$|started/i.test(r.status)
          return (
            <div key={r.id || r.name} className="row">
              <span className="nasIcon">
                <Icon className={shares ? 'folderIcon' : ''} />
              </span>
              <div className="rowTitle">
                {shares ? (
                  <button className="textLink" onClick={() => go('files', '/' + r.name)}>
                    {r.name}
                  </button>
                ) : (
                  <b>{r.name}</b>
                )}
                <small>
                  {[r.description, r.email, r.version, r.volume, r.used ? bytes(r.used) : '']
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </div>
              <div className="inline">
                {kind === 'users' && (
                  <>
                    <Status value={r.disabled ? 'Disabled' : 'Active'} />
                    {r.name !== session.user && (
                      <Action
                        label={r.disabled ? 'Enable' : 'Disable'}
                        title={(r.disabled ? 'Enable ' : 'Disable ') + r.name + '?'}
                        act={() => run('account', { name: r.name, disabled: !r.disabled })}
                        danger={!r.disabled}
                      />
                    )}
                  </>
                )}
                {kind === 'groups' && (
                  <button className="btn" onClick={() => show(['members', r.name])}>
                    Members
                  </button>
                )}
                {shares && (
                  <>
                    <button className="btn" onClick={() => show(['permission', r.name])}>
                      Permissions
                    </button>
                    <button className="btn" onClick={() => show(['snapshots', r.name])}>
                      Snapshots
                    </button>
                  </>
                )}
                {kind === 'packages' && (
                  <>
                    <Status value={r.status} />
                    {r.startable !== false && (running || /stop/i.test(r.status)) && (
                      <Action
                        label={running ? 'Stop' : 'Start'}
                        title={(running ? 'Stop ' : 'Start ') + r.name + '?'}
                        act={() => run('package', { action: running ? 'stop' : 'start', id: r.id })}
                      />
                    )}
                  </>
                )}
              </div>
            </div>
          )
        })}
      </Wait>
      {create && <Create type={create} close={() => open('')} />}
      {detail && <Detail op={detail[0]} name={detail[1]} close={() => show(undefined)} />}
    </article>
  )
}
export function Management() {
  const { page, part, data, session, run } = useApp()
  const s = data.system,
    st = data.storage
  const drive = st?.drives[Number(part) - 1]
  if (page === 'security') return <PanelIndex group="Security" />
  if (page === 'storage')
    return (
      <div className="stack">
        {drive && (
          <Dialog title={drive.name} close={() => go('storage')}>
            <Fields
              values={{
                model: drive.model,
                capacity: bytes(drive.size),
                temperature: drive.temp ? drive.temp + ' °C' : '—',
                status: drive.status,
                'S.M.A.R.T.': drive.smart,
              }}
            />
          </Dialog>
        )}
        <div className="dashboard">
          <StorageCard />
          <article className="card">
            <CardHead title="Storage pools">
              <DSMlink app="SYNO.SDS.StorageManager.Instance" />
            </CardHead>
            <Wait forKey="storage">
              {st?.pools.map((v) => (
                <div className="row" key={v.name}>
                  <Database />
                  <div className="rowTitle">
                    <b>{v.name}</b>
                    <small>{v.raid}</small>
                  </div>
                  <Status value={v.status} />
                </div>
              ))}
            </Wait>
          </article>
        </div>
        <article className="card">
          <CardHead title="Volumes" />
          {st?.volumes.map((v) => (
            <div className="row" key={v.name}>
              <HardDrive />
              <div className="rowTitle">
                <b>{v.name}</b>
                <small>
                  {v.fs} · {bytes(v.used)} of {bytes(v.total)} used
                </small>
                <progress value={v.used} max={v.total} />
              </div>
              <Status value={v.status} />
            </div>
          ))}
        </article>
        <article className="card">
          <CardHead title="Drives" />
          {st?.drives.map((d, i) => (
            <div className="row" key={d.name}>
              <HardDrive />
              <div className="rowTitle">
                <button className="textLink" onClick={() => go('storage', String(i + 1))}>
                  {d.name}
                </button>
                <small>
                  {d.model} · {bytes(d.size)} · {d.temp || '—'} °C
                </small>
              </div>
              <small>S.M.A.R.T. · {nice(d.smart || 'Unknown')}</small>
              <Status value={d.status} />
            </div>
          ))}
        </article>
      </div>
    )
  if (page === 'resources')
    return (
      <div className="stack">
        <div className="dashboard">
          <Traffic />
          <Resources />
        </div>
        <article className="card">
          <CardHead title="Connected users" />
          <Wait forKey="connections">
            {data.connections?.map((c, i) => (
              <div key={i} className="row">
                <UserRound />
                <div className="rowTitle">
                  <b>{c.user}</b>
                  <small>{c.ip}</small>
                </div>
                {c.protocol}
                <small>{c.time}</small>
              </div>
            ))}
            {!data.connections?.length && <div className="empty">No connections</div>}
          </Wait>
        </article>
      </div>
    )
  if (page === 'network')
    return (
      <div className="stack">
        <article className="card">
          <CardHead title="Network interfaces" />
          <Wait forKey="interfaces">
            {data.interfaces?.map((n, i) => (
              <div className="row" key={i}>
                <Network />
                <div className="rowTitle">
                  <b>{n.name}</b>
                  <small>{[n.ip, n.mac, n.speed].filter(Boolean).join(' · ')}</small>
                </div>
                <Status value={n.status} />
              </div>
            ))}
          </Wait>
        </article>
        <PanelIndex group="Network" />
      </div>
    )
  if (page === 'system')
    return (
      <div className="stack">
        <div className="dashboard">
          <HealthCard />
          <article className="card panel">
            <CardHead title="Hardware" />
            <Fields
              values={{
                processor: s?.cpu,
                memory: s?.ram ? bytes(s.ram) : null,
                drives: st?.drives.length,
                volumes: st?.volumes.length,
              }}
            />
          </article>
        </div>
        <article className="card">
          <div className="toolbar">
            <h2>System controls</h2>
            <DSMlink />
          </div>
          <div className="topLinks">
            {['power', 'sleep', 'fan', 'alarm', 'tasks', 'updates', 'clock'].map((id) => (
              <button className="btn" key={id} onClick={() => go('control', id)}>
                {panels.find((p) => p.id === id)?.title}
              </button>
            ))}
          </div>
          {session.mode === 'live' && (
            <footer>
              {['reboot', 'shutdown'].map((action) => (
                <Action
                  key={action}
                  danger
                  label={action === 'reboot' ? 'Restart' : 'Shut down'}
                  title={nice(action) + ' ' + s?.name + '?'}
                  act={() => run('power', { action })}
                >
                  <p>This disconnects all users. Make sure file transfers have finished.</p>
                </Action>
              ))}
            </footer>
          )}
        </article>
      </div>
    )
  return (
    <ListView
      key={part}
      kind={
        page === 'activity' ? 'logs' : page === 'users' && part === 'groups' ? 'groups' : (page as Resource)
      }
    />
  )
}

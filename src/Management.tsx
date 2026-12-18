import { Rows, useList, type ListKind } from './List'
import { usePanel, useDetail } from './store'
import { useEffect, useState, useRef } from 'react'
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
  RefreshCw,
  X,
  Box,
  PlugZap,
  UserRound,
  FolderCog,
} from 'lucide-react'
import { panels, options, validValue, type Panel } from '../server/settings.ts'
import {
  useApp,
  Wait,
  AccountTabs,
  Choice,
  Dialog,
  Switch,
  ErrorBox,
  DSMlink,
  Action,
  Status,
  CardHead,
} from './ui'
import { HealthCard, StorageCard, Traffic, Resources, ActivityRow } from './Dashboard'
import { go, nice, bytes } from './format'
import type { Data } from '../server/model.ts'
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
  const { data: saved, error, refetch, isFetching } = usePanel(p.id)
  const [changes, change] = useState<Record<string, any>>({})
  const canEdit = (k: string) => !!saved && validValue(p, k, saved[k])
  const fields = p.edit.filter(canEdit)
  const other = Object.fromEntries(Object.entries(saved ?? {}).filter(([k]) => !canEdit(k)))
  function update(k: string, v: unknown) {
    const next = { ...changes, [k]: v }
    if (saved?.[k] === v) delete next[k]
    change(next)
  }
  return (
    <>
      <div className="pageHeading">
        <div className="settingTitle">
          <a href="#control">
            Control panel <ChevronRight /> {p.group}
          </a>
          <h1>{p.title}</h1>
        </div>
        <div className="inline">
          <DSMlink />
          <button
            className="btn square"
            aria-label="Reload settings"
            title="Reload settings"
            disabled={isFetching}
            onClick={() => {
              change({})
              void refetch()
            }}
          >
            <RefreshCw className={isFetching ? 'spin' : ''} />
          </button>
        </div>
      </div>
      <article className="card panel">
        {!saved || error || isFetching ? (
          <ErrorBox error={error?.message} retry={() => void refetch()} />
        ) : (
          <>
            {fields.map((k) => {
              const x = changes[k] ?? saved[k]
              return (
                <div className="setting" key={k}>
                  <b>{fieldLabel(k)}</b>
                  {options[k] ? (
                    <Choice
                      label={fieldLabel(k)}
                      value={String(x)}
                      change={(v) => update(k, typeof x === 'number' ? Number(v) : v)}
                      options={Object.entries(options[k])}
                    />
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
                    await run('save', {
                      id: p.id,
                      changes,
                      previous: Object.fromEntries(Object.keys(changes).map((k) => [k, saved[k]])),
                    })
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
    </>
  )
}
const groups = [...new Set(panels.map((p) => p.group))]
const groupIcons = [FolderCog, Users, Network, ShieldCheck, PlugZap, Settings2, Bell, Box]
function matchingPanels(filter: string, group?: string) {
  const words = filter.toLowerCase().trim().split(/\s+/)
  return panels.filter((p) => {
    if (group && p.group !== group) return false
    const text = [p.title, p.group, p.api, ...p.edit.map(fieldLabel)].join(' ').toLowerCase()
    return words.every((word) => text.includes(word))
  })
}

type SettingsFilter = { filter: string; setFilter: (value: string) => void }

function SettingsSearch({ filter, setFilter }: SettingsFilter) {
  return (
    <div className="searchField">
      <Search />
      <input
        type="search"
        aria-label="Search settings"
        placeholder="Find a setting…"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      />
    </div>
  )
}

export function SettingsNav({
  back,
  close,
  filter,
  setFilter,
}: SettingsFilter & { back: string; close: () => void }) {
  const { part, session } = useApp()
  const nav = useRef<HTMLElement>(null)
  const list = matchingPanels(filter)
  useEffect(() => {
    const current = nav.current!
    if (filter) current.scrollTop = 0
    else current.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' })
  }, [part, filter])
  return (
    <>
      <div className="brandRow">
        <a href={back} className="returnLink" onClick={close}>
          <ArrowLeft /> Main navigation
        </a>
        <button className="mobile icon" aria-label="Close navigation" onClick={close}>
          <X />
        </button>
      </div>
      <SettingsSearch filter={filter} setFilter={setFilter} />
      <nav ref={nav} aria-label="Control panel">
        <a href="#control" aria-current={!part ? 'page' : undefined} onClick={close}>
          All settings
        </a>
        {groups.map((name, i) => {
          const entries = list.filter((p) => p.group === name)
          if (!entries.length) return null
          const Icon = groupIcons[i]
          return (
            <div key={name}>
              <small>
                <Icon />
                {name}
              </small>
              {entries.map((p) => (
                <a
                  key={p.id}
                  href={'#control/' + p.id}
                  aria-current={part === p.id ? 'page' : undefined}
                  onClick={close}
                >
                  {p.title}
                  {session.mode === 'live' && !session.apis?.includes(p.api) ? (
                    <span className="muted">Unavailable</span>
                  ) : (
                    !p.edit.length && <Lock aria-label="Read only" />
                  )}
                </a>
              ))}
            </div>
          )
        })}
        {!list.length && <p role="status">No settings found</p>}
      </nav>
    </>
  )
}

function PanelIndex({ group, search }: { group?: string; search?: SettingsFilter }) {
  const [local, setLocal] = useState('')
  const { filter, setFilter } = search ?? { filter: local, setFilter: setLocal }
  const { session } = useApp()
  const list = matchingPanels(filter, group)
  return (
    <>
      {group && (
        <div className="toolbar">
          <SettingsSearch filter={filter} setFilter={setFilter} />
          <DSMlink label="DSM Control Panel" />
        </div>
      )}
      {!group && !filter.trim() && (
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
                <a key={p.id} href={'#control/' + p.id}>
                  <span>{p.title}</span>
                  {session.mode === 'live' && !session.apis?.includes(p.api) ? (
                    <small>Unavailable</small>
                  ) : (
                    !p.edit.length && <Lock />
                  )}
                  <ChevronRight />
                </a>
              ))}
            </article>
          )
        })}
      </div>
      {!list.length && <div className="empty">No settings found</div>}
    </>
  )
}
export function ControlPanel({ search }: { search: SettingsFilter }) {
  const { part } = useApp()
  const current = panels.find((p) => p.id === part)
  return current ? <SettingsPanel key={part} panel={current} /> : <PanelIndex search={search} />
}
function Detail({ op, name, close }: { op: string; name: string; close: () => void }) {
  const { run, data } = useApp()
  const [groups, tab] = useState(false)
  const { data: values, error, refetch } = useDetail(op, name, groups)
  const access = op === 'permission'
  const content = (
    <>
      {!values || error ? (
        <ErrorBox error={error?.message} retry={() => void refetch()} />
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
                    act={async () => run('membership', { user: u.name, group: name, member: !member })}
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
    </>
  )
  return (
    <Dialog title={name + ' · ' + (access ? 'Permissions' : nice(op))} close={close} wide>
      {access ? (
        <AccountTabs value={groups ? 'groups' : 'users'} change={(v) => tab(v === 'groups')}>
          {content}
        </AccountTabs>
      ) : (
        content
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
          <input name="name" required pattern="[^\/]+" maxLength={64} autoFocus />
        </label>
        <label>
          Description
          <input name="description" />
        </label>
        {share && (
          <>
            <label>
              Volume
              <Choice
                name="volume"
                label="Volume"
                options={(data.storage?.volumes || []).map((v, i) => [v.path ?? '/volume' + (i + 1), v.name])}
              />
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
type ManagedKind = Exclude<ListKind, 'files'>
type ManagedItem =
  | Data['logs'][number]
  | ({ name: string } & Partial<Data['users'][number] & Data['shares'][number] & Data['packages'][number]>)

function ListView({ kind }: { kind: ManagedKind }) {
  const { data, run, session } = useApp()
  const [filter, set] = useState(''),
    [create, open] = useState(''),
    [detail, show] = useState<[string, string]>()
  const users = kind === 'users' || kind === 'groups',
    shares = kind === 'shares',
    logs = kind === 'logs'
  const type = shares ? 'Share' : kind === 'groups' ? 'Group' : 'User'
  const { rows, controls, visible, resetKey } = useList<ManagedItem>(kind, data[kind], filter)
  return (
    <>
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
          {controls}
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
        <Rows rows={rows} resetKey={resetKey} label={logs ? 'Activity' : nice(kind)}>
          {({ original: r, id }) => {
            if ('message' in r) return <ActivityRow key={id} entry={r} visible={visible} />
            const Icon = shares ? Folder : users ? (kind === 'users' ? UserRound : Users) : Box
            const running = /running|^run$|started/i.test(r.status ?? '')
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
                    {(['description', 'email', 'version', 'volume', 'used'] as const)
                      .filter((id) => r[id] !== undefined && visible(id))
                      .map((id) => (id === 'used' ? bytes(r.used!) : r[id]))
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                </div>
                <div className="inline">
                  {kind === 'users' && (
                    <>
                      {visible('status') && <Status value={r.disabled ? 'Disabled' : 'Active'} />}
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
                      {visible('status') && <Status value={r.status} />}
                      {r.startable !== false && (running || /stop/i.test(r.status ?? '')) && (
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
          }}
        </Rows>
      </Wait>
      {create && <Create type={create} close={() => open('')} />}
      {detail && <Detail op={detail[0]} name={detail[1]} close={() => show(undefined)} />}
    </>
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
  const kind =
    page === 'activity' ? 'logs' : page === 'users' && part === 'groups' ? 'groups' : (page as ManagedKind)
  const list = <ListView key={kind} kind={kind} />
  return (
    <article className="card panel">
      {page === 'users' ? (
        <AccountTabs value={kind} change={(v) => go('users', v)}>
          {list}
        </AccountTabs>
      ) : (
        list
      )}
    </article>
  )
}

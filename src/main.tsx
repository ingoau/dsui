import { useState, useEffect, useRef, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter/index.css'
import './style.css'
import {
  LayoutGrid,
  FolderClosed,
  HardDrive,
  Activity,
  ScrollText,
  Users,
  FolderCog,
  Network,
  ShieldCheck,
  PanelsTopLeft,
  Package,
  Keyboard,
  Settings,
  SlidersHorizontal,
  Search,
  Bell,
  ChevronDown,
  ChevronsUpDown,
  PanelLeft,
  Menu,
  RefreshCw,
  LogOut,
  Server,
  ArrowUp,
  ArrowDown,
  CheckCircle2,
  Moon,
  ArrowRight,
  type LucideIcon,
} from 'lucide-react'
import type { Session } from '../server/model.ts'
import { panels } from '../server/settings.ts'
import { api, go, route, shortcut, ago } from './format'
import { AppContext, defaults, Dialog, ErrorBox, Switch, useApp, widgets, type Pref } from './ui'
import { Dashboard, ActivityRow } from './Dashboard'
import { useStore } from './store'
import { Management, ControlPanel } from './Management'
import { Files } from './Files'
const nav: [string, string, LucideIcon, string?][] = [
  ['overview', 'Overview', LayoutGrid, 'o'],
  ['files', 'File manager', FolderClosed, 'f'],
  ['storage', 'Storage', HardDrive, 's'],
  ['resources', 'Resource monitor', Activity, 'r'],
  ['activity', 'Activity log', ScrollText, 'a'],
  ['shares', 'Shared folders', FolderCog],
  ['users', 'Users & groups', Users, 'u'],
  ['network', 'Network', Network, 'n'],
  ['security', 'Security', ShieldCheck],
  ['packages', 'Packages', Package],
  ['control', 'Control panel', PanelsTopLeft, 'c'],
  ['system', 'System information', Server],
  ['preferences', 'Preferences', Settings],
]
function Brand() {
  return (
    <div className="brand">
      <img src="/harbor.svg" alt="" />
      Harbor
    </div>
  )
}
function Welcome({ session, onSession }: { session: Session; onSession: (s: Session) => void }) {
  const [error, setError] = useState(''),
    [busy, set] = useState(false)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    set(true)
    setError('')
    try {
      onSession(await api('login', Object.fromEntries(new FormData(e.currentTarget))))
    } catch (err) {
      setError((err as Error).message)
    } finally {
      set(false)
    }
  }
  return (
    <main className="welcome">
      <form className="card stack" onSubmit={submit}>
        <Brand />
        <div>
          <h1>Connect to your NAS</h1>
          <p>{session.url}</p>
        </div>
        <label>
          Username
          <input name="user" required autoComplete="username" autoFocus />
        </label>
        <label>
          Password
          <input name="password" type="password" required autoComplete="current-password" />
        </label>
        <label>
          Two-factor code (if enabled)
          <input name="otp" autoComplete="one-time-code" inputMode="numeric" />
        </label>
        {session.url.startsWith('http:') && <p className="danger">This DSM connection is unencrypted.</p>}
        {error && <ErrorBox error={error} />}
        <button className="btn primary" disabled={busy}>
          {busy ? 'Connecting…' : 'Sign in'}
          <ArrowRight />
        </button>
        <button type="button" className="btn" onClick={() => onSession({ ...session, mode: 'demo' })}>
          Explore demo
        </button>
      </form>
    </main>
  )
}
function Palette({ close }: { close: () => void }) {
  const { data, modal, prefs, setPrefs } = useApp()
  const [query, search] = useState(''),
    [current, select] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const items: [string, LucideIcon, string, () => void][] = [
    ...nav.map(([k, t, I]) => [t, I, 'Go to', () => go(k)] as [string, LucideIcon, string, () => void]),
    ['Customize overview', SlidersHorizontal, 'Action', () => modal('customize')],
    [
      'Switch to ' + (prefs.theme === 'Dark' ? 'light' : 'dark') + ' theme',
      Moon,
      'Action',
      () => setPrefs({ theme: prefs.theme === 'Dark' ? 'Light' : 'Dark' }),
    ],
    ['Keyboard shortcuts', Keyboard, 'Help', () => modal('keys')],
    ...panels.map(
      (p) =>
        [p.title, Settings, p.group, () => go('control', p.id)] as [string, LucideIcon, string, () => void],
    ),
    ...(data.shares || []).map(
      (s) =>
        [s.name, FolderClosed, 'Folder', () => go('files', '/' + s.name)] as [
          string,
          LucideIcon,
          string,
          () => void,
        ],
    ),
  ]
  const keywords = new Map(panels.map((p) => [p.title, p.edit.join(' ').replaceAll('_', ' ')]))
  const match = items.filter(([t, , cat]) =>
    query
      .toLowerCase()
      .trim()
      .split(/ +/)
      .every((s) => (t + ' ' + cat + ' ' + (keywords.get(t) ?? '')).toLowerCase().includes(s)),
  )
  useEffect(() => {
    list.current?.children[current]?.scrollIntoView({ block: 'nearest' })
  }, [current])
  function choose(i: number) {
    if (match[i]) {
      close()
      match[i][3]()
    }
  }
  return (
    <Dialog title="Jump to" close={close} wide>
      <div className="searchField">
        <Search />
        <input
          placeholder="Search pages, settings, folders and actions…"
          autoFocus
          value={query}
          onChange={(e) => {
            search(e.target.value)
            select(0)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') choose(current)
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              select((current + (e.key === 'ArrowDown' ? 1 : -1) + match.length) % (match.length || 1))
            }
          }}
        />
      </div>
      <div ref={list} className="results">
        {match.map(([name, Icon, group], i) => (
          <button key={group + name} className={i === current ? 'chosen' : ''} onClick={() => choose(i)}>
            <Icon />
            {name}
            <small>{group}</small>
          </button>
        ))}
      </div>
      {!match.length && <div className="empty">No matches found</div>}
      <div className="hint">↑ ↓ to navigate · Enter to select · Esc to close</div>
    </Dialog>
  )
}
function SettingsView() {
  const { prefs, setPrefs, modal } = useApp()
  return (
    <article className="card panel">
      <h2>Appearance</h2>
      <div className="setting">
        <b>Theme</b>
        <select
          aria-label="Theme"
          value={prefs.theme}
          onChange={(e) => setPrefs({ theme: e.target.value })}
        >
          {['Light', 'Dark', 'System'].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </div>
      <div className="setting">
        <b>Accent color</b>
        <select
          aria-label="Accent color"
          value={prefs.accent}
          onChange={(e) => setPrefs({ accent: e.target.value })}
        >
          {['Teal', 'Blue', 'Violet', 'Amber'].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </div>
      <div className="setting">
        <b>Compact layout</b>
        <Switch
          label="Compact layout"
          checked={prefs.compact}
          change={(compact) => setPrefs({ compact })}
        />
      </div>
      <div className="setting">
        <b>Resource refresh interval</b>
        <select
          aria-label="Refresh interval"
          value={prefs.interval}
          onChange={(e) => setPrefs({ interval: +e.target.value })}
        >
          {[5, 10, 30, 60].map((n) => (
            <option key={n} value={n}>
              {n} seconds
            </option>
          ))}
        </select>
      </div>
      <div className="setting">
        <b>Overview widgets</b>
        <button className="btn" onClick={() => modal('customize')}>
          Customize
        </button>
      </div>
      <button className="btn" onClick={() => setPrefs(defaults)}>
        Reset preferences
      </button>
    </article>
  )
}
function Popup({ type, close, logout }: { type: string; close: () => void; logout: () => void }) {
  const { data, session, prefs, setPrefs, modal } = useApp()
  if (type === 'search') return <Palette close={close} />
  if (type === 'account' || type === 'device')
    return (
      <Dialog
        title={type === 'device' ? data.system?.name || 'NAS' : session.user || 'Alex Morgan'}
        close={close}
      >
        <div className="results">
          {session.mode === 'demo' && (
            <p>Demo data is isolated from your NAS. Changes last until you reload.</p>
          )}
          <button
            onClick={() => {
              go('system')
              close()
            }}
          >
            <Server />
            System information
          </button>
          <button
            onClick={() => {
              go('preferences')
              close()
            }}
          >
            <Settings />
            Preferences
          </button>
          <button onClick={() => modal('keys')}>
            <Keyboard />
            Keyboard shortcuts
          </button>
          {session.url ? (
            <button onClick={logout}>
              <LogOut />
              {session.mode === 'live' ? 'Sign out' : 'Connect to NAS'}
            </button>
          ) : (
            <p>Set DSM_URL on the Harbor server to connect your NAS.</p>
          )}
        </div>
      </Dialog>
    )
  if (type === 'keys')
    return (
      <Dialog title="Keyboard shortcuts" close={close}>
        {[
          ['Command palette', shortcut + ' K'],
          ['Find a page', '/'],
          ['Show shortcuts', '?'],
          ['Toggle sidebar', '['],
          ['Close dialog', 'Esc'],
          ...nav.filter((n) => n[3]).map((n) => [n[1], 'G ' + n[3]?.toUpperCase()]),
        ].map(([n, k]) => (
          <div className="setting" key={n}>
            <b>{n}</b>
            <kbd>{k}</kbd>
          </div>
        ))}
      </Dialog>
    )
  if (type === 'notifications')
    return (
      <Dialog title="Notifications" close={close}>
        {data.logs?.slice(0, 5).map((l, i) => (
          <ActivityRow entry={l} key={i} />
        ))}
        {!data.logs?.length && <div className="empty">No recent events</div>}
        <footer>
          <button
            className="btn"
            onClick={() => {
              go('activity')
              close()
            }}
          >
            Open activity log
          </button>
        </footer>
      </Dialog>
    )
  const pin = type === 'pins',
    field = pin ? 'pins' : 'widgets'
  const active = prefs[field]
  const all = pin ? data.shares?.map((s) => s.name) || [] : widgets
  const entries = [...active.filter((n) => all.includes(n)), ...all.filter((n) => !active.includes(n))]
  function move(i: number, step: number) {
    const order = [...entries.filter((n) => active.includes(n))]
    ;[order[i], order[i + step]] = [order[i + step], order[i]]
    setPrefs({ [field]: order })
  }
  return (
    <Dialog title={pin ? 'Quick access' : 'Customize overview'} close={close}>
      <p>
        {pin
          ? 'Pin shared folders to your overview.'
          : 'Choose which widgets to show and arrange them in order.'}
      </p>
      {entries.map((n, i) => (
        <div className="setting" key={n}>
          <b>{n}</b>
          {active.includes(n) && (
            <div className="inline">
              <button
                className="icon"
                disabled={!i}
                aria-label={'Move ' + n + ' up'}
                onClick={() => move(i, -1)}
              >
                <ArrowUp />
              </button>
              <button
                className="icon"
                aria-label={'Move ' + n + ' down'}
                disabled={!active.includes(entries[i + 1])}
                onClick={() => move(i, 1)}
              >
                <ArrowDown />
              </button>
            </div>
          )}
          <Switch
            label={n}
            checked={active.includes(n)}
            change={(v) => {
              if (v || pin || active.length > 1)
                setPrefs({ [field]: v ? [...active, n] : active.filter((x) => x !== n) })
            }}
          />
        </div>
      ))}
      <footer>
        {!pin && (
          <button className="btn" onClick={() => setPrefs({ widgets })}>
            Reset layout
          </button>
        )}
        <button className="btn primary" onClick={close}>
          Done
        </button>
      </footer>
    </Dialog>
  )
}
function Console({ session, logout }: { session: Session; logout: () => void }) {
  const [{ page, part }, navigate] = useState(route)
  const [popup, modal] = useState(''),
    [menu, toggle] = useState(false),
    [toast, notice] = useState('')
  const key = 'harbor-prefs-' + (session.mode === 'live' ? session.url + '-' + session.user : 'demo')
  const [prefs, set] = useState<Pref>(() => {
    try {
      return { ...defaults, ...JSON.parse(localStorage.getItem(key) || '{}') }
    } catch {
      return defaults
    }
  })
  const setPrefs = (patch: Partial<Pref>) => set((p) => ({ ...p, ...patch }))
  const store = useStore(session, prefs.interval)
  const { data, errors, loading, refresh, last } = store
  const [seen, mark] = useState(0)
  const current = nav.find((x) => x[0] === page) || nav[0]
  const title = current[1]
  const demo = session.mode === 'demo'
  const user = demo ? 'Alex Morgan' : session.user
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(prefs))
    } catch {}
  }, [prefs])
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => notice(''), 3000)
    return () => clearTimeout(t)
  }, [toast])
  useEffect(() => {
    document.title = title + ' · Harbor'
  }, [title])
  useEffect(() => {
    const routeChange = () => {
      navigate(route())
      toggle(false)
      modal('')
      window.scrollTo(0, 0)
    }
    let g = 0
    function keyboard(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        if (!document.querySelector('dialog') || popup === 'search') modal(popup ? '' : 'search')
        return
      }
      if (e.key === 'Escape') toggle(false)
      if (
        document.querySelector('dialog') ||
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName)
      )
        return
      if (e.key === '/') {
        e.preventDefault()
        modal('search')
      }
      if (e.key === '?') modal('keys')
      if (e.key === '[')
        window.innerWidth <= 1060 ? toggle((open) => !open) : set((p) => ({ ...p, rail: !p.rail }))
      if (Date.now() - g < 1200) {
        const n = nav.find((n) => n[3] === e.key)
        if (n) go(n[0])
        g = 0
      }
      if (e.key === 'g') g = Date.now()
    }
    window.addEventListener('hashchange', routeChange)
    window.addEventListener('keydown', keyboard)
    return () => {
      window.removeEventListener('hashchange', routeChange)
      window.removeEventListener('keydown', keyboard)
    }
  }, [popup])
  function links(start: number, end: number) {
    return nav.slice(start, end).map(([k, t, I]) => (
      <a
        key={k}
        href={'#' + k}
        onClick={() => toggle(false)}
        title={t}
        aria-current={page === k ? 'page' : undefined}
      >
        <I />
        <span>{t}</span>
      </a>
    ))
  }
  return (
    <AppContext.Provider value={{ ...store, session, page, part, prefs, setPrefs, modal, notice }}>
      <div
        data-theme={prefs.theme}
        data-accent={prefs.accent}
        className={[
          'shell',
          prefs.rail ? 'rail' : '',
          prefs.compact ? 'compact' : '',
          menu ? 'menuOpen' : '',
        ].join(' ')}
      >
        {menu && <button className="scrim" onClick={() => toggle(false)} aria-label="Close navigation" />}
        <aside>
          <div className="brandRow">
            <Brand />
            <button
              aria-label="Toggle sidebar"
              className="icon"
              onClick={() => (window.innerWidth <= 1060 ? toggle(false) : setPrefs({ rail: !prefs.rail }))}
            >
              <PanelLeft />
            </button>
          </div>
          <button className="device" onClick={() => modal('device')}>
            <span className="nasIcon">
              <Server />
            </span>
            <div>
              <b>{data.system?.name || 'DiskStation'}</b>
              <small>
                <i className={errors.system ? 'offline' : ''} />
                {errors.system ? 'Unavailable' : data.system?.model || 'Connecting…'}
              </small>
            </div>
            <ChevronsUpDown />
          </button>
          <nav>
            <small>Workspace</small>
            {links(0, 5)}
            <small>Management</small>
            {links(5, 11)}
          </nav>
          <div className="asideFoot">
            <button onClick={() => modal('keys')} title="Keyboard shortcuts">
              <Keyboard />
              <span>Shortcuts</span>
              <kbd>?</kbd>
            </button>
            {links(12, 13)}
          </div>
        </aside>
        <div className="surface">
          <header className="top">
            <button className="icon mobile" aria-label="Open navigation" onClick={() => toggle(true)}>
              <Menu />
            </button>
            <button className="search" aria-label="Open command palette" onClick={() => modal('search')}>
              <Search />
              <span>Search or jump to…</span>
              <kbd>{shortcut} K</kbd>
            </button>
            <div className="spacer" />
            <button className="mode" onClick={() => modal('device')}>
              <i />
              {demo ? 'Demo mode' : 'Connected'}
            </button>
            <button
              className="bell icon"
              aria-label="Notifications"
              onClick={() => {
                mark(data.logs?.[0]?.time || 0)
                modal('notifications')
              }}
            >
              <Bell />
              {(data.logs?.[0]?.time || 0) > seen && <i />}
            </button>
            <button className="profile" onClick={() => modal('account')}>
              <span>
                {user
                  .split(' ')
                  .map((s) => s[0])
                  .join('')
                  .slice(0, 2)
                  .toUpperCase()}
              </span>
              <b>{user}</b>
              <ChevronDown />
            </button>
          </header>
          <main>
            <div className="pageHeading">
              <h1>{title}</h1>
              <div className="inline">
                {page === 'overview' && (
                  <span className="updated">
                    {demo ? '' : loading ? 'Refreshing…' : 'Updated ' + ago(last).toLowerCase()}
                  </span>
                )}
                <button
                  className="btn square"
                  title="Refresh"
                  aria-label="Refresh"
                  onClick={() => {
                    void refresh()
                    if (demo) notice('Demo refreshed')
                  }}
                >
                  <RefreshCw className={loading ? 'spin' : ''} />
                </button>
                {page === 'overview' && (
                  <button className="btn customize" onClick={() => modal('customize')}>
                    <SlidersHorizontal />
                    Customize
                  </button>
                )}
              </div>
            </div>
            {Object.keys(errors).some((k) => errors[k as keyof typeof errors]) && (
              <div className="banner">
                Some DSM data is unavailable.{' '}
                <button className="textLink" onClick={() => refresh()}>
                  Retry
                </button>
              </div>
            )}
            {current[0] === 'overview' ? (
              <Dashboard />
            ) : page === 'preferences' ? (
              <SettingsView />
            ) : page === 'files' ? (
              <Files />
            ) : page === 'control' ? (
              <ControlPanel />
            ) : (
              <Management key={page} />
            )}
          </main>
        </div>
        {popup && <Popup type={popup} key={popup} close={() => modal('')} logout={logout} />}
        {toast && (
          <div className="toast" role="status">
            <CheckCircle2 />
            {toast}
          </div>
        )}
      </div>
    </AppContext.Provider>
  )
}
function Root() {
  const [session, set] = useState<Session>(),
    [err, error] = useState('')
  function load() {
    api<Session>('session')
      .then(set)
      .catch((e) => error(e.message))
  }
  useEffect(() => {
    load()
    const expire = () => set((s) => s && { ...s, mode: 'login', user: '' })
    window.addEventListener('expired', expire)
    return () => window.removeEventListener('expired', expire)
  }, [])
  if (!session)
    return (
      <div className="welcome">
        <ErrorBox error={err} retry={load} />
      </div>
    )
  return session.mode === 'login' ? (
    <Welcome session={session} onSession={set} />
  ) : (
    <Console
      key={session.mode}
      session={session}
      logout={async () => {
        if (session.mode === 'live') await api('logout')
        go('overview')
        set({ ...session, mode: 'login', user: '' })
      }}
    />
  )
}
createRoot(document.getElementById('root')!).render(<Root />)

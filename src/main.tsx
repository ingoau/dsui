import { appDestination } from './appRuntime'
import Jobs, { Notifications } from './Jobs'
import { PublicShare } from './PublicShare'
import { lazy, Suspense, useState, useEffect, useRef, type FormEvent } from 'react'
import { Command } from 'cmdk'
import { Dialog as Modal } from '@base-ui/react/dialog'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter/index.css'
import './style.css'
import './stone.css'
import { nav, isAdmin, adminPage, destination } from './navigation'
import { Brand, Sidebar, Transfers, SidebarEditor, PinLink } from './Sidebar'
import { clearTransfers } from './fileTransfers'
import { adminPanels } from './AdminFields'
import {
  X,
  Boxes,
  Keyboard,
  FolderClosed,
  Settings,
  SlidersHorizontal,
  Search,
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
import { api, go, route, shortcut } from './format'
import {
  AppContext,
  defaults,
  Choice,
  DSMlink,
  Dialog,
  ErrorBox,
  Switch,
  useApp,
  widgets,
  type Pref,
} from './ui'
import { Dashboard } from './Dashboard'
import { QueryClientProvider } from '@tanstack/react-query'
import { createClient, useStore } from './store'

const Files = lazy(() => import('./Files').then((m) => ({ default: m.Files })))
const Management = lazy(() => import('./Management').then((m) => ({ default: m.Management })))
const ControlPanel = lazy(() => import('./Management').then((m) => ({ default: m.ControlPanel })))
const SettingsNav = lazy(() => import('./Management').then((m) => ({ default: m.SettingsNav })))

const Monitor = lazy(() => import('./Monitor').then((m) => ({ default: m.Monitor })))
const Apps = lazy(() => import('./Apps'))
const Storage = lazy(() => import('./Storage'))
const Protection = lazy(() => import('./Protection'))
const ResourceHistory = lazy(() => import('./ResourceHistory'))
const allPanels = [...panels, ...adminPanels]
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
  const { data, modal, prefs, setPrefs, session } = useApp()
  const [phrase, query] = useState('')
  const findFiles = () => {
    close()
    go('files', '?q=' + phrase.trim())
  }
  const canSearch =
    phrase.trim() && (session.mode === 'demo' || session.apis?.includes('SYNO.FileStation.Search'))
  const items: [string, LucideIcon, string, () => void][] = [
    ...nav
      .filter(([k]) => !k.startsWith('control/') && (isAdmin(session) || !adminPage(k)))
      .map(
        ([k, t, I]) =>
          [
            t,
            I,
            'Go to',
            () => {
              location.hash = destination(k)
            },
          ] as [string, LucideIcon, string, () => void],
      ),
    ['Customize overview', SlidersHorizontal, 'Action', () => modal('customize')],
    [
      'Switch to ' + (prefs.theme === 'Dark' ? 'light' : 'dark') + ' theme',
      Moon,
      'Action',
      () => setPrefs({ theme: prefs.theme === 'Dark' ? 'Light' : 'Dark' }),
    ],
    ['Keyboard shortcuts', Keyboard, 'Help', () => modal('keys')],
    ['Customize sidebar', SlidersHorizontal, 'Action', () => modal('sidebar')],
    ['Transfers', ArrowDown, 'Action', () => modal('transfers')],
    ...(isAdmin(session) ? data.packages || [] : []).map(
      (p) =>
        [
          p.name,
          Boxes,
          'App',
          () => {
            location.hash = destination(appDestination('apps/' + p.id, session, data))
          },
        ] as [string, LucideIcon, string, () => void],
    ),
    ...(session.apps ?? [])
      .filter((a) => !isAdmin(session) || !data.packages?.some((p) => p.launch === a.launch || p.id === a.id))
      .map(
        (a) =>
          [
            a.title,
            Boxes,
            'App',
            () => {
              location.hash = destination(appDestination('apps/' + a.id, session, data))
            },
          ] as [string, LucideIcon, string, () => void],
      ),
    ...(isAdmin(session) ? allPanels : []).map(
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
  return (
    <Dialog title="Command palette" close={close} wide palette>
      <Command
        label="Search pages, settings, folders and actions"
        className="palette"
        loop
        filter={(_, search, terms) => {
          const text = terms?.join(' ').toLowerCase() ?? ''
          return Number(
            search
              .trim()
              .toLowerCase()
              .split(/\s+/)
              .every((word) => text.includes(word)),
          )
        }}
      >
        <div className="searchField">
          <Search />
          <Command.Input
            value={phrase}
            onValueChange={query}
            placeholder="Search DSUI…"
            onKeyDown={(e) => {
              if (canSearch && e.key === 'Enter' && (e.shiftKey || !document.querySelector('[cmdk-item]'))) {
                e.preventDefault()
                e.stopPropagation()
                findFiles()
              }
            }}
          />
          <Modal.Close
            className="icon"
            aria-label="Close"
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.stopPropagation()
            }}
          >
            <X />
          </Modal.Close>
        </div>
        <Command.List label="Commands">
          <Command.Empty className="empty">No matches found</Command.Empty>
          {items.map(([name, Icon, group, choose], i) => (
            <Command.Item
              key={group + ':' + name + ':' + i}
              value={group + ':' + name + ':' + i}
              keywords={[name, group, keywords.get(name) ?? '']}
              onSelect={() => {
                close()
                choose()
              }}
            >
              <Icon />
              {name}
              <small>{group}</small>
            </Command.Item>
          ))}
        </Command.List>
        {canSearch && (
          <button className="sidebarAction" onClick={findFiles}>
            <Search />
            Search files for “{phrase.trim().slice(0, 50)}”<kbd>⇧ Enter</kbd>
          </button>
        )}
        <div className="hint">↑ ↓ to navigate · Enter to select · Esc to close</div>
      </Command>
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
        <Choice
          label="Theme"
          value={prefs.theme}
          change={(theme) => setPrefs({ theme })}
          options={['Light', 'Dark', 'System']}
        />
      </div>
      <div className="setting">
        <b>Accent color</b>
        <Choice
          label="Accent color"
          value={prefs.accent}
          change={(accent) => setPrefs({ accent })}
          options={['Orange', 'Teal', 'Blue', 'Violet', 'Amber']}
        />
      </div>
      <div className="setting">
        <b>Compact layout</b>
        <Switch label="Compact layout" checked={prefs.compact} change={(compact) => setPrefs({ compact })} />
      </div>
      <div className="setting">
        <b>Resource refresh interval</b>
        <Choice
          label="Refresh interval"
          value={String(prefs.interval)}
          change={(v) => setPrefs({ interval: Number(v) })}
          options={[5, 10, 30, 60].map((n) => [String(n), n + ' seconds'])}
        />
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
  if (type === 'sidebar' || type === 'addpin') return <SidebarEditor add={type === 'addpin'} close={close} />
  if (type === 'transfers') return <Transfers close={close} />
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
            <p>Set DSM_URL on the DSUI server to connect your NAS.</p>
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
  if (type === 'notifications') return <Notifications close={close} />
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
function SessionConsole(props: { session: Session; logout: () => void }) {
  // Never share cached DSM responses between logins, or with the demo.
  const [client] = useState(createClient)
  useEffect(
    () => () => {
      client.clear()
      clearTransfers()
    },
    [client],
  )
  return (
    <QueryClientProvider client={client}>
      <Console {...props} />
    </QueryClientProvider>
  )
}

function Console({ session, logout }: { session: Session; logout: () => void }) {
  const shell = useRef<HTMLDivElement>(null)
  const [{ page, part }, navigate] = useState(route)
  const [popup, modal] = useState(''),
    [menu, toggle] = useState(false),
    [toast, notice] = useState('')
  const key = 'dsui-prefs-' + (session.mode === 'live' ? session.url + '-' + session.user : 'demo')
  const [prefs, set] = useState<Pref>(() => {
    try {
      return { ...defaults, ...JSON.parse(localStorage.getItem(key) || '{}') }
    } catch {
      return defaults
    }
  })
  const setPrefs = (patch: Partial<Pref>) => set((p) => ({ ...p, ...patch }))
  const store = useStore(session, prefs.interval)
  const { errors, loading, refresh } = store
  const [seen, mark] = useState(0)
  const current = nav.find((x) => x[0] === page + '/' + part) || nav.find((x) => x[0] === page) || nav[0]
  const denied = !isAdmin(session) && adminPage(page)
  const control = page === 'control' && !denied
  const panel = control ? allPanels.find((p) => p.id === part) : undefined
  const title = panel?.title ?? current[1]
  const [back, setBack] = useState('#overview')
  const [filter, setFilter] = useState('')
  const [mobile, setMobile] = useState(() => window.matchMedia('(max-width: 1060px)').matches)
  const [hideSettings, setHideSettings] = useState(false)
  useEffect(() => {
    const media = window.matchMedia('(max-width: 1060px)')
    function resize() {
      setMobile(media.matches)
      toggle(false)
      setHideSettings(false)
    }
    media.addEventListener('change', resize)
    return () => media.removeEventListener('change', resize)
  }, [])
  const demo = session.mode === 'demo'
  const [dark, appearance] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches)
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)')
    const update = () => appearance(mq.matches)
    mq.addEventListener('change', update)
    return () => mq.removeEventListener('change', update)
  }, [])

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
    document.title = title + ' · DSUI'
  }, [title])
  useEffect(() => {
    const routeChange = (event: HashChangeEvent) => {
      const next = route()
      const previous = new URL(event.oldURL).hash
      if (next.page === 'control' && previous.split('/')[0] !== '#control') {
        setBack(previous || '#overview')
      }
      setFilter('')
      setHideSettings(false)
      navigate(next)
      toggle(false)
      modal('')
      window.scrollTo(0, 0)
    }
    let g = 0
    function keyboard(e: KeyboardEvent) {
      // A closed Base UI select may retain a hidden listbox for typeahead.
      const overlay = document.querySelector('[role="dialog"], [aria-haspopup][aria-expanded="true"]')
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        if (!overlay || popup === 'search') modal(popup ? '' : 'search')
        return
      }
      if (e.key === '[' && menu && !(e.target instanceof HTMLInputElement)) toggle(false)
      if (
        overlay ||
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
        mobile
          ? toggle(true)
          : control
            ? setHideSettings((hidden) => !hidden)
            : set((p) => ({ ...p, rail: !p.rail }))
      if (Date.now() - g < 1200) {
        const n = nav.find((n) => n[3] === e.key && (isAdmin(session) || !adminPage(n[0])))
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
  }, [popup, menu, mobile, control])
  const search = { filter, setFilter }
  const sidebar = (
    <Sidebar
      mobile={mobile}
      close={() => toggle(false)}
      seen={() => mark(Date.now())}
      lastSeen={seen}
      control={
        control ? (
          <Suspense fallback={<ErrorBox />}>
            <SettingsNav
              back={back}
              close={() => {
                toggle(false)
                setFilter('')
              }}
              {...search}
            />
          </Suspense>
        ) : null
      }
    />
  )
  const opener = (
    <button
      className="icon mobile"
      aria-label="Open navigation"
      aria-expanded={menu}
      onClick={() => (mobile ? toggle(true) : setHideSettings(false))}
    >
      <Menu />
    </button>
  )
  return (
    <AppContext.Provider value={{ ...store, shell, session, page, part, prefs, setPrefs, modal, notice }}>
      <div
        ref={shell}
        data-theme={prefs.theme}
        data-mode={prefs.theme === 'Dark' || (prefs.theme === 'System' && dark) ? 'dark' : 'light'}
        data-accent={prefs.accent}
        className={[
          'shell',
          control ? 'settings' : prefs.rail ? 'rail' : '',
          prefs.compact ? 'compact' : '',
          hideSettings ? 'hideSettings' : '',
        ].join(' ')}
      >
        {mobile ? (
          <Modal.Root open={menu} onOpenChange={toggle}>
            <Modal.Portal container={shell}>
              <Modal.Backdrop className="backdrop" />
              <Modal.Popup className="drawer" aria-label={control ? 'Control panel' : 'Main navigation'}>
                {sidebar}
              </Modal.Popup>
            </Modal.Portal>
          </Modal.Root>
        ) : (
          !hideSettings && sidebar
        )}
        <div className="surface">
          <main>
            {panel ? (
              <div className="toolRow panelTools">
                {opener}
                <PinLink label={panel.title} id={'control/' + panel.id} />
              </div>
            ) : (
              <div className="pageHeading">
                <div className="inline">
                  {opener}
                  <h1>{denied ? 'Access restricted' : title}</h1>
                </div>
                <div className="inline">
                  {mobile && (
                    <button
                      className="icon"
                      onClick={() => modal('search')}
                      aria-label="Open command palette"
                    >
                      <Search />
                    </button>
                  )}
                  {control && <DSMlink label="DSM Control Panel" />}
                  {!denied && page === 'activity' && (
                    <a className="btn" href="#monitor/logs">
                      All logs
                    </a>
                  )}
                  {page === 'resources' && (
                    <>
                      <a className="btn" href="#history">
                        History
                      </a>
                      {isAdmin(session) && (
                        <a className="btn" href="#monitor/processes">
                          Processes
                        </a>
                      )}
                    </>
                  )}
                  {!denied && page !== 'overview' && page !== 'files' && (
                    <PinLink id={page + (part ? '/' + part : '')} label={title} />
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
                    <button
                      className="btn customize"
                      title="Customize overview"
                      aria-label="Customize overview"
                      onClick={() => modal('customize')}
                    >
                      <SlidersHorizontal />
                      <span>Customize</span>
                    </button>
                  )}
                </div>
              </div>
            )}
            {Object.keys(errors).some((k) => errors[k as keyof typeof errors]) && (
              <div className="banner">
                Some DSM data is unavailable.{' '}
                <button className="textLink" onClick={() => refresh()}>
                  Retry
                </button>
              </div>
            )}
            <Suspense fallback={<ErrorBox />}>
              {denied ? (
                <div className="empty">
                  Administrator privileges required. <a href="#overview">Go to Overview</a>
                </div>
              ) : page === 'jobs' ? (
                <Jobs />
              ) : page === 'monitor' ? (
                <Monitor />
              ) : page === 'packages' || page === 'apps' ? (
                <Apps />
              ) : page === 'storage' ? (
                <Storage />
              ) : page === 'protection' ? (
                <Protection />
              ) : page === 'history' ? (
                <ResourceHistory />
              ) : current[0] === 'overview' ? (
                <Dashboard />
              ) : page === 'preferences' ? (
                <SettingsView />
              ) : page === 'files' ? (
                <Files />
              ) : page === 'control' ? (
                <ControlPanel search={search} />
              ) : (
                <Management key={page} />
              )}
            </Suspense>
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
    <SessionConsole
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
function Entry() {
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    const update = () => setHash(location.hash)
    window.addEventListener('hashchange', update)
    return () => window.removeEventListener('hashchange', update)
  }, [])
  return hash.startsWith('#public/') ? <PublicShare key={hash} /> : <Root />
}
createRoot(document.getElementById('root')!).render(<Entry />)

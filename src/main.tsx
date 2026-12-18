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
import './workspace.css'
import { nav, isAdmin, adminPage, destination } from './navigation'
import { Brand, Sidebar, Transfers, PinLink } from './Sidebar'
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
  ArrowUp,
  ArrowDown,
  CheckCircle2,
  Moon,
  ArrowRight,
  type LucideIcon,
} from 'lucide-react'
import { packageFingerprint, type Session } from '../server/model.ts'
import { panels } from '../server/settings.ts'
import { api, go, route, shortcut } from './format'
import {
  AppContext,
  defaults,
  Choice,
  DSMlink,
  Dialog,
  ErrorBox,
  Skeleton,
  Switch,
  useApp,
  widgets,
  type Pref,
} from './ui'
import { Dashboard } from './Dashboard'
import { QueryClientProvider } from '@tanstack/react-query'
import { createClient, useStore } from './store'

import { Files } from './Files'
import { Management, ControlPanel, SettingsNav } from './Management'

import { Monitor } from './Monitor'
const Sharing = lazy(() => import('./Sharing'))
const Resources = lazy(() => import('./Resources'))
const Apps = lazy(() => import('./Apps'))
const Storage = lazy(() => import('./Storage'))
const Protection = lazy(() => import('./Protection'))
const ResourceHistory = lazy(() => import('./ResourceHistory'))
const allPanels = [...panels, ...adminPanels]
function Welcome({ session, onSession }: { session: Session; onSession: (s: Session) => void }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [user, setUser] = useState('')
  const [challenge, setChallenge] = useState<{ user: string; password: string }>()
  const code = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!challenge) return
    const timeout = window.setTimeout(() => {
      setChallenge(undefined)
      setError('Verification expired. Sign in again.')
    }, 300000)
    return () => clearTimeout(timeout)
  }, [challenge])
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const form = new FormData(e.currentTarget)
    const credentials = challenge || { user: user.trim(), password: String(form.get('password')) }
    setBusy(true)
    setError('')
    try {
      const result = await api<Session>(
        'login',
        challenge ? { ...credentials, otp: String(form.get('otp')).replace(/\s/g, '') } : credentials,
      )
      onSession(result)
    } catch (err) {
      const failure = err as Error & { code?: number }
      if (failure.code === 403 || failure.code === 404) {
        setChallenge(credentials)
        if (failure.code === 404) setError('That code was not accepted. Try a new code.')
        code.current?.select()
      } else {
        if (failure.code === 400) setChallenge(undefined)
        setError(failure.message)
      }
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="welcome">
      <form className="card stack" onSubmit={submit} key={challenge ? 'verify' : 'sign-in'}>
        <Brand />
        {challenge ? (
          <>
            <div>
              <h1>Two-factor authentication</h1>
              <p>
                Enter the code from your authenticator for <b>{challenge.user}</b>.
              </p>
            </div>
            <label>
              Verification code
              <input
                ref={code}
                className="otp"
                name="otp"
                required
                autoFocus
                autoComplete="one-time-code"
                inputMode="numeric"
                readOnly={busy}
              />
            </label>
          </>
        ) : (
          <>
            <div>
              <h1>Connect to your NAS</h1>
              <p>{session.url}</p>
            </div>
            <label>
              Username
              <input
                name="user"
                required
                autoComplete="username"
                autoFocus
                value={user}
                onChange={(e) => setUser(e.target.value)}
                readOnly={busy}
              />
            </label>
            <label>
              Password
              <input
                name="password"
                type="password"
                required
                autoComplete="current-password"
                readOnly={busy}
              />
            </label>
          </>
        )}
        {(session.insecure ?? session.url.startsWith('http:')) && (
          <p className="danger">This DSM connection is unencrypted.</p>
        )}
        {error && <ErrorBox error={error} />}
        <button className="btn primary" disabled={busy}>
          {challenge ? (busy ? 'Verifying…' : 'Verify') : busy ? 'Connecting…' : 'Sign in'}
          <ArrowRight />
        </button>
        {challenge ? (
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => {
              setChallenge(undefined)
              setError('')
            }}
          >
            Back to sign in
          </button>
        ) : (
          <button
            type="button"
            disabled={busy}
            className="btn"
            onClick={() => onSession({ mode: 'demo', user: '', url: session.url, admin: true })}
          >
            Explore demo
          </button>
        )}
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
function Popup({ type, close }: { type: string; close: () => void }) {
  const { prefs, setPrefs } = useApp()

  if (type === 'transfers') return <Transfers close={close} />
  if (type === 'search') return <Palette close={close} />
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
  const active = prefs.widgets
  const all = widgets
  const entries = [...active.filter((n) => all.includes(n)), ...all.filter((n) => !active.includes(n))]
  function move(i: number, step: number) {
    const order = [...entries.filter((n) => active.includes(n))]
    ;[order[i], order[i + step]] = [order[i + step], order[i]]
    setPrefs({ widgets: order })
  }
  return (
    <Dialog title="Customize overview" close={close}>
      <p>Choose which widgets to show and arrange them in order.</p>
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
              if (v || active.length > 1)
                setPrefs({ widgets: v ? [...active, n] : active.filter((x) => x !== n) })
            }}
          />
        </div>
      ))}
      <footer>
        <button className="btn" onClick={() => setPrefs({ widgets })}>
          Reset layout
        </button>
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

function Console({ session: initial, logout }: { session: Session; logout: () => void }) {
  const [session, updateSession] = useState(initial)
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
  const inventory = store.data.packages ? packageFingerprint(store.data.packages) : undefined
  const lastInventory = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (session.mode !== 'live' || inventory === undefined) return
    const previous = lastInventory.current
    lastInventory.current = inventory
    if (previous === undefined || previous === inventory) return
    const controller = new AbortController()
    void api<Session>('session', {}, controller.signal)
      .then((next) => {
        if (next.mode === 'live' && next.user === session.user) updateSession(next)
        else window.dispatchEvent(new Event('expired'))
      })
      .catch(() => {})
    return () => controller.abort()
  }, [inventory, session.mode, session.user])
  const sidebarEditor = popup === 'sidebar' || popup === 'addpin' ? popup : undefined
  const showDrawer = menu || !!sidebarEditor
  const tool = page !== 'overview'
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
      if (e.key === 'Escape' && sidebarEditor && !document.querySelector('[role="dialog"]')) {
        modal('')
        return
      }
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
      logout={logout}
      mobile={mobile}
      close={() => toggle(false)}
      seen={() => setPrefs({ notificationsSeen: Date.now() })}
      lastSeen={prefs.notificationsSeen}
      control={
        control && !sidebarEditor ? (
          <SettingsNav
            back={back}
            close={() => {
              toggle(false)
              setFilter('')
            }}
            {...search}
          />
        ) : null
      }
    />
  )
  const opener = (
    <button
      className="icon mobile"
      aria-label="Open navigation"
      aria-expanded={showDrawer}
      onClick={() => (mobile ? toggle(true) : setHideSettings(false))}
    >
      <Menu />
    </button>
  )
  return (
    <AppContext.Provider
      value={{ ...store, shell, session, page, part, prefs, setPrefs, modal, notice, sidebarEditor }}
    >
      <div
        ref={shell}
        data-theme={prefs.theme}
        data-mode={prefs.theme === 'Dark' || (prefs.theme === 'System' && dark) ? 'dark' : 'light'}
        data-accent={prefs.accent}
        className={[
          'shell',
          !sidebarEditor ? (control ? 'settings' : prefs.rail ? 'rail' : '') : '',
          tool ? 'workspace' : '',
          sidebarEditor ? 'editingSidebar' : '',
          prefs.compact ? 'compact' : '',
          hideSettings && !sidebarEditor ? 'hideSettings' : '',
        ].join(' ')}
      >
        {mobile ? (
          <Modal.Root
            open={showDrawer}
            onOpenChange={(open) => {
              toggle(open)
              if (!open && sidebarEditor) modal('')
            }}
          >
            <Modal.Portal container={shell}>
              <Modal.Backdrop className="backdrop" />
              <Modal.Popup className="drawer" aria-label={control ? 'Control panel' : 'Main navigation'}>
                {sidebar}
              </Modal.Popup>
            </Modal.Portal>
          </Modal.Root>
        ) : (
          (!hideSettings || sidebarEditor) && sidebar
        )}
        <div className="surface">
          <main data-page={page}>
            {!panel && page !== 'files' && (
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
                    <a className="btn" href="#history">
                      History
                    </a>
                  )}
                  {!denied && page !== 'overview' && (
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
              ) : page === 'resources' ? (
                <Resources />
              ) : page === 'sharing' ? (
                <Sharing />
              ) : page === 'files' ? (
                <Files
                  opener={opener}
                  tools={
                    <>
                      {mobile && (
                        <button
                          className="icon"
                          onClick={() => modal('search')}
                          aria-label="Open command palette"
                        >
                          <Search />
                        </button>
                      )}
                      <button
                        className="icon"
                        aria-label="Refresh"
                        title="Refresh"
                        onClick={() => void refresh()}
                      >
                        <RefreshCw className={loading ? 'spin' : ''} />
                      </button>
                    </>
                  }
                />
              ) : page === 'control' ? (
                <ControlPanel search={search} opener={opener} />
              ) : (
                <Management key={page} />
              )}
            </Suspense>
          </main>
        </div>
        {popup && !sidebarEditor && <Popup type={popup} key={popup} close={() => modal('')} />}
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
        {err ? (
          <ErrorBox error={err} retry={load} />
        ) : (
          <div className="boot">
            <Brand />
            <Skeleton variant="line" />
          </div>
        )}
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

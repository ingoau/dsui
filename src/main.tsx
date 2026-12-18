import { appDestination } from './appRuntime'
import Jobs, { Notifications } from './Jobs'
import { PublicShare } from './PublicShare'
import { lazy, Suspense, useState, useEffect, useRef, type FormEvent, type ReactNode } from 'react'
import { Command } from 'cmdk'
import { Dialog as Modal } from '@base-ui/react/dialog'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter/index.css'
import './style.css'
import './stone.css'
import './workspace.css'
import { nav, isAdmin, adminPage, destination, appPages } from './navigation'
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
  Sun,
  Bell,
  ArrowDownUp,
  PanelLeft,
  ArrowRight,
  ArrowLeft,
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
type PaletteItem = {
  name: string
  icon: LucideIcon
  meta?: string
  keys?: string
  terms?: string
  run: () => void
}
// Exact and prefix matches on the visible name rank above matches that only
// hit a group name or a setting field, so "smb" puts SMB before Bonjour.
function rank(search: string, terms: string[] = []) {
  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return 1
  const name = (terms[0] ?? '').toLowerCase()
  const text = terms.join(' ').toLowerCase()
  if (!words.every((word) => text.includes(word))) return 0
  const phrase = words.join(' ')
  if (name === phrase) return 1
  if (name.startsWith(phrase)) return 0.9
  if (name.split(/[\s&/-]+/).some((part) => part.startsWith(words[0]))) return 0.75
  if (words.every((word) => name.includes(word))) return 0.6
  return 0.3
}
function Palette({ close }: { close: () => void }) {
  const { data, modal, setPrefs, session, shell } = useApp()
  const [phrase, query] = useState('')
  const list = useRef<HTMLDivElement>(null)
  // The best match is selected after each keystroke; show it with its group heading.
  useEffect(() => {
    const frame = requestAnimationFrame(() => list.current?.scrollTo({ top: 0 }))
    return () => cancelAnimationFrame(frame)
  }, [phrase])
  const findFiles = () => {
    close()
    go('files', '?q=' + phrase.trim())
  }
  const canSearch =
    phrase.trim() && (session.mode === 'demo' || session.apis?.includes('SYNO.FileStation.Search'))
  const admin = isAdmin(session)
  const dark = shell.current?.dataset.mode === 'dark'
  const open = (hash: string) => () => {
    location.hash = destination(hash)
  }
  const groups: [string, PaletteItem[]][] = [
    [
      'Pages',
      nav
        .filter(([k]) => !k.startsWith('control/') && (admin || !adminPage(k)))
        .map(([k, name, icon, key]) => ({
          name,
          icon,
          keys: key ? 'G ' + key.toUpperCase() : undefined,
          run: open(k),
        })),
    ],
    [
      'Actions',
      [
        {
          name: 'Switch to ' + (dark ? 'light' : 'dark') + ' theme',
          icon: dark ? Sun : Moon,
          terms: 'dark light mode appearance colour color',
          run: () => setPrefs({ theme: dark ? 'Light' : 'Dark' }),
        },
        {
          name: 'Customize overview',
          icon: SlidersHorizontal,
          terms: 'dashboard widgets',
          run: () => modal('customize'),
        },
        {
          name: 'Customize sidebar',
          icon: PanelLeft,
          terms: 'navigation pins edit',
          run: () => modal('sidebar'),
        },
        {
          name: 'Show transfers',
          icon: ArrowDownUp,
          terms: 'uploads downloads',
          run: () => modal('transfers'),
        },
        {
          name: 'Show notifications',
          icon: Bell,
          terms: 'alerts',
          run: () => {
            setPrefs({ notificationsSeen: Date.now() })
            modal('notifications')
          },
        },
        { name: 'Keyboard shortcuts', icon: Keyboard, keys: '?', run: () => modal('keys') },
      ],
    ],
    [
      'Applications',
      [
        ...(admin ? data.packages || [] : []).map((p) => ({
          name: p.name,
          icon: Boxes,
          run: open(appDestination('apps/' + p.id, session, data)),
        })),
        ...(session.apps ?? [])
          .filter((a) => !admin || !data.packages?.some((p) => p.launch === a.launch || p.id === a.id))
          .map((a) => ({
            name: a.title,
            icon: Boxes,
            run: open(appDestination('apps/' + a.id, session, data)),
          })),
      ],
    ],
    [
      'Settings',
      (admin ? allPanels : []).map((p) => ({
        name: p.title,
        icon: Settings,
        meta: p.group,
        run: () => go('control', p.id),
      })),
    ],
    [
      'Shared folders',
      (data.shares || []).map((s) => ({
        name: s.name,
        icon: FolderClosed,
        run: () => go('files', '/' + s.name),
      })),
    ],
  ]
  const keywords = new Map(panels.map((p) => [p.title, p.edit.join(' ').replaceAll('_', ' ')]))
  return (
    <Dialog title="Command palette" close={close} wide palette>
      <Command
        label="Search pages, settings, folders and actions"
        className="palette"
        loop
        filter={(_, search, terms) => rank(search, terms)}
      >
        <div className="searchField">
          <Search />
          <Command.Input
            value={phrase}
            onValueChange={query}
            placeholder="Search pages, settings, apps and folders…"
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
        <Command.List label="Commands" ref={list}>
          <Command.Empty className="empty">
            No pages, settings or folders match “{phrase.trim().slice(0, 50)}”
          </Command.Empty>
          {groups.map(([heading, items]) =>
            items.length ? (
              <Command.Group key={heading} heading={heading}>
                {items.map(({ name, icon: Icon, meta, keys, terms, run }, i) => (
                  <Command.Item
                    key={heading + ':' + name + ':' + i}
                    value={heading + ':' + name + ':' + i}
                    keywords={[name, meta ?? '', heading, terms ?? keywords.get(name) ?? '']}
                    onSelect={() => {
                      close()
                      run()
                    }}
                  >
                    <Icon />
                    <span>{name}</span>
                    {keys ? <kbd>{keys}</kbd> : meta && <small>{meta}</small>}
                  </Command.Item>
                ))}
              </Command.Group>
            ) : null,
          )}
        </Command.List>
        {canSearch && (
          <button className="sidebarAction" onClick={findFiles}>
            <Search />
            Search files for “{phrase.trim().slice(0, 50)}”<kbd>Shift Enter</kbd>
          </button>
        )}
        <div className="hint">
          <span>
            <kbd>↑</kbd> <kbd>↓</kbd> to move
          </span>
          <span>
            <kbd>Enter</kbd> to open
          </span>
          <span>
            <kbd>Esc</kbd> to close
          </span>
        </div>
      </Command>
    </Dialog>
  )
}
function SettingsView() {
  const { prefs, setPrefs, modal, notice } = useApp()
  const [resetting, setResetting] = useState(false)
  const row = (label: string, hint: string, control: ReactNode) => (
    <div className="setting">
      <div className="settingText">
        <b>{label}</b>
        <small>{hint}</small>
      </div>
      {control}
    </div>
  )
  return (
    <div className="settingsPage">
      <div className="settingsForm">
        <section className="settingsGroup">
          <h2>Appearance</h2>
          {row(
            'Theme',
            'System follows your device’s light or dark setting.',
            <Choice
              label="Theme"
              value={prefs.theme}
              change={(theme) => setPrefs({ theme })}
              options={['Light', 'Dark', 'System']}
            />,
          )}
          {row(
            'Accent color',
            'Used for highlights, selections and charts.',
            <Choice
              label="Accent color"
              value={prefs.accent}
              change={(accent) => setPrefs({ accent })}
              options={['Orange', 'Teal', 'Blue', 'Violet', 'Amber']}
            />,
          )}
          {row(
            'Compact layout',
            'Tighter rows and spacing to fit more on screen.',
            <Switch
              label="Compact layout"
              checked={prefs.compact}
              change={(compact) => setPrefs({ compact })}
            />,
          )}
        </section>
        <section className="settingsGroup">
          <h2>Overview</h2>
          {row(
            'Refresh interval',
            'How often live resource and traffic figures update.',
            <Choice
              label="Refresh interval"
              value={String(prefs.interval)}
              change={(v) => setPrefs({ interval: Number(v) })}
              options={[5, 10, 30, 60].map((n) => [String(n), 'Every ' + n + ' seconds'])}
            />,
          )}
          {row(
            'Widgets',
            'Choose and order the sections on the Overview page.',
            <button className="btn" onClick={() => modal('customize')}>
              Customize
            </button>,
          )}
        </section>
        <section className="settingsGroup">
          <h2>Reset</h2>
          {row(
            'Restore defaults',
            'Resets theme, layout, list views, sidebar pins and Overview widgets in this browser.',
            resetting ? (
              <div className="inline resetConfirm">
                <button className="btn" onClick={() => setResetting(false)}>
                  Cancel
                </button>
                <button
                  className="btn destructive"
                  onClick={() => {
                    // Keep read notifications read.
                    setPrefs({ ...defaults, notificationsSeen: prefs.notificationsSeen })
                    setResetting(false)
                    notice('Preferences reset')
                  }}
                >
                  Reset preferences
                </button>
              </div>
            ) : (
              <button className="btn" onClick={() => setResetting(true)}>
                Reset preferences…
              </button>
            ),
          )}
        </section>
      </div>
    </div>
  )
}
// Saved preferences keep the original widget keys; show the headings used on the page.
const widgetLabels: Record<string, [string, string]> = {
  Storage: ['Capacity', 'Used and total space across volumes'],
  'Network traffic': ['Traffic', 'Live download and upload speed'],
  'System resources': ['System', 'CPU, memory, temperature, drives and uptime'],
  'Shared folders': ['Shared folders', 'Your shared folders and their size'],
  'System health': ['System health', 'Model, DSM version and drive status'],
  'Recent activity': ['Recent activity', 'Latest events from the system log'],
  'Quick access': ['Quick access', 'Shortcuts to pinned folders'],
}
function Popup({ type, close, anchored }: { type: string; close: () => void; anchored: boolean }) {
  const { prefs, setPrefs } = useApp()

  // On desktop the sidebar footer shows these as popovers next to their buttons.
  if (anchored && (type === 'transfers' || type === 'notifications')) return null
  if (type === 'transfers') return <Transfers close={close} />
  if (type === 'search') return <Palette close={close} />
  if (type === 'keys') {
    const general: [string, string[][]][] = [
      ['Search and commands', [[shortcut, 'K'], ['/']]],
      ['Show or hide the sidebar', [['[']]],
      ['Show keyboard shortcuts', [['?']]],
      ['Close a dialog or menu', [['Esc']]],
    ]
    const pages = nav
      .filter((n) => n[3])
      .map((n): [string, string[][]] => [n[1], [['G', n[3]!.toUpperCase()]]])
    return (
      <Dialog title="Keyboard shortcuts" close={close}>
        {(
          [
            ['General', general],
            ['Go to a page — press G, then the letter', pages],
          ] as const
        ).map(([heading, rows]) => (
          <section className="shortcuts" key={heading}>
            <h3>{heading}</h3>
            <dl>
              {rows.map(([name, combos]) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>
                    {combos.map((combo, i) => (
                      <span key={i}>
                        {i > 0 && <small>or</small>}
                        {combo.map((k) => (
                          <kbd key={k}>{k}</kbd>
                        ))}
                      </span>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </Dialog>
    )
  }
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
      <p>Choose which sections the Overview shows, and in what order.</p>
      {entries.map((n, i) => {
        const [label, hint] = widgetLabels[n] ?? [n, '']
        const on = active.includes(n)
        return (
          <div className="setting" key={n}>
            <div className="settingText">
              <b>{label}</b>
              {hint && <small>{hint}</small>}
            </div>
            {on && (
              <div className="inline">
                <button
                  className="icon"
                  disabled={!i}
                  aria-label={'Move ' + label + ' up'}
                  title="Move up"
                  onClick={() => move(i, -1)}
                >
                  <ArrowUp />
                </button>
                <button
                  className="icon"
                  aria-label={'Move ' + label + ' down'}
                  title="Move down"
                  disabled={!active.includes(entries[i + 1])}
                  onClick={() => move(i, 1)}
                >
                  <ArrowDown />
                </button>
              </div>
            )}
            <Switch
              label={'Show ' + label}
              checked={on}
              // At least one section stays visible.
              disabled={on && active.length === 1}
              change={(v) => setPrefs({ widgets: v ? [...active, n] : active.filter((x) => x !== n) })}
            />
          </div>
        )
      })}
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
  const drawer = useRef<HTMLDivElement>(null)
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
  // The settings list replaces the main navigation only inside a settings panel; the
  // control panel index is itself that list, so it keeps the main navigation.
  const panel = page === 'control' && !denied ? allPanels.find((p) => p.id === part) : undefined
  const control = !!panel
  const app = page === 'packages' && !denied ? appPages['packages/' + part] : undefined
  const appPackage = app && store.data.packages?.find((p) => p.id === app[1])
  const title = panel?.title ?? app?.[0] ?? current[1]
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
      value={{ ...store, shell, session, page, part, prefs, setPrefs, popup, modal, notice, sidebarEditor }}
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
        {/* Hash routes rule out an #id link, so move focus directly. */}
        <button
          type="button"
          className="skipLink"
          onClick={() => shell.current?.querySelector<HTMLElement>('main')?.focus()}
        >
          Skip to content
        </button>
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
              {/* Like dialogs, the drawer takes focus itself so its close button shows no ring on open. */}
              <Modal.Popup
                ref={drawer}
                initialFocus={drawer}
                className="drawer"
                aria-label={control ? 'Control panel' : 'Main navigation'}
              >
                {sidebar}
              </Modal.Popup>
            </Modal.Portal>
          </Modal.Root>
        ) : (
          (!hideSettings || sidebarEditor) && sidebar
        )}
        <div className="surface">
          <main data-page={page} tabIndex={-1}>
            {!panel && page !== 'files' && (
              <div className="pageHeading">
                <div className="inline">
                  {opener}
                  {app ? (
                    <div className="appTitle">
                      <a href="#packages">
                        <ArrowLeft aria-hidden="true" />
                        Packages
                      </a>
                      <h1>{title}</h1>
                    </div>
                  ) : (
                    <h1>{denied ? 'Access restricted' : title}</h1>
                  )}
                </div>
                <div className="inline">
                  {mobile && (
                    <button
                      className="btn square"
                      onClick={() => modal('search')}
                      title="Search"
                      aria-label="Open command palette"
                    >
                      <Search />
                    </button>
                  )}
                  {page === 'control' && !denied && <DSMlink label="DSM Control Panel" />}
                  {appPackage?.launch && /^SYNO(?:\.[\w$]+)+$/.test(appPackage.launch) && (
                    <DSMlink app={appPackage.launch} />
                  )}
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
                    <PinLink id={page + (part ? '/' + part : '')} label={title} className="btn square" />
                  )}
                  {page !== 'preferences' && (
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
                  )}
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
        {popup && !sidebarEditor && (
          <Popup type={popup} key={popup} close={() => modal('')} anchored={!mobile && !control} />
        )}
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

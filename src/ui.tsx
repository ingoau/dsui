import { Menu } from '@base-ui/react/menu'
import { groups } from './navigation'
import { createContext, useContext, useState, useRef, type RefObject, type ReactNode } from 'react'
import { Dialog as Modal } from '@base-ui/react/dialog'
import { Select } from '@base-ui/react/select'
import { Switch as Toggle } from '@base-ui/react/switch'
import { Tabs } from '@base-ui/react/tabs'
import { Ellipsis, ArrowUpRight, ChevronDown, Check, LoaderCircle, TriangleAlert, X } from 'lucide-react'
import type { Data, Resource, Session } from '../server/model.ts'
import { health, nice, go } from './format.ts'

export const widgets = [
  'System health',
  'Storage',
  'Network traffic',
  'System resources',
  'Recent activity',
  'Quick access',
  'Shared folders',
]
export type ListPreference = { sort: string; desc: boolean; hidden: string[]; grid: boolean }
export const defaults = {
  views: {} as Record<string, ListPreference>,
  theme: 'Dark',
  accent: 'Orange',
  groups,
  pinOrder: [] as string[],
  compact: false,
  rail: false,
  hideManagement: false,
  notificationsSeen: 0,
  widgets: ['Storage', 'Network traffic', 'System resources', 'Shared folders'],
  pins: ['Media', 'Backups'],
  interval: 5,
}
export type Pref = typeof defaults
export const AppContext = createContext<{
  shell: RefObject<HTMLDivElement | null>
  data: Partial<Data>
  session: Session
  errors: Partial<Record<Resource, string>>
  page: string
  part: string
  prefs: Pref
  setPrefs: (patch: Partial<Pref>) => void
  sidebarEditor?: 'sidebar' | 'addpin'
  popup?: string
  modal: (type: string) => void
  notice: (msg: string) => void
  run: (op: string, body?: any) => Promise<any>
  refresh: (key?: Resource) => void
  read: (op: string, body: unknown, signal?: AbortSignal) => Promise<any>
}>(null!)
export const useApp = () => useContext(AppContext)

const typingField = [
  'input:is(:not([type]), [type=text], [type=search], [type=email], [type=password], [type=url], [type=tel], [type=number])',
  'textarea',
]
  .map((field) => field + ':not(:disabled):not([readonly])')
  .join(', ')
export function Dialog({
  title,
  close,
  children,
  wide = false,
  palette = false,
}: {
  title: string
  close: () => void
  children: ReactNode
  wide?: boolean
  palette?: boolean
}) {
  const { shell } = useApp()
  const ref = useRef<HTMLDivElement>(null)
  return (
    <Modal.Root
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <Modal.Portal container={shell}>
        <Modal.Backdrop className="backdrop" />
        <Modal.Popup
          ref={ref}
          className={'dialog' + (wide ? ' wide' : '') + (palette ? ' commandDialog' : '')}
          // Start in the first field people type into. Date pickers, checkboxes and
          // read-only values are skipped; without a text field the dialog itself
          // takes focus so no control shows a focus ring or is triggered by Enter.
          initialFocus={() => ref.current?.querySelector<HTMLElement>(typingField) ?? ref.current ?? true}
        >
          {palette ? (
            <>
              <Modal.Title className="srOnly">{title}</Modal.Title>
              {children}
            </>
          ) : (
            <section className="dialogBody">
              <header>
                <Modal.Title>{title}</Modal.Title>
                <Modal.Close className="icon" aria-label="Close">
                  <X />
                </Modal.Close>
              </header>
              {children}
            </section>
          )}
        </Modal.Popup>
      </Modal.Portal>
    </Modal.Root>
  )
}

export function Choice({
  label,
  options,
  value,
  change,
  name,
  mini,
}: {
  label: string
  options: (string | [string, string])[]
  value?: string
  change?: (value: string) => void
  name?: string
  mini?: boolean
}) {
  const { shell } = useApp()
  const items = options.map((option) =>
    typeof option === 'string' ? { value: option, label: option } : { value: option[0], label: option[1] },
  )
  return (
    <Select.Root<string>
      items={items}
      name={name}
      value={value}
      defaultValue={value === undefined ? items[0]?.value : undefined}
      onValueChange={(v) => {
        if (v !== null) change?.(v)
      }}
    >
      <Select.Trigger aria-label={label} className={'choice btn' + (mini ? ' mini' : '')}>
        <Select.Value />
        <Select.Icon>
          <ChevronDown />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal container={shell}>
        <Select.Positioner sideOffset={4} align="start" alignItemWithTrigger={false} className="positioner">
          <Select.Popup className="options">
            <Select.List>
              {items.map((item) => (
                <Select.Item className="option" key={item.value} value={item.value}>
                  <Select.ItemText>{item.label}</Select.ItemText>
                  <Select.ItemIndicator>
                    <Check />
                  </Select.ItemIndicator>
                </Select.Item>
              ))}
            </Select.List>
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  )
}

export function AccountTabs({
  value,
  change,
  children,
}: {
  value: string
  change: (value: string) => void
  children: ReactNode
}) {
  return (
    <Tabs.Root className="accountTabs" value={value} onValueChange={change}>
      <Tabs.List className="tabs" aria-label="Users and groups">
        <Tabs.Tab value="users">Users</Tabs.Tab>
        <Tabs.Tab value="groups">Groups</Tabs.Tab>
      </Tabs.List>
      {['users', 'groups'].map((key) => (
        <Tabs.Panel className="accountPanel" key={key} value={key}>
          {value === key && children}
        </Tabs.Panel>
      ))}
    </Tabs.Root>
  )
}
export function Status({ value }: { value?: string }) {
  const kind =
    value && health(value)
      ? 'good'
      : /^(error|failed|degraded|critical|crashed|warning|unhealthy)$/i.test(value || '')
        ? 'bad'
        : 'neutral'
  return (
    <span className={'pill ' + kind}>
      <i />
      {nice(value || 'Unknown')}
    </span>
  )
}
export function CardHead({ title, to, children }: { title: string; to?: string; children?: ReactNode }) {
  return (
    <header className="cardHead">
      {to ? (
        <button className="titleLink" onClick={() => go(to)}>
          {title}
          <ArrowUpRight aria-hidden="true" />
        </button>
      ) : (
        <h2>{title}</h2>
      )}
      {children}
    </header>
  )
}
export function Skeleton({ variant = 'rows' }: { variant?: 'rows' | 'chart' | 'line' | 'capacity' }) {
  return (
    <div role="status" aria-label="Loading" className={'skeleton sk-' + variant}>
      {Array.from(
        { length: variant === 'line' ? 1 : variant === 'capacity' ? 2 : variant === 'chart' ? 16 : 5 },
        (_, i) => (
          <span key={i} aria-hidden="true" />
        ),
      )}
    </div>
  )
}

export function ErrorBox({ error, retry }: { error?: string; retry?: () => void }) {
  if (!error) return <Skeleton />
  return (
    <div role="alert" className="empty error">
      <TriangleAlert />
      {error}
      {retry && (
        <button className="btn" onClick={retry}>
          Retry
        </button>
      )}
    </div>
  )
}
export function Wait({ forKey, children }: { forKey: Resource; children: ReactNode }) {
  const { data, errors, refresh } = useApp()
  if (!data[forKey] && !errors[forKey]) return <Skeleton variant={forKey === 'metrics' ? 'chart' : 'rows'} />
  return data[forKey] ? children : <ErrorBox error={errors[forKey]} retry={() => refresh(forKey)} />
}
export function DSMlink({
  app = 'SYNO.SDS.AdminCenter.Application',
  label = 'Open in DSM',
}: {
  app?: string
  label?: string
}) {
  const { session } = useApp()
  return session.mode === 'live' ? (
    <a className="btn" href={session.url + '/index.cgi?launchApp=' + app} target="_blank" rel="noreferrer">
      {label}
      <ArrowUpRight />
    </a>
  ) : null
}
export function Action({
  label,
  title,
  children,
  act,
  done,
  danger = false,
  primary = false,
  trigger,
}: {
  trigger?: (open: () => void) => ReactNode
  label: string
  title?: string
  children?: ReactNode
  act: () => Promise<unknown>
  done?: () => void
  danger?: boolean
  // Marks the trigger as the main action of its area, such as a save bar.
  primary?: boolean
}) {
  const [open, set] = useState(false),
    [busy, working] = useState(false),
    [err, error] = useState('')
  const { notice, session } = useApp()
  const begin = () => {
    set(true)
    error('')
  }
  return (
    <>
      {trigger ? (
        trigger(begin)
      ) : (
        <button className={'btn' + (danger ? ' danger' : primary ? ' primary' : '')} onClick={begin}>
          {label}
        </button>
      )}
      {open && (
        <Dialog title={title || label} close={() => !busy && set(false)}>
          {children}
          <p>
            {session.mode === 'live'
              ? 'This will change your NAS.'
              : 'This change only affects the demo session.'}
          </p>
          {err && <ErrorBox error={err} />}
          <footer>
            <button className="btn" disabled={busy} onClick={() => set(false)}>
              Cancel
            </button>
            <button
              className={'btn ' + (danger ? 'destructive' : 'primary')}
              disabled={busy}
              onClick={async () => {
                working(true)
                try {
                  await act()
                  set(false)
                  notice('Request completed')
                  done?.()
                } catch (e) {
                  error((e as Error).message)
                } finally {
                  working(false)
                }
              }}
            >
              {busy ? <LoaderCircle className="spin" /> : <Check />}
              {label}
            </button>
          </footer>
        </Dialog>
      )}
    </>
  )
}
export function Switch({
  checked,
  change,
  label,
  disabled,
}: {
  checked: boolean
  change: (v: boolean) => void
  label: string
  disabled?: boolean
}) {
  return (
    <Toggle.Root
      aria-label={label}
      checked={checked}
      disabled={disabled}
      className="switch"
      onCheckedChange={change}
    >
      <Toggle.Thumb />
    </Toggle.Root>
  )
}

export type RowAction = { label: string; run: () => void }
export function RowActions({ name, actions }: { name: string; actions: RowAction[] }) {
  const { shell } = useApp()
  return (
    <>
      {actions.map(({ label, run }) => (
        <button
          key={label}
          className="btn rowAction"
          aria-label={label === 'Edit' ? 'Edit ' + name : label}
          onClick={run}
        >
          {label}
        </button>
      ))}
      <Menu.Root modal={false}>
        <Menu.Trigger className="icon rowMore" aria-label={'Actions for ' + name}>
          <Ellipsis />
        </Menu.Trigger>
        <Menu.Portal container={shell}>
          <Menu.Positioner className="positioner" align="end" sideOffset={4}>
            <Menu.Popup className="options rowMenu" aria-label={'Actions for ' + name}>
              {actions.map(({ label, run }) => (
                <Menu.Item key={label} className="option" onClick={run}>
                  {label}
                </Menu.Item>
              ))}
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
    </>
  )
}

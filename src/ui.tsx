import { createContext, useContext, useState, useEffect, useRef, type ReactNode } from 'react'
import { ArrowUpRight, ChevronRight, Check, LoaderCircle, TriangleAlert, X } from 'lucide-react'
import type { Data, Resource, Session } from '../server/model.ts'
import { health, nice, go } from './format.ts'

export const widgets = [
  'System health',
  'Storage',
  'Network traffic',
  'System resources',
  'Recent activity',
  'Quick access',
]
export const defaults = {
  theme: 'Light',
  accent: 'Teal',
  compact: false,
  rail: false,
  widgets,
  pins: ['Media', 'Documents', 'Backups', 'Projects'],
  interval: 5,
}
export type Pref = typeof defaults
export const AppContext = createContext<{
  data: Partial<Data>
  session: Session
  errors: Partial<Record<Resource, string>>
  page: string
  part: string
  prefs: Pref
  setPrefs: (patch: Partial<Pref>) => void
  modal: (type: string) => void
  notice: (msg: string) => void
  run: (op: string, body?: any) => Promise<any>
  refresh: (key?: Resource) => void
  version: number
}>(null!)
export const useApp = () => useContext(AppContext)

export function Dialog({
  title,
  close,
  children,
  wide = false,
}: {
  title: string
  close: () => void
  children: ReactNode
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    el.querySelector<HTMLInputElement>('input:not([type=hidden])')?.focus()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={wide ? 'wide' : ''}
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <section className="dialogBody">
        <header>
          <h2>{title}</h2>
          <button className="icon" aria-label="Close" onClick={close}>
            <X />
          </button>
        </header>
        {children}
      </section>
    </dialog>
  )
}
export function Status({ value }: { value?: string }) {
  return (
    <span className={'pill ' + (value && health(value) ? 'good' : 'neutral')}>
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
          <ChevronRight />
        </button>
      ) : (
        <h2>{title}</h2>
      )}
      {children}
    </header>
  )
}
export function ErrorBox({ error, retry }: { error?: string; retry?: () => void }) {
  if (!error)
    return (
      <div className="empty">
        <LoaderCircle className="spin" /> Loading…
      </div>
    )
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
  return data[forKey] && !errors[forKey] ? (
    children
  ) : (
    <ErrorBox error={errors[forKey]} retry={() => refresh(forKey)} />
  )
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
}: {
  label: string
  title?: string
  children?: ReactNode
  act: () => Promise<unknown>
  done?: () => void
  danger?: boolean
}) {
  const [open, set] = useState(false),
    [busy, working] = useState(false),
    [err, error] = useState('')
  const { notice, session } = useApp()
  return (
    <>
      <button
        className={'btn ' + (danger ? 'danger' : '')}
        onClick={() => {
          set(true)
          error('')
        }}
      >
        {label}
      </button>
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
}: {
  checked: boolean
  change: (v: boolean) => void
  label: string
}) {
  return (
    <button
      type="button"
      aria-label={label}
      role="switch"
      aria-checked={checked}
      className="switch"
      onClick={() => change(!checked)}
    >
      <span />
    </button>
  )
}

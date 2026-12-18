import { useState, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CircleAlert, LoaderCircle } from 'lucide-react'
import { Dialog, ErrorBox, Skeleton, useApp } from './ui'
import './protection.css'

export function useProtection<T>(action: string, params: object = {}, enabled = true, interval?: number) {
  const { read } = useApp()
  return useQuery<T>({
    queryKey: ['detail', 'protection', action, params],
    queryFn: ({ signal }) => read('protection', { action, ...params }, signal),
    staleTime: 10000,
    enabled,
    refetchInterval: interval,
    retry: false,
  })
}

export function Read<T>({
  query,
  children,
  variant,
}: {
  query: { data: T | undefined; error: Error | null; refetch: () => unknown }
  children: (value: T) => ReactNode
  variant?: 'chart'
}) {
  if (query.data === undefined)
    return query.error ? (
      <ErrorBox error={query.error.message} retry={query.refetch} />
    ) : (
      <Skeleton variant={variant} />
    )
  return (
    <>
      {query.error && (
        <p className="protectCaution" role="alert">
          <CircleAlert />
          <span>
            Showing the last known state. {query.error.message}{' '}
            <button type="button" className="textLink" onClick={() => void query.refetch()}>
              Retry
            </button>
          </span>
        </p>
      )}
      {children(query.data)}
    </>
  )
}

export function when(value: string | number | null) {
  if (!value || value === '0' || value === '-1') return '—'
  const d = new Date(
    /^\d+$/.test(String(value)) ? Number(value) * (Number(value) < 1e12 ? 1000 : 1) : String(value),
  )
  return Number.isNaN(d.getTime())
    ? String(value)
    : d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

export function Details({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="protectDetails">
      {items.map(([title, value]) => (
        <div key={title}>
          <dt>{title}</dt>
          <dd>{value === '' || value == null ? '—' : value}</dd>
        </div>
      ))}
    </dl>
  )
}

export function Blank({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="protectBlank">
      <p>{children}</p>
      {action}
    </div>
  )
}

type SubmitProps = {
  action: string
  body: object
  label: string
  confirm: string
  title: string
  close: () => void
  children?: ReactNode
  disabled?: boolean
  danger?: boolean
  submitted?: string
  // Reversible actions skip the type-the-name step; the server still receives the expected value.
  lowRisk?: boolean
}
export function Submit({
  title,
  label,
  action,
  body,
  confirm,
  close,
  children,
  disabled,
  danger,
  submitted,
  lowRisk,
}: SubmitProps) {
  const { run, notice, session } = useApp()
  const cache = useQueryClient()
  const [entered, setTyped] = useState('')
  const typed = lowRisk ? confirm : entered
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return (
    <Dialog
      title={title}
      close={() => {
        if (!busy) close()
      }}
    >
      <form
        className="protectForm"
        onSubmit={async (event) => {
          event.preventDefault()
          if (!confirm || typed !== confirm || disabled || busy) return
          setBusy(true)
          setError('')
          try {
            const result = await run('protection', {
              ...body,
              action,
              confirm: typed,
            })
            void cache.invalidateQueries({
              queryKey: ['detail', 'protection'],
            })
            if (action === 'restore') void cache.invalidateQueries({ queryKey: ['files'] })
            const message =
              submitted ??
              (action === 'restore' && result?.id
                ? 'Recovery submitted · ' + result.id
                : label + ' request submitted')
            notice(session.mode === 'demo' ? 'Demo · ' + message : message)
            close()
          } catch (e) {
            setError((e as Error).message)
          } finally {
            setBusy(false)
          }
        }}
      >
        {typeof children === 'string' ? <p>{children}</p> : children}
        {session.mode === 'demo' && <small>Demo only. This will not change your NAS.</small>}
        {!lowRisk && (
          <label>
            Type <strong>{confirm}</strong> to confirm
            <input
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              value={entered}
              onChange={(e) => setTyped(e.target.value)}
              required
              disabled={busy}
            />
          </label>
        )}
        {error && (
          <p role="alert">
            <CircleAlert />
            {error}
          </p>
        )}
        <footer>
          <button type="button" className="btn" disabled={busy} onClick={close}>
            Cancel
          </button>
          <button
            className={'btn ' + (danger ? 'destructive' : 'primary')}
            disabled={!confirm || typed !== confirm || disabled || busy}
          >
            {busy && <LoaderCircle className="spin" />}
            {label}
          </button>
        </footer>
      </form>
    </Dialog>
  )
}

export function Confirm({ label, ...props }: Omit<SubmitProps, 'close'>) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button className="btn" disabled={props.disabled} onClick={() => setOpen(true)}>
        {label}
      </button>
      {open && <Submit {...props} label={label} close={() => setOpen(false)} />}
    </>
  )
}

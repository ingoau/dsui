import { useState, type FormEvent, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Tabs } from '@base-ui/react/tabs'
import {
  ArrowUpRight,
  Check,
  Inbox,
  KeyRound,
  LoaderCircle,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react'
import { AccountTabs, Choice, Dialog, ErrorBox, DSMlink, Switch, useApp } from './ui'
import {
  areas,
  dayNames,
  detail,
  fieldsFor,
  weekDays,
  type Field,
  type AdminArea,
  type Values,
  type Operation,
} from './AdminFields.ts'
import './Admin.css'

// Control Panel's PageListAppWindow takes a nested query string. Only
// predefined destinations are used, never an arbitrary JS class or URL.
const dsmSections: Record<string, [string, string?]> = {
  ethernet: ['Network', 'InterfaceTab'],
  bonds: ['Network', 'InterfaceTab'],
  lan: ['Network', 'GeneralTab'],
  proxy: ['Network', 'GeneralTab'],
  network: ['Network'],
  security: ['Security'],
  firewall: ['Security', 'FirewallTab'],
  profiles: ['Security', 'FirewallTab'],
  cert: ['Security', 'CertificateTab'],
  reverse: ['Login', 'advanced'],
  portal: ['Login', 'applications'],
  powerSchedule: ['HardwareControl', 'scheduleTab'],
  power: ['HardwareControl', 'generalTab'],
  sleep: ['HardwareControl', 'hibernationTab'],
  email: ['Notification', 'mailSettingTab'],
  sms: ['Notification', 'smsSettingTab'],
  push: ['Notification', 'pushSettingTab'],
  webhooks: ['Notification', 'pushSettingTab'],
  rules: ['Notification', 'filterTab'],
  shares: ['Share'],
  users: ['User', 'user_tab'],
  groups: ['User', 'group_tab'],
  tasks: ['TaskScheduler'],
  updates: ['Update_Reset', 'UpdateTab'],
  clock: ['Region', 'NTPTab'],
  smb: ['FileService'],
  nfs: ['FileService'],
  ftp: ['FileService'],
}
export function AdminLink({
  id,
  label = 'Open in DSM',
  inline = false,
}: {
  id: string
  label?: string
  inline?: boolean
}) {
  const { session } = useApp()
  if (session.mode !== 'live') return null
  if (!Object.hasOwn(dsmSections, id)) return <DSMlink label={label} />
  const [section, tab] = dsmSections[id]
  const params = new URLSearchParams({ fn: 'SYNO.SDS.AdminCenter.' + section + '.Main' })
  if (tab) params.set('tab', tab)
  const url = new URL('/index.cgi', session.url)
  url.searchParams.set('launchApp', 'SYNO.SDS.AdminCenter.Application')
  url.searchParams.set('launchParam', params.toString())
  return (
    <a className={inline ? 'textLink' : 'btn'} href={url.href} target="_blank" rel="noreferrer">
      {label}
      <ArrowUpRight />
    </a>
  )
}

/** A quiet empty state: an icon, a short title and an optional explanation. */
export function EmptyState({
  title,
  detail,
  icon: Icon = Inbox,
  children,
}: {
  title: string
  detail?: ReactNode
  icon?: LucideIcon
  children?: ReactNode
}) {
  return (
    <div className="emptyState">
      <Icon aria-hidden />
      <b>{title}</b>
      {detail && <p>{detail}</p>}
      {children}
    </div>
  )
}

/** Shown above data that is still visible after a background reload failed. */
export function StaleError({ message, retry }: { message: string; retry: () => void }) {
  return (
    <div role="alert" className="staleError">
      <TriangleAlert aria-hidden />
      <span>
        Could not reload. Showing the last values DSUI received. <small>{message}</small>
      </span>
      <button type="button" className="btn" onClick={retry}>
        Retry
      </button>
    </div>
  )
}

type Result = { rows: Values[]; revision: string; message?: string; newEntry?: Values }
type Change = { verb: Operation; index: number; original: Values; revision: string }
type Subject = { area: AdminArea; name?: string; groups?: boolean }

function Control({ spec, draft, set }: { spec: Field; draft: Values; set: (next: Values) => void }) {
  const [key, label, type = 'text', optional] = spec
  const value = String(draft[key] ?? '')
  const change = (v: string | boolean) => set({ ...draft, [key]: v })
  if (type === 'toggle')
    return (
      <div className="setting">
        <b>{label}</b>
        <Switch checked={draft[key] === true} change={change} label={label} />
      </div>
    )
  if (type === 'days' || type === 'ports') {
    const selected = new Set(value.split(',').filter(Boolean))
    return (
      <div className="adminDays">
        <b>{label}</b>
        <div role="group" aria-label={label}>
          {(type === 'ports' ? String(draft.available).split(',') : weekDays).map((day, i) => (
            <button
              key={day}
              type="button"
              className="btn"
              aria-pressed={selected.has(type === 'ports' ? day : String(i))}
              onClick={() => {
                const id = type === 'ports' ? day : String(i)
                if (selected.has(id)) selected.delete(id)
                else selected.add(id)
                change([...selected].sort().join(','))
              }}
            >
              {day}
            </button>
          ))}
        </div>
      </div>
    )
  }
  if (typeof type === 'object')
    return (
      <div className="setting">
        <b>{label}</b>
        <Choice label={label} value={value} change={change} options={Object.entries(type)} />
      </div>
    )
  return (
    <label className="setting">
      <b>{label}</b>
      <input
        type={type === 'port' ? 'number' : type}
        required={!optional}
        value={value}
        autoComplete={type === 'password' ? (key === 'current' ? 'current-password' : 'new-password') : 'off'}
        min={type === 'port' ? 1 : type === 'number' ? 0 : undefined}
        max={type === 'port' ? 65535 : undefined}
        onChange={(e) => change(e.currentTarget.value)}
      />
    </label>
  )
}

function Edit({
  subject,
  change,
  cancel,
  done,
  actions,
}: {
  subject: Subject
  change: Change
  cancel: () => void
  done: () => void
  actions?: ReactNode
}) {
  const { area } = subject
  const { read, run, notice, session } = useApp()
  const { verb, original, index, revision } = change
  const [draft, set] = useState<Values>({
    ...original,
    wasDefault: original.primary === true,
    noQuota: original.quota === '',
  })
  const [busy, working] = useState(false)
  const [review, reviewing] = useState(verb === 'remove')
  const [error, fail] = useState('')
  const config = areas[area]
  const password = verb === 'password'
  const removing = verb === 'remove'
  const deletingAccount = removing && (area === 'users' || area === 'groups')
  const fields = fieldsFor(area, verb, draft)
  const [title, label] = detail(area, original)
  const heading =
    verb === 'create'
      ? config.action
      : password
        ? 'Change password for ' + title
        : removing
          ? 'Remove ' + title + '?'
          : title
  const changes = fields.filter(([k]) => verb === 'create' || removing || draft[k] !== original[k])
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    fail('')
    if (password && draft.password !== draft.repeat) {
      fail('The passwords do not match.')
      return
    }
    if (area === 'powerSchedule' && !draft.days && !removing) {
      fail('Select at least one day.')
      return
    }
    if (!review) {
      reviewing(true)
      return
    }
    working(true)
    try {
      const params = { ...subject, verb, index, revision, confirmed: true }
      // Passwords never enter the query or mutation caches.
      const response = password
        ? await read('admin', { ...params, draft: { password: draft.password, current: draft.current } })
        : await run('admin', {
            ...params,
            draft: deletingAccount ? { confirmation: draft.confirmation } : removing ? undefined : draft,
          })
      notice(response.message)
      done()
    } catch (e) {
      fail((e as Error).message)
    } finally {
      working(false)
    }
  }
  return (
    <form className="adminEdit" onSubmit={submit}>
      {actions ? (
        <div className="adminEditHead">
          <h3>{heading}</h3>
          <div className="inline">{actions}</div>
        </div>
      ) : (
        <h3>{heading}</h3>
      )}
      {label && (removing || area === 'cert') && <small>{label}</small>}
      {review ? (
        <>
          <p>
            {session.mode === 'demo' ? 'Only the demo session will change.' : 'This will change your NAS.'}{' '}
            {password ? 'The new password takes effect immediately.' : config.warning}
          </p>
          {deletingAccount && (
            <>
              <p className="danger">
                This permanently deletes the{' '}
                {area === 'users' ? 'user and their settings' : 'group and its permissions'}. You cannot undo
                this action.
              </p>
              <label className="setting">
                <b>Type {title} to confirm</b>
                <input
                  required
                  autoComplete="off"
                  value={String(draft.confirmation ?? '')}
                  onChange={(e) => set({ ...draft, confirmation: e.currentTarget.value })}
                />
              </label>
            </>
          )}
          {!password &&
            changes.map(([key, label, type]) => {
              const value = (v: string | boolean) =>
                typeof v === 'boolean'
                  ? v
                    ? 'On'
                    : 'Off'
                  : typeof type === 'object'
                    ? type[v]
                    : type === 'days'
                      ? dayNames(v)
                      : v || '—'
              return (
                <div className="setting" key={key}>
                  <b>{label}</b>
                  <span>
                    {verb === 'update' && <>{value(original[key])} → </>}
                    {value(draft[key])}
                  </span>
                </div>
              )
            })}
        </>
      ) : (
        fields.map((f) => <Control key={f[0]} draft={draft} set={set} spec={f} />)
      )}
      {error && <ErrorBox error={error} />}
      <footer>
        <button type="button" className="btn" disabled={busy} onClick={cancel}>
          Cancel
        </button>
        {review && !removing && (
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => {
              reviewing(false)
              fail('')
            }}
          >
            Back
          </button>
        )}
        <button
          type="submit"
          disabled={
            busy || (!removing && !changes.length) || (deletingAccount && draft.confirmation !== title)
          }
          className={'btn ' + (removing ? 'destructive' : 'primary')}
        >
          {busy ? <LoaderCircle className="spin" /> : review ? <Check /> : null}
          {!review ? 'Review changes' : removing ? 'Remove' : password ? 'Change password' : 'Apply changes'}
        </button>
      </footer>
    </form>
  )
}

export function AdminTable({
  area,
  name,
  groups,
  onDeleted,
  close,
}: Subject & { onDeleted?: () => void; close?: () => void }) {
  const { read } = useApp()
  const client = useQueryClient()
  const subject = { area, name, groups }
  const [editing, start] = useState<Change>()
  const [filter, find] = useState('')
  const config = areas[area]
  const { data, error, refetch, isFetching } = useQuery<Result>({
    queryKey: ['detail', 'admin', subject],
    queryFn: ({ signal }) => read('admin', subject, signal),
    staleTime: 0,
  })
  if (editing)
    return (
      <Edit
        subject={subject}
        change={editing}
        cancel={() => {
          start(undefined)
          void refetch()
        }}
        done={() => {
          start(undefined)
          void client.invalidateQueries({ queryKey: ['detail', 'admin'] })
          if (area === 'recipients') void client.invalidateQueries({ queryKey: ['panel', 'email'] })
          if (editing.verb === 'remove' && (area === 'users' || area === 'groups')) onDeleted?.()
        }}
      />
    )
  if (!data) return <ErrorBox error={error?.message} retry={() => void refetch()} />
  const edit = (verb: Operation, index: number, original: Values) =>
    start({ verb, index, original, revision: data.revision })
  const newEntry = data.newEntry ?? config.newRow
  const rows = data.rows
    .map((row, index) => ({ row, index, summary: detail(area, row) }))
    .filter(({ row, summary }) =>
      name && (area === 'users' || area === 'groups' || area === 'shares')
        ? row.name === name
        : summary.join(' ').toLowerCase().includes(filter.trim().toLowerCase()),
    )
  const titled = area === 'firewall' || area === 'users' || area === 'recipients'
  // A dialog scoped to one account or folder shows just that row, so a total would mislead.
  const scoped = !!name && (area === 'users' || area === 'groups' || area === 'shares')
  const removable = (row: Values) =>
    !!config.newRow || row.removable === true || area === 'acl' || area === 'bonds'
  // An account dialog opens straight into its editable profile; password and removal stay one click away.
  const profile = scoped && rows.length === 1 && !rows[0].row.readOnly ? rows[0] : null
  if (profile) {
    const { row, index, summary } = profile
    return (
      <div className="adminTable">
        {error && <StaleError message={error.message} retry={() => void refetch()} />}
        <Edit
          key={JSON.stringify(row)}
          subject={subject}
          change={{ verb: 'update', index, original: row, revision: data.revision }}
          cancel={() => close?.()}
          done={() => {
            void client.invalidateQueries({ queryKey: ['detail', 'admin'] })
            close?.()
          }}
          actions={
            <>
              {area === 'users' && (
                <button type="button" className="btn" onClick={() => edit('password', index, row)}>
                  <KeyRound />
                  Password
                </button>
              )}
              {removable(row) && (
                <button
                  type="button"
                  className="btn square danger"
                  title="Remove"
                  aria-label={'Remove ' + summary[0]}
                  onClick={() => edit('remove', index, row)}
                >
                  <Trash2 />
                </button>
              )}
            </>
          }
        />
      </div>
    )
  }
  const count = scoped
    ? ''
    : (filter.trim() ? rows.length + ' of ' : '') +
      (data.rows.length === 1 ? '1 entry' : data.rows.length + ' entries')
  return (
    <div className="adminTable">
      {!scoped && (
        <div className="toolbar adminHead">
          <div className="adminTitle">
            {titled && <h2>{config.title}</h2>}
            {count && <small>{count}</small>}
          </div>
          <div className="inline">
            {(area === 'rules' || data.rows.length > 7 || filter) &&
              !['users', 'groups', 'shares'].includes(area) && (
                <input
                  type="search"
                  value={filter}
                  onChange={(e) => find(e.target.value)}
                  aria-label={'Filter ' + config.title}
                  placeholder="Filter…"
                />
              )}
            {newEntry && (
              <button className="btn primary" onClick={() => edit('create', -1, newEntry)}>
                <Plus />
                {config.action}
              </button>
            )}
            <button
              className="btn square"
              aria-label={'Reload ' + config.title}
              title={'Reload ' + config.title}
              disabled={isFetching}
              onClick={() => void refetch()}
            >
              <RefreshCw className={isFetching ? 'spin' : ''} />
            </button>
          </div>
        </div>
      )}
      {error && <StaleError message={error.message} retry={() => void refetch()} />}
      {data.message && <p className="adminMessage">{data.message}</p>}
      {!rows.length &&
        (filter ? (
          <EmptyState
            title="No matches"
            detail={'Nothing in ' + config.title + ' matches “' + filter + '”.'}
          />
        ) : (
          <EmptyState
            title={config.empty ? config.empty.replace(/\.$/, '') : 'No entries'}
            detail={
              newEntry && config.action ? 'Use ' + config.action + ' to create the first one.' : undefined
            }
          />
        ))}
      {rows.length > 0 && (
        <div className="adminRows">
          {rows.map(({ row, index, summary: [title, label] }) => (
            <div className="row" key={index}>
              <div className="rowTitle">
                <b>{title}</b>
                {label && <small>{label}</small>}
              </div>
              {row.readOnly ? (
                !!config.fields.length && (
                  <small className="readOnlyTag">
                    <Lock aria-hidden />
                    Read only
                  </small>
                )
              ) : (
                <div className="inline">
                  {area === 'users' && (
                    <button className="btn" onClick={() => edit('password', index, row)}>
                      <KeyRound />
                      Password
                    </button>
                  )}
                  <button
                    className="btn"
                    aria-label={'Edit ' + title}
                    onClick={() => edit('update', index, row)}
                  >
                    <Pencil />
                    Edit
                  </button>
                  {removable(row) && (
                    <button
                      className="btn square danger"
                      title="Remove"
                      aria-label={'Remove ' + title}
                      onClick={() => edit('remove', index, row)}
                    >
                      <Trash2 />
                    </button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export function AccessDialog({
  name,
  initial,
  close,
}: {
  name: string
  initial: AdminArea
  close: () => void
}) {
  const [area, show] = useState(initial)
  const [scope, tab] = useState('users')
  const { session } = useApp()
  const account = initial === 'users' || initial === 'groups'
  const tabs: AdminArea[] = account
    ? [initial, 'accountQuota']
    : ['shares', 'permissions', 'acl', 'quotas', 'nfs']
  const perAccount =
    area === 'quotas' && session.mode === 'live' && !session.apis?.includes('SYNO.Core.Share.Quota')
  return (
    <Dialog title={name} close={close} wide>
      <Tabs.Root value={area} onValueChange={(id) => show(id as AdminArea)}>
        <Tabs.List
          className="tabs adminTabs"
          aria-label={account ? 'Account settings' : 'Shared folder settings'}
        >
          {tabs.map((id) => (
            <Tabs.Tab key={id} value={id}>
              {areas[id].title}
            </Tabs.Tab>
          ))}
        </Tabs.List>
      </Tabs.Root>
      {perAccount ? (
        <p>
          This version of DSM manages quotas per account. In{' '}
          <a href="#users" onClick={close}>
            Users &amp; groups
          </a>
          , edit an account and open Quotas to set its limit for {name}.
        </p>
      ) : area === 'permissions' ? (
        <AccountTabs value={scope} change={tab}>
          <AdminTable key={scope} area={area} name={name} groups={scope === 'groups'} />
        </AccountTabs>
      ) : (
        <AdminTable
          key={area}
          area={area}
          name={name}
          groups={initial === 'groups'}
          onDeleted={close}
          close={close}
        />
      )}
      <footer>
        <AdminLink
          id={initial === 'users' || initial === 'groups' ? initial : 'shares'}
          label={
            initial === 'users' || initial === 'groups' ? 'Users & groups in DSM' : 'Shared folders in DSM'
          }
        />
      </footer>
    </Dialog>
  )
}

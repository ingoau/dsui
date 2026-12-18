import { useQuery } from '@tanstack/react-query'
import { useTransfers } from './fileTransfers'
import { useProtection } from './protectionUI'
import {
  ArrowUpDown,
  CalendarClock,
  ChevronRight,
  CircleAlert,
  Cloud,
  Database,
  DatabaseBackup,
  HardDrive,
  Power,
  RotateCcw,
  type LucideIcon,
} from 'lucide-react'
import { Dialog, DSMlink, Skeleton, useApp } from './ui'
import { ActivityRow } from './Dashboard'
import { nice } from './format'
import { isAdmin } from './navigation'
import type { Log } from '../server/model.ts'
import type { ProtectionStorage, BackupInfo, SyncConnection } from '../server/protection.ts'

export function useNotifications() {
  const { session, read, data } = useApp()
  const actual = session.mode === 'live' && session.apis?.includes('SYNO.Core.DSMNotify')
  const query = useQuery<Log[]>({
    queryKey: ['detail', 'notifications'],
    queryFn: ({ signal }) => read('notifications', {}, signal),
    enabled: !!actual,
    refetchInterval: 60000,
  })
  const items = actual ? query.data : data.logs
  return {
    items,
    error: query.error,
    latest: Math.max(0, ...(items ?? []).map((i) => i.time)),
  }
}
export function Notifications({ close }: { close: () => void }) {
  return (
    <Dialog title="Notifications" close={close}>
      <NotificationList close={close} />
    </Dialog>
  )
}
// Shared by the mobile dialog and the sidebar popover.
export function NotificationList({ close }: { close: () => void }) {
  const { session } = useApp()
  const { items, error } = useNotifications()
  return (
    <>
      {items?.map((e, i) => (
        <ActivityRow key={i} entry={e} />
      ))}
      {error && !items ? (
        <p role="alert" className="protectCaution">
          <CircleAlert />
          {error.message}
        </p>
      ) : !items ? (
        <Skeleton />
      ) : (
        !items.length && (
          <p className="jobEmpty">You’re all caught up. New DSM notifications will appear here.</p>
        )
      )}
      <footer>
        {isAdmin(session) && (
          <a className="btn" href="#activity" onClick={close}>
            Open activity log
          </a>
        )}
        <DSMlink label="DSM notifications" app="SYNO.SDS.DSMNotify.ShowAll.Instance" />
      </footer>
    </>
  )
}
type Job = {
  title: string
  state: string
  href: string
  icon: LucideIcon
  alert?: boolean
}
export default function Jobs() {
  const { data, session, modal } = useApp()
  const installed = (id: string) => session.mode === 'demo' || !!data.packages?.some((p) => p.id === id)
  const storage = useProtection<ProtectionStorage>('storage', {}, true, 20000)
  const backup = useProtection<BackupInfo>('tasks', {}, installed('HyperBackup'), 30000)
  const sync = useProtection<SyncConnection[]>('connections', {}, installed('CloudSync'), 20000)
  const items = useTransfers()
  const running = items.filter((t) => t.status === 'running').length
  const jobs: Job[] = [
    ...(storage.data?.drives || [])
      .filter((d) => d.testing)
      .map((d) => ({
        title: d.name,
        state: 'S.M.A.R.T. test running',
        href: '#storage',
        icon: HardDrive,
      })),
    ...(storage.data?.pools || [])
      .filter((p) => p.busy || p.scrubbing === 'paused' || p.scrubbing?.includes('running'))
      .map((p) => ({
        title: p.name,
        state:
          nice(p.scrubbing || p.status) +
          (p.progress != null && p.progress >= 0 ? ' · ' + p.progress + '%' : ''),
        href: '#storage',
        icon: Database,
      })),
    ...(backup.data?.restoring
      ? [
          {
            title: 'Hyper Backup',
            state: 'Recovery in progress',
            href: '#protection',
            icon: RotateCcw,
          },
        ]
      : []),
    ...(backup.data?.tasks || []).map((t) => ({
      title: t.name,
      state: 'Last backup · ' + nice(t.result || 'Unknown'),
      href: '#protection',
      icon: DatabaseBackup,
      alert: /fail|error|partial/i.test(t.result),
    })),
    ...(sync.data || []).map((c) => ({
      title: c.name || 'Cloud Sync',
      state:
        (c.status === 'uptodate' ? 'Up to date' : nice(c.status || 'Unknown')) +
        (c.pending ? ' · ' + c.pending + ' pending' : ''),
      href: '#protection/sync',
      icon: Cloud,
      alert: /error|fail/i.test(c.status),
    })),
  ]
  const queries = [
    ['Storage', storage],
    ['Hyper Backup', backup],
    ['Cloud Sync', sync],
  ] as const
  const loading = queries.some(([, q]) => q.isLoading) && !jobs.length
  return (
    <article className="card panel jobsPage">
      <div className="toolbar">
        <a className="btn" href="#monitor/scheduler">
          <CalendarClock />
          Task scheduler
        </a>
        <a className="btn" href="#control/powerSchedule">
          <Power />
          Power schedule
        </a>
      </div>
      {queries.map(
        ([name, q]) =>
          q.error && (
            <p key={name} className="protectCaution" role="alert">
              <CircleAlert />
              <span>
                {name} status is unavailable. {q.error.message}{' '}
                <button type="button" className="textLink" onClick={() => void q.refetch()}>
                  Retry
                </button>
              </span>
            </p>
          ),
      )}
      <button className="jobRow" onClick={() => modal('transfers')}>
        <ArrowUpDown aria-hidden="true" />
        <span>
          <b>File transfers</b>
          <small>{running ? running + ' running' : items.length ? 'No active transfers' : 'Idle'}</small>
        </span>
        <ChevronRight aria-hidden="true" />
      </button>
      {loading ? (
        <Skeleton />
      ) : (
        jobs.map(({ title, state, href, icon: Icon, alert }, i) => (
          <a className="jobRow" href={href} key={i}>
            <Icon aria-hidden="true" />
            <span>
              <b>{title}</b>
              <small className={alert ? 'danger' : ''}>{state}</small>
            </span>
            <ChevronRight aria-hidden="true" />
          </a>
        ))
      )}
      {!loading && !jobs.length && (
        <p className="jobEmpty">
          No storage, backup or sync jobs to show. Scrubs, drive tests, backups and Cloud Sync connections
          appear here.
        </p>
      )}
    </article>
  )
}

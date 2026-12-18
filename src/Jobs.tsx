import { useQuery } from '@tanstack/react-query'
import { useTransfers } from './fileTransfers'
import { useProtection } from './protectionUI'
import { Dialog, DSMlink, useApp } from './ui'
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
  return { items, error: query.error, latest: Math.max(0, ...(items ?? []).map((i) => i.time)) }
}
export function Notifications({ close }: { close: () => void }) {
  const { session } = useApp()
  const { items, error } = useNotifications()
  return (
    <Dialog title="Notifications" close={close}>
      {items?.map((e, i) => (
        <ActivityRow key={i} entry={e} />
      ))}
      {error ? (
        <p role="alert">{error.message}</p>
      ) : (
        !items?.length && <div className="empty">No recent notifications</div>
      )}
      <footer>
        {isAdmin(session) && (
          <a className="btn" href="#activity" onClick={close}>
            Open activity log
          </a>
        )}
        <DSMlink label="DSM notifications" app="SYNO.SDS.DSMNotify.ShowAll.Instance" />
      </footer>
    </Dialog>
  )
}
export default function Jobs() {
  const { data, session, modal } = useApp()
  const installed = (id: string) => session.mode === 'demo' || !!data.packages?.some((p) => p.id === id)
  const storage = useProtection<ProtectionStorage>('storage', {}, true, 20000)
  const backup = useProtection<BackupInfo>('tasks', {}, installed('HyperBackup'), 30000)
  const sync = useProtection<SyncConnection[]>('connections', {}, installed('CloudSync'), 20000)
  const items = useTransfers()
  const jobs = [
    ...(storage.data?.drives || [])
      .filter((d) => d.testing)
      .map((d) => [d.name + ' · S.M.A.R.T. test', 'Running', '#storage']),
    ...(storage.data?.pools || [])
      .filter((p) => p.busy || p.scrubbing === 'paused' || p.scrubbing?.includes('running'))
      .map((p) => [
        p.name,
        nice(p.scrubbing || p.status) +
          (p.progress != null && p.progress >= 0 ? ' · ' + p.progress + '%' : ''),
        '#storage',
      ]),
    ...(backup.data?.restoring ? [['Hyper Backup', 'Recovery in progress', '#protection']] : []),
    ...(backup.data?.tasks || []).map((t) => [
      t.name,
      'Last backup · ' + nice(t.result || 'Unknown'),
      '#protection',
    ]),
    ...(sync.data || []).map((c) => [
      c.name || 'Cloud Sync',
      nice(c.status) + (c.pending ? ' · ' + c.pending + ' pending' : ''),
      '#protection/sync',
    ]),
  ]
  return (
    <article className="card panel">
      <div className="toolbar">
        <a className="btn" href="#monitor/scheduler">
          Task scheduler
        </a>
        <a className="btn" href="#control/powerSchedule">
          Power schedule
        </a>
      </div>
      {[storage.error, sync.error, backup.error].map(
        (e, i) =>
          e && (
            <p key={i} role="alert">
              {e.message}
            </p>
          ),
      )}
      {jobs.map(([title, state, href], i) => (
        <a className="setting" href={href} key={i}>
          <b>{title}</b>
          <span>{state}</span>
        </a>
      ))}
      <button className="setting" style={{ width: '100%' }} onClick={() => modal('transfers')}>
        <b>File transfers</b>
        <span>{items.filter((t) => t.status === 'running').length} running</span>
      </button>
    </article>
  )
}

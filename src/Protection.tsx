import { useState } from 'react'
import {
  ChevronDown,
  ChevronRight,
  CircleAlert,
  Cloud,
  DatabaseBackup,
  File,
  Folder,
  LockKeyhole,
  RefreshCw,
  RotateCcw,
} from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import type {
  BackupInfo,
  BackupItem,
  BackupTask,
  SharePlan,
  SnapshotInfo,
  SyncConnection,
  SyncTask,
  VersionInfo,
} from '../server/protection.ts'
import { bytes, go, nice } from './format'
import { Choice, DSMlink, Switch, useApp, Wait } from './ui'
import { Blank, Confirm, Details, Read, Submit, useProtection, when } from './protectionUI'

const apps = {
  backup: ['Hyper Backup', 'SYNO.SDS.Backup.Application'],
  snapshots: ['Snapshot Replication', 'SYNO.SDS.DisasterRecovery.Application'],
  sync: ['Cloud Sync', 'SYNO.SDS.DSCloudSync.Instance'],
}
const idOf = (task: BackupTask | SyncConnection) => ({ name: task.name, id: task.id })
type TaskStatus = {
  last: string
  success: string
  next: string
  result: string
  check: string
  error: string
}

function Restore({
  task,
  item,
  version,
  folder,
  close,
}: {
  task: BackupTask
  item: BackupItem
  version: VersionInfo
  folder: string
  close: () => void
}) {
  const [target, setTarget] = useState('')
  const targets = useProtection<string[]>('destinations')
  return (
    <Submit
      title="Restore a copy"
      action="restore"
      label={item.folder ? 'Restore folder' : 'Restore file'}
      close={close}
      confirm={item.name}
      disabled={!targets.data?.includes(target)}
      body={{ ...idOf(task), version: version.id, folder, path: item.path, target, folderItem: item.folder }}
      submitted="Recovery submitted to Hyper Backup"
    >
      <Details
        items={[
          ['Source', item.path],
          ['Version', when(version.name)],
          ['Task', task.name],
          ['Size', item.size === null ? '—' : bytes(item.size)],
        ]}
      />
      <Read query={targets}>
        {(names) =>
          names.length ? (
            <label>
              Destination share
              <Choice
                label="Destination share"
                options={['', ...names].map((name) => [name, name || 'Choose a shared folder'])}
                value={target}
                change={setTarget}
              />
            </label>
          ) : (
            <Blank>No writable local shares are available.</Blank>
          )
        }
      </Read>
      <p>
        This restores a copy with its original name and skips existing files. Track the recovery in Hyper
        Backup.
      </p>
    </Submit>
  )
}

function Browse({
  task,
  version,
  restoring,
}: {
  task: BackupTask
  version: VersionInfo
  restoring: boolean
}) {
  const [path, setPath] = useState<BackupItem[]>([])
  const [file, setFile] = useState<BackupItem>()
  const folder = path.at(-1)?.path ?? ''
  const query = useProtection<BackupItem[]>('explore', { ...idOf(task), version: version.id, folder })
  return (
    <>
      <div className="protectPath">
        <button onClick={() => setPath([])}>Backup root</button>
        {path.map((item, i) => (
          <span key={item.path}>
            <ChevronRight aria-hidden="true" />
            <button onClick={() => setPath(path.slice(0, i + 1))}>{item.name}</button>
          </span>
        ))}
      </div>
      <Read query={query}>
        {(items) => (
          <div className="protectScroll">
            {!items.length && <Blank>No files in this folder.</Blank>}
            {items.map((item) => (
              <div className="protectLine" key={item.path}>
                <div>
                  {item.folder ? (
                    <button className="protectLink" onClick={() => setPath([...path, item])}>
                      <Folder />
                      {item.name}
                    </button>
                  ) : (
                    <>
                      <File aria-hidden="true" /> {item.name}
                    </>
                  )}
                  {!item.folder && item.size !== null && <small>{bytes(item.size)}</small>}
                </div>
                {folder && (
                  <button className="btn" disabled={restoring} onClick={() => setFile(item)}>
                    <RotateCcw />
                    Restore
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </Read>
      {file && (
        <Restore task={task} item={file} version={version} folder={folder} close={() => setFile(undefined)} />
      )}
    </>
  )
}

function Timeline({ task, restoring }: { task: BackupTask; restoring: boolean }) {
  const versions = useProtection<VersionInfo[]>('versions', idOf(task))
  const [key, setKey] = useState('')
  return (
    <Read query={versions}>
      {(items) => {
        if (!items.length) return <Blank>No successful versions available to restore.</Blank>
        const version = items.find((v) => v.id === key) ?? items[0]
        return (
          <>
            <div className="protectActions">
              <strong>Backup version</strong>
              <Choice
                label="Backup version"
                value={version.id}
                change={setKey}
                options={items.map((v) => [
                  v.id,
                  (v.name ? when(v.name) : v.id) + (v.locked ? ' · Locked' : ''),
                ])}
              />
            </div>
            <Browse key={version.id} task={task} version={version} restoring={restoring} />
          </>
        )
      }}
    </Read>
  )
}

function TaskInfo({ task, restoring }: { task: BackupTask; restoring: boolean }) {
  const [browse, setBrowse] = useState(false)
  const status = useProtection<TaskStatus>('status', idOf(task), true, 30000)
  return (
    <div className="protectTaskBody">
      <Read query={status}>
        {(s) => (
          <Details
            items={[
              ['Last successful backup', when(s.success || (/^success$/i.test(s.result) ? s.last : ''))],
              ['Next backup', when(s.next)],
              ['Integrity check', when(s.check)],
              ['Encryption', task.encrypted ? 'Enabled' : 'Off'],
            ]}
          />
        )}
      </Read>
      {status.data?.error && status.data.error !== '0' && (
        <p className="protectCaution">
          <CircleAlert />
          Hyper Backup reported error {status.data.error}.
        </p>
      )}
      <div className="protectActions">
        <button className="btn" aria-expanded={browse} onClick={() => setBrowse(!browse)}>
          <RotateCcw />
          {browse ? 'Hide versions' : 'Browse versions'}
        </button>
        <Confirm
          action="run"
          label="Back up now"
          title={'Run ' + task.name + '?'}
          confirm={task.name}
          body={idOf(task)}
          disabled={restoring}
          submitted="Backup requested"
        >
          Use this task’s current source, destination and retention policy.
        </Confirm>
        <Confirm
          action="verify"
          label="Check integrity"
          title={'Check ' + task.name + '?'}
          body={idOf(task)}
          confirm={task.name}
          disabled={restoring}
        >
          This may take several hours and affect NAS performance.
        </Confirm>
      </div>
      {browse && <Timeline task={task} restoring={restoring} />}
    </div>
  )
}

function Backups() {
  const jobs = useProtection<BackupInfo>('tasks', {}, true, 30000)
  const [selected, setSelected] = useState<number | null>()
  return (
    <section>
      <header>
        <h2>Backup tasks</h2>
        <small>Hyper Backup</small>
      </header>
      <Read query={jobs}>
        {({ tasks, restoring }) => (
          <>
            {restoring && (
              <p className="protectCaution">
                Recovery in progress. Wait for it to finish before running another task.
              </p>
            )}
            {!tasks.length && <Blank>No backup tasks. Create one in Hyper Backup.</Blank>}
            {tasks.map((task, i) => {
              const open = task.id !== null && task.id === (selected === undefined ? tasks[0]?.id : selected)
              return (
                <div key={task.id ?? i} className="protectTasks">
                  <div className="protectActions">
                    <button
                      className="protectLink"
                      disabled={task.id === null}
                      aria-expanded={open}
                      onClick={() => setSelected(open ? null : task.id)}
                    >
                      {open ? <ChevronDown /> : <ChevronRight />}
                      <DatabaseBackup />
                      {task.name}
                    </button>
                    {task.encrypted && <LockKeyhole aria-label="Encrypted" />}
                    <small>{when(task.last)}</small>
                    <strong className="protectResult">{nice(task.result || 'No result')}</strong>
                  </div>
                  {open && <TaskInfo task={task} restoring={restoring} />}
                </div>
              )
            })}
          </>
        )}
      </Read>
    </section>
  )
}

const allDays = '0,1,2,3,4,5,6'
const days: [string, string][] = [
  [allDays, 'Daily'],
  ['0', 'Sunday'],
  ['1', 'Monday'],
  ['2', 'Tuesday'],
  ['3', 'Wednesday'],
  ['4', 'Thursday'],
  ['5', 'Friday'],
  ['6', 'Saturday'],
]
function scheduleTime(plan: SharePlan) {
  const { hour, minute } = plan.schedule ?? {}
  return hour != null && minute != null ? [hour, minute].map((n) => String(n).padStart(2, '0')).join(':') : ''
}

function EditSchedule({ plan, share, close }: { plan: SharePlan; share: string; close: () => void }) {
  const [enabled, toggle] = useState(plan.enabled)
  const [time, setTime] = useState(scheduleTime(plan) || '01:00')
  const [day, setDay] = useState(plan.schedule?.days || allDays)
  return (
    <Submit
      title={'Snapshot schedule · ' + share}
      action="saveSchedule"
      label="Save schedule"
      close={close}
      confirm={share}
      body={{ share, enabled, time, days: day, previous: plan }}
      submitted="Snapshot schedule saved"
      disabled={!time}
    >
      <div className="protectActions">
        <Switch checked={enabled} change={toggle} label="Enable snapshot schedule" />
        Enable snapshot schedule
      </div>
      <label>
        Repeat
        <Choice label="Repeat" options={days} value={day} change={setDay} />
      </label>
      <label>
        NAS local time
        <input type="time" required value={time} onChange={(e) => setTime(e.target.value)} />
      </label>
      <p>This will replace the schedule for {share} with one run per selected day.</p>
    </Submit>
  )
}
function Schedule({ share }: { share: string }) {
  const [editing, setEditing] = useState(false)
  const query = useProtection<SharePlan>('schedule', { share })
  return (
    <Read query={query}>
      {(plan) => {
        const day = days.find(([d]) => d === plan.schedule?.days)?.[1]
        const custom = plan.schedule && (!day || !!plan.schedule.repeat || !!plan.schedule.type)
        return (
          <div className="protectLine">
            <div>
              <strong>Automatic snapshots</strong>
              <small>
                {!plan.enabled
                  ? 'Off'
                  : custom || !plan.schedule
                    ? 'Custom schedule'
                    : day + ' at ' + scheduleTime(plan) + ' · NAS time'}
              </small>
            </div>
            {plan.id !== null && !custom ? (
              <button className="btn" onClick={() => setEditing(true)}>
                Edit schedule
              </button>
            ) : (
              <DSMlink app={apps.snapshots[1]} label="Manage schedule" />
            )}
            {editing && <EditSchedule plan={plan} share={share} close={() => setEditing(false)} />}
          </div>
        )
      }}
    </Read>
  )
}

function EditSnapshot({ share, item, close }: { share: string; item: SnapshotInfo; close: () => void }) {
  const [note, setNote] = useState(item.description)
  const [locked, setLocked] = useState(item.locked)
  const [deleting, setDeleting] = useState(false)
  return (
    <Submit
      key={String(deleting)}
      danger={deleting}
      title={(deleting ? 'Delete snapshot · ' : 'Edit snapshot · ') + share}
      action={deleting ? 'deleteSnapshot' : 'editSnapshot'}
      label={deleting ? 'Delete snapshot' : 'Save snapshot'}
      close={close}
      disabled={!deleting && note === item.description && locked === item.locked}
      confirm={deleting ? 'DELETE ' + share : share}
      body={{ share, time: item.time, description: item.description, wasLocked: item.locked, note, locked }}
    >
      <strong>{when(item.time)}</strong>
      {deleting ? (
        <p className="protectCaution">
          This permanently deletes this restore point. The current shared folder will be left intact.
        </p>
      ) : (
        <>
          <label>
            Description
            <input maxLength={128} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          <div className="protectActions">
            <Switch label="Lock snapshot" checked={locked} change={setLocked} />
            Protect from deletion
          </div>
        </>
      )}
      {!item.locked && (
        <div>
          <button className="btn" type="button" onClick={() => setDeleting(!deleting)}>
            {deleting ? 'Back to editing' : 'Delete snapshot…'}
          </button>
        </div>
      )}
    </Submit>
  )
}

function History({ share }: { share: string }) {
  const { session } = useApp()
  const query = useProtection<SnapshotInfo[]>('snapshots', { share })
  const visible = useProtection<boolean>('visibility', { share }, session.mode === 'live')
  const [capture, setCapture] = useState(false)
  const [editing, setEditing] = useState<SnapshotInfo>()
  const [note, setNote] = useState('')
  return (
    <>
      <Schedule share={share} />
      {session.mode === 'live' && (
        <Read query={visible}>
          {(enabled) => (
            <div className="protectLine">
              <div>
                <strong>Snapshot browsing</strong>
                <small>{enabled ? 'Visible in the #snapshot folder' : 'Hidden from the file manager'}</small>
              </div>
              <Confirm
                body={{ share, enabled: !enabled }}
                action="setVisibility"
                confirm={share}
                label={enabled ? 'Hide copies' : 'Show copies'}
                title={'Snapshot visibility · ' + share}
              >
                {enabled
                  ? 'Hide snapshots from the file manager.'
                  : 'Users with access to this share may be able to browse previous versions of files.'}
              </Confirm>
            </div>
          )}
        </Read>
      )}
      <section>
        <header>
          <h2>Snapshots {query.data && '· ' + query.data.length}</h2>
          <div className="protectActions">
            <button
              className="btn primary"
              onClick={() => {
                setNote('')
                setCapture(true)
              }}
            >
              Take snapshot
            </button>
          </div>
        </header>
        <Read query={query}>
          {(items) =>
            items.length ? (
              items.map((s, i) => (
                <div className="protectLine" key={s.time + '-' + i}>
                  <div>
                    <strong>{when(s.time)}</strong>
                    {s.description && <small>{s.description}</small>}
                  </div>
                  {s.locked && <LockKeyhole aria-label="Locked" />}
                  <small>{s.scheduled ? 'Scheduled' : 'Manual'}</small>
                  <div className="protectActions">
                    {!s.immutable && (
                      <button className="btn" onClick={() => setEditing(s)}>
                        Edit snapshot
                      </button>
                    )}
                    {visible.data && (
                      <button
                        className="btn"
                        onClick={() => go('files', '/' + share + '/#snapshot/' + s.time)}
                      >
                        Browse
                      </button>
                    )}
                    <Confirm
                      danger
                      action="rollback"
                      body={{ share, time: s.time, description: s.description }}
                      label="Rollback"
                      title={'Restore all of ' + share + '?'}
                      confirm={'RESTORE ' + share}
                      submitted="Share recovery requested"
                    >
                      <p className="protectCaution">
                        <CircleAlert />
                        This replaces the entire contents of {share} with the version from {when(s.time)}.
                        Newer changes will be lost from the active folder.
                      </p>
                      <p>
                        DSUI will first create a locked safety snapshot. Keep it until you verify recovery,
                        then manage it in Snapshot Replication. Current permissions will be retained.
                      </p>
                    </Confirm>
                  </div>
                </div>
              ))
            ) : (
              <Blank>No snapshots for {share}.</Blank>
            )
          }
        </Read>
        {editing && <EditSnapshot share={share} item={editing} close={() => setEditing(undefined)} />}
        {capture && (
          <Submit
            label="Take snapshot"
            title={'Snapshot · ' + share}
            action="capture"
            confirm={share}
            body={{ share, note }}
            close={() => setCapture(false)}
            submitted="Snapshot requested"
          >
            <label>
              Description (optional)
              <input maxLength={128} value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
          </Submit>
        )}
      </section>
    </>
  )
}
function Snapshots() {
  const { part, data } = useApp()
  const shares = (data.shares ?? []).map((s) => s.name)
  const selected = part.startsWith('snapshots/') ? part.slice('snapshots/'.length) : ''
  const share = selected || shares[0]
  return (
    <Wait forKey="shares">
      {!shares.length ? (
        <Blank>No shared folders.</Blank>
      ) : (
        <>
          <div className="protectActions">
            <strong>Shared folder</strong>
            <Choice
              label="Shared folder"
              value={shares.includes(share) ? share : ''}
              options={shares}
              change={(name) => go('protection', 'snapshots/' + name)}
            />
          </div>
          {shares.includes(share) ? (
            <History key={share} share={share} />
          ) : (
            <Blank>This share is unavailable. Choose a different shared folder.</Blank>
          )}
        </>
      )}
    </Wait>
  )
}

function SyncTasks({ connection }: { connection: SyncConnection }) {
  const query = useProtection<SyncTask[]>('syncTasks', idOf(connection), true, 20000)
  return (
    <Read query={query}>
      {(tasks) =>
        tasks.length ? (
          tasks.map((row) => (
            <div key={row.id} className="protectLine">
              <div>
                <strong>{row.local}</strong>
                <small>
                  {nice(row.direction.toLowerCase())} · {row.remote || '/'}
                </small>
              </div>
              {row.error ? (
                <span className="protectCaution">Error {row.error}</span>
              ) : (
                <span>{syncStatus(row.status)}</span>
              )}
            </div>
          ))
        ) : (
          <Blank>No sync tasks in this connection.</Blank>
        )
      }
    </Read>
  )
}
function syncStatus(value: string) {
  return value === 'uptodate' ? 'Up to date' : nice(value || 'Unknown')
}
function Sync() {
  const query = useProtection<SyncConnection[]>('connections', {}, true, 20000)
  const [selected, setSelected] = useState<number | null>()
  return (
    <section>
      <header>
        <h2>Cloud connections</h2>
      </header>
      <Read query={query}>
        {(connections) =>
          connections.length ? (
            connections.map((item, i) => {
              const open =
                item.id !== null && item.id === (selected === undefined ? connections[0]?.id : selected)
              const paused = /^(pause|paused|suspended)$/i.test(item.status)
              const label = paused ? 'Resume' : 'Pause'
              return (
                <div className="protectTasks" key={item.id ?? i}>
                  <div className="protectActions">
                    <button
                      className="protectLink"
                      aria-expanded={open}
                      disabled={item.id === null}
                      onClick={() => setSelected(open ? null : item.id)}
                    >
                      {open ? <ChevronDown /> : <ChevronRight />}
                      <Cloud />
                      {item.name}
                    </button>
                    <small>
                      {syncStatus(item.status)}
                      {item.pending !== null ? ' · ' + item.pending + ' pending' : ''}
                    </small>
                    <span className="protectResult">
                      <Confirm
                        label={label}
                        title={label + ' ' + item.name + '?'}
                        confirm={item.name}
                        body={{ ...idOf(item), status: item.status }}
                        disabled={!item.name || item.id === null}
                        action={paused ? 'resume' : 'pause'}
                      >
                        {paused
                          ? 'Resume synchronisation for all folders in this connection. Pending changes may include deletions.'
                          : 'Pause all tasks in this connection. Other connections will keep syncing.'}
                      </Confirm>
                    </span>
                  </div>
                  {open && <SyncTasks connection={item} />}
                </div>
              )
            })
          ) : (
            <Blank>No connections. Set up a provider in Cloud Sync.</Blank>
          )
        }
      </Read>
    </section>
  )
}
export default function Protection() {
  const { part } = useApp()
  const tab =
    part === 'sync' ? 'sync' : part === 'snapshots' || part.startsWith('snapshots/') ? 'snapshots' : 'backup'
  const client = useQueryClient()
  return (
    <div className="protectPage">
      <nav className="protectTabs" aria-label="Data protection">
        {Object.entries({ backup: 'Backups', snapshots: 'Snapshots', sync: 'Cloud Sync' }).map(
          ([id, title]) => (
            <a
              key={id}
              href={id === 'backup' ? '#protection' : '#protection/' + id}
              className="btn"
              aria-current={tab === id ? 'page' : undefined}
            >
              {title}
            </a>
          ),
        )}
        <button
          aria-label="Refresh protection"
          className="btn square"
          onClick={() => void client.invalidateQueries({ queryKey: ['detail', 'protection'] })}
        >
          <RefreshCw />
        </button>
        <DSMlink app={apps[tab][1]} label={'Open ' + apps[tab][0]} />
      </nav>
      {tab === 'backup' ? <Backups /> : tab === 'snapshots' ? <Snapshots /> : <Sync />}
    </div>
  )
}

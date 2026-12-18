import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { CircleAlert, Database, HardDrive, Layers } from 'lucide-react'
import { bytes, go, nice } from './format'
import { Choice, Dialog, DSMlink, Status, useApp, Wait } from './ui'
import { Blank, Confirm, Details, Read, Submit, useProtection, when } from './protectionUI'
import type { DriveInfo, PoolInfo, ProtectionStorage, TestLog, TestPlan } from '../server/protection.ts'

const storageApp = 'SYNO.SDS.StorageManager.Instance'

// DSM reports test durations in minutes; long extended tests read better in hours.
function minutes(value?: number | null) {
  if (!value) return '—'
  if (value < 60) return 'About ' + value + ' min'
  const hours = Math.floor(value / 60),
    rest = value % 60
  return 'About ' + hours + ' h' + (rest ? ' ' + rest + ' min' : '')
}

function DriveTest({ drive }: { drive: DriveInfo }) {
  const body = { id: drive.id, revision: drive.revision }
  const log = useProtection<TestLog>('testLog', body, drive.testable, 15000)
  if (!drive.testable) return <Blank>DSM does not currently offer a S.M.A.R.T. test on this drive.</Blank>
  if (!log.data && !log.error)
    return (
      <div aria-label="Loading drive history" role="status" className="drivePending">
        <span />
        <span />
      </div>
    )
  return (
    <Read query={log}>
      {(test) => (
        <>
          <Details
            items={[
              ['Last test result', nice(test.result)],
              [
                'Test status',
                test.testing
                  ? test.remaining === null
                    ? 'In progress'
                    : test.remaining + '% remaining'
                  : 'Idle',
              ],
              ['Quick test takes', minutes(test.quick)],
              ['Extended test takes', minutes(test.extended)],
            ]}
          />
          <div className="protectActions">
            {(test.testing ? ['stop'] : ['quick', 'extend']).map((kind) => {
              const label = kind === 'stop' ? 'Stop test' : kind === 'quick' ? 'Quick test' : 'Extended test'
              return (
                <Confirm
                  key={kind}
                  label={label}
                  title={
                    kind === 'stop'
                      ? 'Stop the S.M.A.R.T. test on ' + drive.name + '?'
                      : 'Start ' +
                        (kind === 'quick' ? 'a quick' : 'an extended') +
                        ' test on ' +
                        drive.name +
                        '?'
                  }
                  action="test"
                  body={{ ...body, kind }}
                  confirm={drive.name}
                  lowRisk
                >
                  {kind === 'stop'
                    ? 'The running test ends without a result. You can start a new one at any time.'
                    : 'Drive performance may be reduced while this S.M.A.R.T. test runs.'}
                </Confirm>
              )
            })}
          </div>
        </>
      )}
    </Read>
  )
}

function ScheduledTests() {
  const tests = useProtection<TestPlan[]>('tests')
  return (
    <section>
      <header>
        <h2>Scheduled drive tests</h2>
        <DSMlink app={storageApp} label="Manage schedules" />
      </header>
      <Read query={tests}>
        {(items) =>
          items.length ? (
            items.map((plan) => (
              <div className="protectLine" key={plan.id || plan.name}>
                <div>
                  <strong>{plan.name}</strong>
                  <small>
                    {plan.enabled === false
                      ? 'Disabled'
                      : plan.next && plan.next !== 'N/A'
                        ? 'Next run · ' + when(plan.next)
                        : 'No next run reported'}
                  </small>
                </div>
                <div className="protectActions">
                  {typeof plan.enabled === 'boolean' && (
                    <Confirm
                      action="toggleTest"
                      label={plan.enabled ? 'Disable' : 'Enable'}
                      title={(plan.enabled ? 'Disable ' : 'Enable ') + plan.name + '?'}
                      confirm={plan.name}
                      body={{ id: plan.id, name: plan.name, enabled: !plan.enabled }}
                      lowRisk
                    >
                      {plan.enabled
                        ? 'Disable future scheduled runs. This leaves any current test running.'
                        : 'Enable scheduled runs with the existing test settings.'}
                    </Confirm>
                  )}
                  {plan.runnable && (
                    <Confirm
                      action="runTest"
                      label="Run now"
                      title={'Run ' + plan.name + ' now?'}
                      confirm={plan.name}
                      body={{ id: plan.id, name: plan.name }}
                      lowRisk
                    >
                      This starts the configured test on every drive in the task.
                    </Confirm>
                  )}
                </div>
              </div>
            ))
          ) : (
            <Blank>No scheduled drive tests. Schedule regular S.M.A.R.T. tests in Storage Manager.</Blank>
          )
        }
      </Read>
    </section>
  )
}

function DriveChange({
  pool,
  drives,
  mode,
  close,
}: {
  pool: PoolInfo
  drives: DriveInfo[]
  mode: 'repair' | 'replace'
  close: () => void
}) {
  const repair = mode === 'repair'
  const title = (repair ? 'Repair RAID' : 'Replace drive') + ' · ' + pool.name
  const members = drives.filter((d) => pool.members.includes(d.id))
  const [source, setSource] = useState('')
  const [target, setTarget] = useState('')
  const selected = members.find((d) => d.id === source)
  const candidates = drives.filter(
    (d) =>
      pool.candidates.includes(d.id) && (repair || (!!selected?.size && !!d.size && d.size >= selected.size)),
  )
  const destination = candidates.find((d) => d.id === target)
  const permitted = repair ? pool.canRepair : pool.canReplace
  if (!permitted || !pool.candidates.length)
    return (
      <Dialog title={title} close={close}>
        <div className="protectStack">
          <Details
            items={[
              ['RAID', nice(pool.raid)],
              ['Status', nice(pool.status)],
              ['Minimum drive size', pool.minimum ? bytes(pool.minimum) : '—'],
              ['Pool members', members.length],
            ]}
          />
          <p>
            {!permitted
              ? repair
                ? 'DSM must report a degraded, repairable pool.'
                : 'DSM must allow replacement on an idle, healthy pool.'
              : 'No compatible unused drive is available. DSM must recognise an unassigned, healthy drive with matching media type and sector format.'}
          </p>
          <p>
            For other configurations, use Storage Manager → Storage → {pool.name} →{' '}
            {repair ? 'Repair' : 'Replace Drive'}.
          </p>
          <div className="protectActions protectEnd">
            <DSMlink app={storageApp} label="Storage Manager" />
            <button className="btn" onClick={close}>
              Close
            </button>
          </div>
        </div>
      </Dialog>
    )
  const choices = (options: DriveInfo[]): [string, string][] => [
    ['', 'Choose a drive'],
    ...options.map((d): [string, string] => [
      d.id,
      d.name + ' · ' + d.model + ' · ' + (d.size ? bytes(d.size) : '—'),
    ]),
  ]
  return (
    <Submit
      action={mode}
      title={title}
      confirm={destination ? 'ERASE ' + destination.name : 'ERASE'}
      danger
      label={repair ? 'Repair pool' : 'Replace drive'}
      close={close}
      disabled={!destination}
      body={{
        id: pool.id,
        revision: pool.revision,
        target: destination?.id,
        targetRevision: destination?.revision,
        source,
        erase: true,
      }}
    >
      {!repair && (
        <label>
          Drive to replace
          <Choice
            label="Drive to replace"
            value={source}
            options={choices(members)}
            change={(value) => {
              setSource(value)
              setTarget('')
            }}
          />
        </label>
      )}
      {(repair || selected) &&
        (candidates.length ? (
          <label>
            Unused destination drive
            <Choice
              label="Unused destination drive"
              value={target}
              options={choices(candidates)}
              change={setTarget}
            />
          </label>
        ) : (
          <Blank>No compatible drive is large enough for this member.</Blank>
        ))}
      {destination && (
        <p className="protectCaution">
          <CircleAlert />
          All data on {destination.name} ({destination.id}) will be erased. Verify the drive bay and your
          backup before proceeding.
        </p>
      )}
      <p>Keep the NAS powered on and all drives connected until Storage Manager confirms completion.</p>
    </Submit>
  )
}

function Pool({ pool, drives }: { pool: PoolInfo; drives: DriveInfo[] }) {
  const [mode, setMode] = useState<'repair' | 'replace'>()
  const running = ['manual_running', 'kernel_running'].includes(pool.scrubbing)
  const paused = pool.scrubbing === 'paused'
  const available =
    pool.canScrub && pool.status.toLowerCase() === 'normal' && !pool.busy && !running && !paused
  const scrub = (kind: string, label: string) => (
    <Confirm
      action="scrub"
      body={{ kind, id: pool.id, revision: pool.revision, status: pool.scrubbing }}
      label={label}
      title={label + ' on ' + pool.name + '?'}
      confirm={pool.name}
      lowRisk
    >
      {kind === 'start' || kind === 'resume'
        ? 'Check data consistency on this pool. Performance may be reduced during the check.'
        : kind === 'pause'
          ? 'Suspend the current manual check.'
          : 'Stop the current check. A new check will start from the beginning.'}
    </Confirm>
  )
  return (
    <section>
      <header>
        <h2>{pool.name}</h2>
        <Status value={pool.status} />
      </header>
      <div className="protectStack protectPool">
        <Details
          items={[
            [
              'RAID',
              nice(pool.raid)
                .replace(/^Raid /, 'RAID ')
                .replace(/^Shr/, 'SHR'),
            ],
            ['Drives', pool.members.length],
            ['Pool capacity', pool.size ? bytes(pool.size) : '—'],
            ['Volumes', pool.volumes.map((v) => v.name).join(', ')],
          ]}
        />
        <div className="protectActions protectStart">
          <button className="btn" onClick={() => setMode('replace')}>
            Replace drive
          </button>
          {(pool.canRepair || !/^normal$/i.test(pool.status)) && (
            <button className="btn" onClick={() => setMode('repair')}>
              Repair RAID
            </button>
          )}
        </div>
        {mode && <DriveChange pool={pool} drives={drives} mode={mode} close={() => setMode(undefined)} />}
      </div>
      <div className="protectLine">
        <div>
          <h3>Data scrubbing</h3>
          <small>Checks the pool for silent data errors and repairs them where possible.</small>
          <small>
            {nice(pool.scrubbing) || 'Unknown'}
            {pool.last ? ' · Last run ' + when(pool.last) : ''}
            {pool.next ? ' · Next ' + when(pool.next) : pool.scheduled === false ? ' · No schedule' : ''}
          </small>
          {!pool.canScrub && !running && !paused && (
            <small>Manual scrubbing is unavailable on this pool.</small>
          )}
          {pool.progress !== null && <progress value={pool.progress} max={100} aria-label="Pool progress" />}
        </div>
        <div className="protectActions">
          {available && scrub('start', 'Run scrub')}
          {running && scrub('pause', 'Pause scrub')}
          {(running || paused) && scrub('cancel', 'Cancel scrub')}
          {paused &&
            (pool.canScrub ? (
              scrub('resume', 'Resume scrub')
            ) : (
              <DSMlink app={storageApp} label="Resume in DSM" />
            ))}
        </div>
      </div>
    </section>
  )
}

export default function Storage() {
  const { session, part, data, read } = useApp()
  const cache = useQueryClient()
  function warmDrive(index: number) {
    const drive = inventory.data?.drives[index]
    if (!drive?.testable) return
    const params = { id: drive.id, revision: drive.revision }
    void cache.prefetchQuery({
      queryKey: ['detail', 'protection', 'testLog', params],
      queryFn: ({ signal }) => read('protection', { action: 'testLog', ...params }, signal),
      staleTime: 10000,
    })
  }
  const admin = session.mode === 'demo' || !!session.admin
  const inventory = useProtection<ProtectionStorage>('storage', {}, admin, 30000)
  const state = inventory.data
  const drives = state?.drives ?? data.storage?.drives ?? []
  const selected = Number(part) - 1
  const drive = drives[selected]
  return (
    <div className="protectPage">
      <section>
        <header>
          <h2>Volumes</h2>
          <div className="protectActions">
            {admin && (
              <>
                <a className="btn" href="#protection">
                  <Layers />
                  Backups &amp; snapshots
                </a>
                <DSMlink app={storageApp} label="Storage Manager" />
              </>
            )}
          </div>
        </header>
        <Wait forKey="storage">
          {data.storage?.volumes.map((v, i) => (
            <div className="protectLine" key={v.path || i}>
              <div>
                <button className="protectLink" onClick={() => go('files')}>
                  <Database />
                  {v.name}
                </button>
                <small>
                  {v.fs} · {bytes(v.used)} used of {bytes(v.total)}
                  {v.total > 0 ? ' (' + Math.round((v.used / v.total) * 100) + '%)' : ''} ·{' '}
                  {bytes(v.total - v.used)} free
                </small>
                {v.total > 0 && (
                  <progress value={v.used} max={v.total} aria-label={'Storage used on ' + v.name} />
                )}
              </div>
              <Status value={v.status} />
            </div>
          ))}
          {!data.storage?.volumes.length && (
            <Blank>No volumes yet. Create a storage pool and volume in Storage Manager.</Blank>
          )}
        </Wait>
      </section>
      {admin ? (
        <Read query={inventory}>
          {(info) =>
            info.pools.length ? (
              info.pools.map((p) => <Pool key={p.revision} pool={p} drives={info.drives} />)
            ) : (
              <Blank>No storage pools found on this NAS.</Blank>
            )
          }
        </Read>
      ) : (
        data.storage?.pools.map((pool) => (
          <section key={pool.name}>
            <header>
              <h2>
                {pool.name} · {nice(pool.raid)}
              </h2>
              <Status value={pool.status} />
            </header>
          </section>
        ))
      )}
      <section>
        <header>
          <h2>
            Drives <small>· {drives.length}</small>
          </h2>
        </header>
        {!drives.length && !inventory.isPending && <Blank>No drives reported.</Blank>}
        {drives.map((d, i) => (
          <div
            className="protectLine driveRow"
            key={i}
            onPointerEnter={() => warmDrive(i)}
            onFocus={() => warmDrive(i)}
          >
            <div>
              <button className="protectLink" onClick={() => go('storage', String(i + 1))}>
                <HardDrive />
                {d.name}
              </button>
              <small>
                {d.model} · {d.size ? bytes(d.size) : '—'}
                {d.temp ? ' · ' + d.temp + '°C' : ''}
              </small>
            </div>
            <div className="protectActions">
              <Status value={d.status} />
              <button className="btn" onClick={() => go('storage', String(i + 1))}>
                {state?.drives[i]?.testing ? 'Testing…' : 'Health'}
              </button>
            </div>
          </div>
        ))}
      </section>
      {admin && <ScheduledTests />}
      {drive && (
        <Dialog title={drive.name} close={() => go('storage')}>
          <div className="protectStack">
            <Details
              items={[
                ['Status', <Status value={drive.status} />],
                ['S.M.A.R.T.', drive.smart],
                ['Bad sectors', state?.drives[selected]?.bad],
                ['Temperature', drive.temp ? drive.temp + '°C' : '—'],
                ['Model', drive.model],
                ['Size', drive.size ? bytes(drive.size) : '—'],
              ]}
            />
            {state?.drives[selected] && (
              <section className="driveTest" aria-label="S.M.A.R.T. test">
                <h3>S.M.A.R.T. test</h3>
                <DriveTest key={state.drives[selected].revision} drive={state.drives[selected]} />
              </section>
            )}
            {admin && (
              <div className="protectActions">
                <DSMlink app={storageApp} label="Storage Manager" />
              </div>
            )}
          </div>
        </Dialog>
      )}
    </div>
  )
}

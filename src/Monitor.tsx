import { AdminLink } from './Admin'
import { PinLink } from './Sidebar'
import './monitor.css'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type UseQueryResult,
} from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, Download, Pause, Play, Search } from 'lucide-react'
import type {
  ContainerImage,
  LogLine,
  LogPage,
  Power,
  ProcessRow,
  Run,
  Task,
  Unit,
  Usage,
} from '../server/monitor.ts'
import {
  Action,
  RowActions,
  type RowAction,
  Choice,
  Dialog,
  DSMlink,
  ErrorBox,
  Skeleton,
  Status,
  useApp,
} from './ui'
import { api, bytes, nice } from './format'

const pct = (n?: number | null) => (n == null ? '—' : Number(n.toFixed(2)) + '%')
const size = (n?: number | null) => (n == null ? '—' : bytes(n))
// Linux process state codes, spelled out.
const states: Record<string, string> = {
  R: 'Running',
  S: 'Sleeping',
  D: 'Waiting on disk',
  I: 'Idle',
  T: 'Stopped',
  t: 'Stopped',
  Z: 'Zombie',
  X: 'Exited',
}
const processState = (code: string) => states[code?.trim()[0]] ?? code
const levels: [RegExp, string, string][] = [
  [/err|crit|emerg|alert/i, 'Error', ' mo-error'],
  [/warn/i, 'Warning', ' mo-alert'],
  [/info|notice/i, 'Info', ''],
  [/debug/i, 'Debug', ''],
]
const dockerApp = 'SYNO.SDS.Docker.Application'
const logApp = 'SYNO.SDS.LogCenter.Instance'

function createSample() {
  const units: Unit[] = ['homepage', 'postgres', 'archiver'].map((name, i) => ({
    name,
    id: 'demo' + i,
    image: ['nginx:stable', 'postgres:17', 'busybox:1.37'][i],
    running: i !== 2,
    status: i === 2 ? 'exited' : 'running',
    up: i === 2 ? '' : 'Up 3 hours',
  }))
  const scheduled: Task[] = ['Recycle bin cleanup', 'Back up shared folders'].map((name, id) => ({
    id,
    name,
    owner: 'admin',
    realOwner: 'admin',
    type: id ? 'backup' : 'cleanup',
    enabled: !id,
    next: 'Tomorrow at 01:00',
    canRun: true,
    canEdit: true,
  }))
  const history = new Map<number, Run[]>([
    [0, [{ start: 'Yesterday 01:00', stop: 'Yesterday 01:06', code: '0', type: 'normal' }]],
  ])
  let power: Power[] = [{ action: 'start', hour: 7, min: 30, enabled: true, weekdays: '1,2,3,4,5' }]
  const now = Date.now()
  return (op: string, b: any): unknown => {
    switch (op) {
      case 'containers':
        return units.map((u) => ({ ...u }))
      case 'resources':
        return units
          .filter((u) => u.running)
          .map((u, i) => ({ name: u.name, cpu: 1.25 + i * 2, memory: (72 + i * 123) * 1024 ** 2 }))
      case 'images':
        return units.map((u, i) => ({
          id: u.id,
          repository: u.image.split(':')[0],
          tags: [u.image.split(':')[1]],
          size: (145 + i * 210) * 1e6,
          created: '2026-05-09',
          update: i === 1,
        }))
      case 'containerAction': {
        const u = units.find((x) => x.id === b.id)!
        u.running = b.action !== 'stop'
        u.status = u.running ? 'running' : 'exited'
        u.up = u.running ? 'Up a few seconds' : ''
        return
      }
      case 'processes':
        return ['synoscgi', 'postgres', 'nginx', 'synoindexd', 'smbd', 'journald', 'systemd'].map(
          (command, i) => ({
            pid: 271 + i,
            command,
            cpu: (9 - i) ** 2 / 10,
            memory: 23e6 * (i + 1),
            shared: 1e6 * (i + 2),
            status: i === 0 ? 'R' : 'S',
          }),
        )
      case 'tasks':
        return scheduled.map((t) => ({ ...t }))
      case 'history':
        return [...(history.get(b.id) ?? [])]
      case 'taskAction': {
        const t = scheduled.find((x) => x.id === b.id)!
        if (b.action === 'run') {
          const time = new Date().toLocaleString()
          history.set(b.id, [
            { start: time, stop: time, type: 'normal', code: '0' },
            ...(history.get(b.id) ?? []),
          ])
        } else t.enabled = b.action === 'enable'
        return
      }
      case 'power':
        return power
      case 'savePower':
        power = b.next
        return power
      case 'logs': {
        const sample: LogLine[] = []
        for (let i = 0; i < 128; i++) {
          const date = new Date(now - i * 3_600_000),
            ts = date.getTime() / 1000
          const message = (
            {
              connection: i % 5 ? 'Connected via SMB' : 'Signed out of DSM',
              filetransfer: i % 2 ? 'Read · /Media/Notes.txt' : 'Write · /Documents/Budget.csv',
              container: b.name + ' · Health check passed',
              system: i % 9 ? 'Drive health check complete' : 'Review pending package updates',
            } as Record<string, string>
          )[b.source]
          const time = date.toLocaleString(),
            user = b.source === 'container' ? 'stdout' : i % 2 ? 'Jamie' : 'System'
          const level =
            b.source === 'filetransfer' ? 'SMB' : b.source === 'system' && i % 9 === 0 ? 'warn' : 'info'
          if (
            ![message, user].join(' ').toLowerCase().includes(b.keyword.toLowerCase()) ||
            b.from > ts ||
            b.to < ts ||
            (b.level && b.level !== level)
          )
            continue
          sample.push({ time, user, message, level })
        }
        return { items: sample.slice(b.offset, b.offset + b.limit), total: sample.length }
      }
      default:
        throw Error('Operation unavailable.')
    }
  }
}

const demos = new WeakMap<object, ReturnType<typeof createSample>>()
function useRequest() {
  const { session } = useApp()
  return async function request<T>(op: string, b: unknown = {}, signal?: AbortSignal): Promise<T> {
    if (session.mode === 'live') return api<T>('monitor/' + op, b, signal)
    if (session.mode !== 'demo') throw Error('Sign in to continue.')
    let model = demos.get(session)
    if (!model) {
      model = createSample()
      demos.set(session, model)
    }
    return model(op, b) as T
  }
}
export function useRead<T>(op: string, body: unknown = {}, poll = 0) {
  const request = useRequest()
  return useQuery({
    queryKey: ['monitor', op, body],
    queryFn: ({ signal }) => request<T>(op, body, signal),
    refetchInterval: poll || false,
    placeholderData: keepPreviousData,
  })
}
function useWrite(op: string) {
  const request = useRequest(),
    client = useQueryClient()
  return useMutation({
    mutationFn: (b: unknown) => request(op, b),
    onSuccess: () => client.invalidateQueries({ queryKey: ['monitor'] }),
  }).mutateAsync
}
function Read<T>({ query, children }: { query: UseQueryResult<T>; children: (data: T) => ReactNode }) {
  if (!query.data)
    return query.error ? (
      <ErrorBox error={query.error.message} retry={() => void query.refetch()} />
    ) : (
      <Skeleton />
    )
  return (
    <div className={'mo-body' + (query.isPlaceholderData ? ' mo-stale' : '')} aria-busy={query.isFetching}>
      {query.error && (
        <p className="mo-warning" role="alert">
          Showing the last loaded data. {query.error.message}{' '}
          <button className="textLink" onClick={() => void query.refetch()}>
            Retry
          </button>
        </p>
      )}
      {children(query.data)}
    </div>
  )
}
function SearchBar({
  value,
  set,
  placeholder,
}: {
  value: string
  set: (v: string) => void
  placeholder: string
}) {
  return (
    <div className="searchField">
      <Search />
      <input
        type="search"
        value={value}
        onChange={(e) => set(e.target.value)}
        aria-label={placeholder}
        placeholder={placeholder}
        maxLength={256}
      />
    </div>
  )
}
function Pages({
  page,
  total,
  step,
  change,
}: {
  page: number
  total: number
  step: number
  change: (p: number) => void
}) {
  const end = Math.max(0, Math.ceil(total / step) - 1)
  if (!total && !page) return null
  return (
    <div className="mo-pagination">
      <small>
        {page * step >= total ? 'No entries' : page * step + 1 + '–' + Math.min(total, (page + 1) * step)} of{' '}
        {total.toLocaleString()}
      </small>
      <button className="icon" aria-label="Previous page" disabled={!page} onClick={() => change(page - 1)}>
        <ChevronLeft />
      </button>
      <button className="icon" aria-label="Next page" disabled={page >= end} onClick={() => change(page + 1)}>
        <ChevronRight />
      </button>
    </div>
  )
}
function Empty({ children = 'No matching entries' }: { children?: ReactNode }) {
  return <p className="mo-empty">{children}</p>
}

function exportLogs(lines: LogLine[], source: string) {
  // Neutralize untrusted names and messages when a spreadsheet opens the CSV.
  function cell(value: string) {
    return '"' + (/^[\s\uFEFF]*[=+@-]|^[\t\r\n]/.test(value) ? "'" : '') + value.replaceAll('"', '""') + '"'
  }
  const content = [
    'Time,Level,User,Message',
    ...lines.map((row) => [row.time, row.level, row.user, row.message].map(cell).join(',')),
  ]
  const url = URL.createObjectURL(new Blob([content.join('\r\n')], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'dsui-' + source + '-' + new Date().toISOString().slice(0, 10) + '.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}

function Logs({ container }: { container?: string }) {
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [source, select] = useState(container ? 'container' : 'system')
  const [draft, edit] = useState(''),
    [keyword, search] = useState('')
  const [level, setLevel] = useState(''),
    [page, jump] = useState(0)
  const [from, setFrom] = useState(''),
    [to, setTo] = useState('')
  const [progress, update] = useState<number | null>(null),
    [failure, fail] = useState('')
  const abort = useRef<AbortController | null>(null)
  const request = useRequest()
  useEffect(() => () => abort.current?.abort(), [])
  useEffect(() => {
    const id = setTimeout(() => {
      search(draft.trim())
      jump(0)
    }, 275)
    return () => clearTimeout(id)
  }, [draft])
  const limit = 50
  const filter = {
    source,
    name: container,
    keyword,
    level,
    from: from ? new Date(from + 'T00:00:00').getTime() / 1000 : undefined,
    to: to ? new Date(to + 'T23:59:59').getTime() / 1000 : undefined,
  }
  const query = useRead<LogPage>('logs', { ...filter, limit, offset: page * limit })
  const exporting = progress !== null
  async function download() {
    const controller = new AbortController()
    abort.current = controller
    fail('')
    update(0)
    try {
      const rows: LogLine[] = []
      let target = Infinity
      while (rows.length < target) {
        const block = await request<LogPage>(
          'logs',
          { ...filter, offset: rows.length, limit: 500 },
          controller.signal,
        )
        target = Math.min(target, block.total)
        if (!block.items.length && rows.length < target)
          throw Error('The log changed during export. Refresh and try again.')
        rows.push(...block.items)
        update(rows.length)
        controller.signal.throwIfAborted()
      }
      exportLogs(rows, source)
    } catch (e) {
      if (!controller.signal.aborted) fail((e as Error).message)
    } finally {
      if (!controller.signal.aborted || abort.current === controller) update(null)
    }
  }
  return (
    <section className="mo-logs">
      <div className="toolbar logSearch">
        {!container && (
          <Choice
            label="Log source"
            value={source}
            options={[
              ['system', 'System'],
              ['connection', 'Connections'],
              ['filetransfer', 'File transfers'],
            ]}
            change={(s) => {
              select(s)
              jump(0)
              setLevel('')
            }}
          />
        )}
        <SearchBar value={draft} set={edit} placeholder="Search log entries" />
        {!container && (
          <button
            className="btn logFilterToggle"
            aria-expanded={filtersOpen}
            onClick={() => setFiltersOpen(!filtersOpen)}
          >
            Filters{from || to || level ? ' (' + [from, to, level].filter(Boolean).length + ')' : ''}
          </button>
        )}
        {exporting ? (
          <button className="btn" onClick={() => abort.current?.abort()}>
            Cancel export ({progress})
          </button>
        ) : (
          <button
            className="btn"
            disabled={!query.data?.total || !!query.error || draft.trim() !== keyword}
            onClick={download}
          >
            <Download />
            Export CSV
          </button>
        )}
      </div>
      {!container && (
        <div className="toolbar mo-filter" data-expanded={filtersOpen}>
          {source !== 'filetransfer' && (
            <Choice
              label="Log level"
              value={level || 'all'}
              options={[
                ['all', 'All levels'],
                ['info', 'Information'],
                ['warn', 'Warnings'],
                ['err', 'Errors'],
              ]}
              change={(s) => {
                jump(0)
                setLevel(s === 'all' ? '' : s)
              }}
            />
          )}
          <label>
            From
            <input
              type="date"
              value={from}
              max={to}
              onChange={(e) => {
                jump(0)
                setFrom(e.target.value)
              }}
            />
          </label>
          <label>
            To
            <input
              type="date"
              value={to}
              min={from}
              onChange={(e) => {
                jump(0)
                setTo(e.target.value)
              }}
            />
          </label>
          {(from || to || level || draft) && (
            <button
              className="textLink"
              onClick={() => {
                setFrom('')
                setTo('')
                edit('')
                search('')
                setLevel('')
                jump(0)
              }}
            >
              Clear filters
            </button>
          )}
        </div>
      )}
      {failure && <ErrorBox error={failure} />}
      <Read query={query}>
        {(data) => (
          <>
            <Pages page={page} total={data.total} step={limit} change={jump} />
            {!data.items.length && (
              <Empty>
                {source === 'filetransfer'
                  ? 'No matching transfers. Review File transfer logs in Control Panel if logging is off.'
                  : keyword || level || from || to
                    ? 'No entries match these filters.'
                    : 'No log entries yet.'}
              </Empty>
            )}
            {data.items.map((l, i) => (
              <div className="mo-entry" key={i}>
                <div>
                  <Level value={l.level} />
                  <time>{l.time}</time>
                  <span>{l.user}</span>
                </div>
                <div>{l.message}</div>
              </div>
            ))}
            {data.items.length > 10 && <Pages page={page} total={data.total} step={limit} change={jump} />}
          </>
        )}
      </Read>
    </section>
  )
}

function Level({ value }: { value: string }) {
  const [, label, tone] = levels.find(([test]) => test.test(value)) ?? [null, nice(value || 'Info'), '']
  return <span className={'mo-level' + tone}>{label}</span>
}

function ContainerActions({
  unit,
  control,
  logs,
}: {
  unit: Unit
  control: (action: string) => Promise<unknown>
  logs: () => void
}) {
  const primary = unit.running ? 'Restart' : 'Start'
  function buttons(start?: () => void, stop?: () => void) {
    const actions: RowAction[] = [{ label: 'Logs', run: logs }]
    if (start) actions.push({ label: primary, run: start })
    if (stop) actions.push({ label: 'Stop', run: stop })
    return <RowActions name={unit.name} actions={actions} />
  }
  if (!unit.id) return buttons()
  return (
    <Action
      label={primary}
      title={primary + ' ' + unit.name + '?'}
      act={() => control(primary.toLowerCase())}
      trigger={(start) =>
        unit.running ? (
          <Action
            danger
            label="Stop"
            title={'Stop ' + unit.name + '?'}
            act={() => control('stop')}
            trigger={(stop) => buttons(start, stop)}
          >
            <p>The container and its services will go offline.</p>
          </Action>
        ) : (
          buttons(start)
        )
      }
    >
      {unit.running && <p>The service will be temporarily interrupted.</p>}
    </Action>
  )
}
function Docker() {
  const { part } = useApp()
  const [q, set] = useState(part.startsWith('docker/') ? part.slice(7) : ''),
    [view, choose] = useState('containers'),
    [logs, show] = useState('')
  const containers = useRead<Unit[]>('containers', {}, 15000)
  const images = useRead<ContainerImage[]>('images')
  const usage = useRead<Usage[]>('resources', {}, 10000)
  const change = useWrite('containerAction')
  const matches = (s: string) => s.toLowerCase().includes(q.toLowerCase())
  return (
    <>
      <div className="toolbar">
        <Choice
          value={view}
          change={choose}
          label="Docker view"
          options={[
            ['containers', 'Containers'],
            ['images', 'Images'],
          ]}
        />
        <SearchBar value={q} set={set} placeholder="Filter by name or image" />
      </div>
      {view === 'containers' ? (
        <Read query={containers}>
          {(items) => {
            const found = items.filter((u) => matches(u.name + ' ' + u.image))
            return (
              <>
                {found.length > 0 && usage.error && (
                  <ErrorBox
                    error={'Usage metrics unavailable. ' + usage.error.message}
                    retry={() => void usage.refetch()}
                  />
                )}
                {!found.length && (
                  <Empty>
                    {items.length
                      ? 'No matching containers'
                      : 'No containers. Open Docker in DSM to create one.'}
                  </Empty>
                )}
                {found.map((unit) => {
                  const sample = usage.data?.find((u) => u.name === unit.name)
                  const control = (action: string) =>
                    change({ name: unit.name, id: unit.id, status: unit.status, action })
                  return (
                    <div key={unit.id || unit.name} className="row containerRow">
                      <div className="rowTitle">
                        <b>{unit.name}</b>
                        <small>{unit.image}</small>
                        <small>{unit.up}</small>
                      </div>
                      <Status value={unit.status} />
                      <div className="mo-metrics">
                        {unit.running && (
                          <>
                            <span>{pct(sample?.cpu)} CPU</span>
                            <span>{size(sample?.memory)} RAM</span>
                          </>
                        )}
                      </div>
                      <div className="inline containerControls">
                        <PinLink id={'monitor/docker/' + unit.name} label={unit.name} />
                        <ContainerActions unit={unit} control={control} logs={() => show(unit.name)} />
                      </div>
                    </div>
                  )
                })}
              </>
            )
          }}
        </Read>
      ) : (
        <Read query={images}>
          {(data) => {
            const items = data.filter((x) => matches(x.repository + ' ' + x.tags.join(' ') + ' ' + x.id))
            return items.length ? (
              items.map((x, i) => (
                <div key={x.id + i} className="row">
                  <div className="rowTitle">
                    <b>{x.repository || x.id}</b>
                    <small>{[x.tags.join(', '), x.created].filter(Boolean).join(' · ')}</small>
                  </div>
                  {x.update && <span className="pill good">Update available</span>}
                  <span className="mo-size">{size(x.size)}</span>
                </div>
              ))
            ) : (
              <Empty>{data.length ? 'No matching images' : 'No images downloaded yet.'}</Empty>
            )
          }}
        </Read>
      )}
      {logs && (
        <Dialog wide title={logs + ' logs'} close={() => show('')}>
          <div className="monitor">
            <Logs container={logs} />
          </div>
        </Dialog>
      )}
    </>
  )
}

function Processes() {
  const { prefs } = useApp()
  const [sort, order] = useState('cpu'),
    [q, set] = useState(''),
    [paused, pause] = useState(false),
    [page, jump] = useState(0)
  const rows = useRead<ProcessRow[]>('processes', {}, paused ? 0 : prefs.interval * 1000)
  return (
    <>
      <div className="toolbar">
        <SearchBar
          placeholder="Process name or PID"
          value={q}
          set={(v) => {
            set(v)
            jump(0)
          }}
        />
        <div className="inline">
          <Choice
            label="Sort processes by"
            value={sort}
            change={(v) => {
              order(v)
              jump(0)
            }}
            options={[
              ['cpu', 'CPU usage'],
              ['memory', 'Private memory'],
              ['shared', 'Shared memory'],
              ['pid', 'PID'],
              ['command', 'Name'],
            ]}
          />
          <button className="btn" aria-pressed={paused} onClick={() => pause(!paused)}>
            {paused ? <Play /> : <Pause />}
            {paused ? 'Resume refresh' : 'Pause refresh'}
          </button>
        </div>
      </div>
      <Read query={rows}>
        {(list) => {
          const items = list
            .filter((p) => (p.pid + ' ' + p.command).toLowerCase().includes(q.toLowerCase()))
            .sort((a, b) => {
              if (sort === 'command') return a.command.localeCompare(b.command)
              if (sort === 'pid') return a.pid - b.pid
              const key = sort as 'cpu' | 'memory' | 'shared'
              return (b[key] ?? -1) - (a[key] ?? -1)
            })
          const limit = 50
          return (
            <>
              <Pages page={page} total={items.length} step={limit} change={jump} />
              <div className="mo-table">
                <table>
                  <thead>
                    <tr>
                      <th>Process</th>
                      <th>PID</th>
                      <th className="mo-text">State</th>
                      <th>CPU</th>
                      <th title="Memory used only by this process">Memory</th>
                      <th title="Memory shared with other processes">Shared</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.slice(page * limit, (page + 1) * limit).map((p) => (
                      <tr key={p.pid}>
                        <td>{p.command}</td>
                        <td>{p.pid}</td>
                        <td className="mo-text" title={p.status}>
                          {processState(p.status)}
                        </td>
                        <td>{pct(p.cpu)}</td>
                        <td>{size(p.memory)}</td>
                        <td>{size(p.shared)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!items.length && (
                <Empty>{q ? 'No processes match “' + q + '”.' : 'No processes reported.'}</Empty>
              )}
              {items.length > 10 && <Pages page={page} total={items.length} step={limit} change={jump} />}
            </>
          )
        }}
      </Read>
    </>
  )
}

export function Monitor() {
  const { part, page: top } = useApp()
  const pages = [
    ['docker', 'Docker'],
    ['processes', 'Processes'],
    ['logs', 'Logs'],
    ['scheduler', 'Task scheduler'],
  ]
  const page =
    top === 'control' && part === 'tasks' ? 'scheduler' : pages.some(([id]) => part === id) ? part : 'docker'
  return (
    <article className="card monitor">
      <div className="mo-bar">
        <nav className="mo-tabs" aria-label="Operations">
          {pages.map(([id, label]) => (
            <a key={id} aria-current={id === page ? 'page' : undefined} href={'#monitor/' + id}>
              {label}
            </a>
          ))}
        </nav>
        {page === 'docker' ? (
          <DSMlink app={dockerApp} label="Open Docker" />
        ) : page === 'logs' ? (
          <DSMlink app={logApp} label="Log Center" />
        ) : page === 'processes' ? (
          <DSMlink app="SYNO.SDS.ResourceMonitor.Instance" label="Resource Monitor" />
        ) : (
          <AdminLink id="tasks" label="Edit schedules in DSM" />
        )}
      </div>
      {page === 'docker' ? (
        <Docker key={part} />
      ) : page === 'logs' ? (
        <Logs />
      ) : page === 'processes' ? (
        <Processes />
      ) : (
        <Scheduler />
      )}
    </article>
  )
}

function Scheduler() {
  const tasks = useRead<Task[]>('tasks', {}, 30000)
  const [task, select] = useState<Task>()
  const change = useWrite('taskAction')
  return (
    <>
      <div className="toolbar mo-end">
        <a className="btn" href="#control/powerSchedule">
          Power schedule
        </a>
      </div>
      <Read query={tasks}>
        {(items) => (
          <>
            {!items.length && (
              <Empty>No scheduled tasks. Create one in Control Panel → Task Scheduler.</Empty>
            )}
            {items.map((t) => (
              <div className="row" key={t.realOwner + t.id}>
                <div className="rowTitle">
                  <b>{t.name}</b>
                  <small>
                    {t.owner} · {nice(t.type || 'task')}
                    {t.enabled ? ' · Next run ' + (t.next || 'not scheduled') : ''}
                  </small>
                </div>
                {!t.enabled && <span className="pill neutral">Disabled</span>}
                <div className="inline">
                  <button className="btn" onClick={() => select(t)}>
                    History
                  </button>
                  {t.canEdit && (
                    <Action
                      title={(t.enabled ? 'Disable ' : 'Enable ') + t.name + '?'}
                      label={t.enabled ? 'Disable' : 'Enable'}
                      act={() => change({ ...t, action: t.enabled ? 'disable' : 'enable' })}
                    />
                  )}
                  {t.canRun && (
                    <Action
                      title={'Run ' + t.name + '?'}
                      label="Run now"
                      act={() => change({ ...t, action: 'run' })}
                    >
                      <p>This will execute the configured task as {t.owner}.</p>
                    </Action>
                  )}
                </div>
              </div>
            ))}
          </>
        )}
      </Read>
      {task && <TaskHistory task={task} close={() => select(undefined)} />}
    </>
  )
}
function TaskHistory({ task, close }: { task: Task; close: () => void }) {
  const history = useRead<Run[]>('history', { id: task.id })
  return (
    <Dialog title={task.name + ' history'} close={close}>
      <Read query={history}>
        {(runs) => (
          <>
            {!runs.length && <Empty>This task has not run yet.</Empty>}
            {runs.map((r, i) => (
              <div className="setting" key={i}>
                <span>
                  {r.start} – {r.stop || 'Running'}
                </span>
                <small className={r.code && r.code !== '0' ? 'danger' : ''}>
                  {!r.stop
                    ? 'Running'
                    : !r.code || r.code === '0'
                      ? r.type && r.type !== 'normal'
                        ? nice(r.type)
                        : 'Completed'
                      : nice(r.type || 'failed') + ' · exit code ' + r.code}
                </small>
              </div>
            ))}
          </>
        )}
      </Read>
    </Dialog>
  )
}

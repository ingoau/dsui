import { useMemo, useState, type PointerEvent } from 'react'
import { ArrowDown, ArrowUpRight, Pause, Play } from 'lucide-react'
import type { Metric } from '../server/model.ts'
import type { ProcessRow } from '../server/monitor.ts'
import { bytes } from './format'
import { useRead } from './Monitor'
import { isAdmin } from './navigation'
import { Choice, ErrorBox, Skeleton, Status, useApp, Wait } from './ui'
import './resources.css'

const titles = { cpu: 'CPU', ram: 'Memory', disk: 'Disk I/O', down: 'Download', up: 'Upload' }
type Field = keyof typeof titles
const fields = Object.keys(titles) as Field[]
const clock = new Intl.DateTimeFormat([], {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})

function format(field: Field, value: number) {
  if (!Number.isFinite(value)) return '—'
  return field === 'down' || field === 'up' ? bytes(value * 1e6) + '/s' : +value.toFixed(1) + '%'
}

function xAt(samples: Metric[], time: number) {
  const start = samples[0].time
  return (time - start) / (samples.at(-1)!.time - start || 1)
}

// Preserve short spikes when drawing a day's samples in a few hundred pixels.
function series(samples: Metric[], field: Field, scale: number) {
  let path = '',
    peak = -Infinity,
    count = 0,
    sum = 0
  let prevX = -1,
    prevY = 0
  function flush() {
    if (prevX >= 0) path += (path && !path.endsWith(' ') ? 'L' : 'M') + prevX + ',' + prevY
  }
  for (const sample of samples) {
    const value = sample[field]
    if (!Number.isFinite(value)) {
      flush()
      if (prevX >= 0) path += ' '
      prevX = -1
      continue
    }
    count++
    sum += value
    peak = Math.max(peak, value)
    const x = Math.round(xAt(samples, sample.time) * 640)
    const y = Math.round(100 - Math.min(1, value / scale) * 100)
    if (x === prevX) prevY = Math.min(prevY, y)
    else {
      flush()
      prevX = x
      prevY = y
    }
  }
  flush()
  return { path, peak, average: sum / count, count, scale }
}

function timeline(samples: Metric[]) {
  let bandwidth = 0.001
  for (const { up, down } of samples) bandwidth = Math.max(bandwidth, up || 0, down || 0)
  return fields.map((field) => ({
    field,
    ...series(samples, field, field === 'down' || field === 'up' ? bandwidth : 100),
  }))
}

function Charts() {
  const { data, errors, refresh } = useApp()
  const [range, setRange] = useState('60')
  const [paused, pause] = useState<Metric[]>()
  const [cursor, inspect] = useState<number>()
  const source = paused ?? data.metrics
  const samples = useMemo(() => {
    const cutoff = (source?.at(-1)?.time ?? 0) - Number(range) * 60000
    return source?.filter((s) => s.time >= cutoff) ?? []
  }, [source, range])
  const charts = useMemo(() => timeline(samples), [samples])
  if (!paused && errors.metrics) return <ErrorBox error={errors.metrics} retry={() => refresh('metrics')} />
  if (!source) return <Skeleton variant="chart" />
  if (!samples.length) return <div className="empty">No resource samples available.</div>

  const last = samples.length - 1
  const index = cursor === undefined ? last : Math.min(cursor, last)
  const point = samples[index]
  const left = xAt(samples, point.time) * 100 + '%'
  function inspectPointer(event: PointerEvent<HTMLDivElement>) {
    const { left, width } = event.currentTarget.getBoundingClientRect()
    const fraction = (event.clientX - left) / width
    const start = samples[0].time
    const target = start + fraction * (samples[last].time - start)
    let low = 0,
      high = last
    while (low < high) {
      const mid = (low + high) >> 1
      if (samples[mid].time < target) low = mid + 1
      else high = mid
    }
    inspect(low > 0 && target - samples[low - 1].time < samples[low].time - target ? low - 1 : low)
  }
  return (
    <>
      <div className="rmTools">
        <span>
          {paused ? 'Paused' : cursor == null ? 'Latest' : 'Sample'} <time>{clock.format(point.time)}</time>
        </span>
        <button
          className="btn square"
          title={paused ? 'Resume charts' : 'Pause charts'}
          aria-label={paused ? 'Resume charts' : 'Pause charts'}
          onClick={() => {
            inspect(undefined)
            pause(paused ? undefined : source)
          }}
        >
          {paused ? <Play /> : <Pause />}
        </button>
        <Choice
          label="Time range"
          value={range}
          change={(v) => {
            setRange(v)
            inspect(undefined)
          }}
          options={[
            ['5', 'Last 5 min'],
            ['15', 'Last 15 min'],
            ['60', 'Last hour'],
            ['360', 'Last 6 hours'],
            ['1440', 'Last 24 hours'],
          ]}
        />
      </div>
      <div className="rmCharts">
        {charts.map(({ field, path, average, peak, count, scale }) => (
          <section key={field} className="rmPlot">
            <div className="rmReading">
              <h2>{titles[field]}</h2>
              <strong>{format(field, point[field])}</strong>
            </div>
            {count > 1 ? (
              <>
                <div
                  className="rmTrack"
                  role="slider"
                  tabIndex={0}
                  aria-label={'Inspect ' + titles[field]}
                  aria-valuemin={0}
                  aria-valuemax={last}
                  aria-valuenow={index}
                  aria-valuetext={clock.format(point.time) + ', ' + format(field, point[field])}
                  onKeyDown={(e) => {
                    const position: Record<string, number> = {
                      ArrowRight: index + 1,
                      ArrowUp: index + 1,
                      ArrowLeft: index - 1,
                      ArrowDown: index - 1,
                      Home: 0,
                      End: last,
                    }
                    if (e.key === 'Escape') inspect(undefined)
                    if (!Object.hasOwn(position, e.key)) return
                    e.preventDefault()
                    inspect(Math.max(0, Math.min(last, position[e.key])))
                  }}
                  onBlur={() => inspect(undefined)}
                  onPointerDown={inspectPointer}
                  onPointerMove={inspectPointer}
                  onPointerCancel={() => inspect(undefined)}
                  onPointerLeave={(e) => {
                    if (e.pointerType !== 'touch') inspect(undefined)
                  }}
                >
                  <svg viewBox="0 0 640 100" preserveAspectRatio="none" aria-hidden="true">
                    <path
                      d={path}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.7"
                      vectorEffect="non-scaling-stroke"
                      strokeLinejoin="round"
                    />
                  </svg>
                  <span className="rmScale" aria-hidden="true">
                    {format(field, scale)}
                  </span>
                  {cursor !== undefined && (
                    <span className="rmCursor" style={{ left }}>
                      {Number.isFinite(point[field]) && (
                        <span style={{ top: 100 - Math.min(1, point[field] / scale) * 100 + '%' }} />
                      )}
                    </span>
                  )}
                </div>
                <div className="rmAxis">
                  <time>{clock.format(samples[0].time)}</time>
                  {cursor !== undefined && <b>{clock.format(point.time)}</b>}
                  <time>{clock.format(samples[last].time)}</time>
                </div>
                <div className="rmStats">
                  <span>
                    Avg <b>{format(field, average)}</b>
                  </span>
                  <span>
                    Peak <b>{format(field, peak)}</b>
                  </span>
                </div>
              </>
            ) : (
              <div className="rmPlaceholder">{count ? 'Collecting samples…' : 'No data reported'}</div>
            )}
          </section>
        ))}
      </div>
    </>
  )
}

function TopProcesses() {
  const { prefs } = useApp()
  const [order, sort] = useState<'cpu' | 'memory'>('cpu')
  const query = useRead<ProcessRow[]>('processes', {}, prefs.interval * 1000)
  const rows = query.data
    ?.slice()
    .sort((a, b) => (b[order] ?? -1) - (a[order] ?? -1))
    .slice(0, 5)
  return (
    <section aria-label="Top processes">
      <header>
        <h2>Top processes</h2>
        <a href="#monitor/processes" className="textLink">
          All processes <ArrowUpRight />
        </a>
      </header>
      {query.error ? (
        <ErrorBox error={query.error.message} retry={() => void query.refetch()} />
      ) : !rows ? (
        <Skeleton />
      ) : !rows.length ? (
        <p>No processes reported.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Process</th>
              <th>PID</th>
              {(['cpu', 'memory'] as const).map((key) => (
                <th key={key} aria-sort={order === key ? 'descending' : 'none'}>
                  <button onClick={() => sort(key)}>
                    {order === key && <ArrowDown />}
                    {key === 'cpu' ? 'CPU' : 'Memory'}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.pid}>
                <td title={p.command}>{p.command}</td>
                <td>{p.pid}</td>
                <td>{p.cpu == null ? '—' : format('cpu', p.cpu)}</td>
                <td>{p.memory == null ? '—' : bytes(p.memory)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}

function Connections() {
  const { data } = useApp()
  return (
    <section aria-label="Network and connected clients">
      <header>
        <h2>Interfaces</h2>
        <a href="#network" className="textLink">
          Network <ArrowUpRight />
        </a>
      </header>
      <Wait forKey="interfaces">
        {data.interfaces?.length ? (
          <div className="rmList">
            {data.interfaces.map((n, i) => (
              <div className="rmClient" key={i}>
                <b>{n.name}</b>
                <span title={n.ip ? undefined : 'MAC address'}>{n.ip || n.mac}</span>
                <span>{n.speed}</span>
                <Status value={n.status} />
              </div>
            ))}
          </div>
        ) : (
          <p>No interfaces reported.</p>
        )}
      </Wait>
      <header>
        <h2>Connected clients {!!data.connections?.length && <small>· {data.connections.length}</small>}</h2>
      </header>
      <Wait forKey="connections">
        {data.connections?.length ? (
          <div className="rmList">
            {data.connections.map((c, i) => (
              <div className="rmClient" key={i}>
                <b>{c.user}</b>
                <span>{c.ip}</span>
                <span>{c.protocol}</span>
                <span title="Connected since">{c.time}</span>
              </div>
            ))}
          </div>
        ) : (
          <p>No active connections.</p>
        )}
      </Wait>
    </section>
  )
}

export default function Resources() {
  const { data, session } = useApp()
  const system = data.system
  const processes =
    session.mode === 'demo' || !session.apis || session.apis.includes('SYNO.Core.System.Process')
  return (
    <div className="resourceMonitor">
      <Charts />
      {system && (
        <a className="rmDevice" href="#system">
          <strong>
            {system.model || system.name} <ArrowUpRight />
          </strong>
          <span>{system.cpu}</span>
          {!!system.ram && <span>{bytes(system.ram)} RAM</span>}
          {!!system.temp && <span>{system.temp} °C</span>}
          {system.uptime && <span>Up {system.uptime}</span>}
        </a>
      )}
      {isAdmin(session) && (
        <div className="rmDetails">
          {processes && <TopProcesses />}
          <Connections />
        </div>
      )}
    </div>
  )
}

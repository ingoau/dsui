import { ArrowUp, ArrowDown, FolderClosed, Plus } from 'lucide-react'
import { useState, useId, type ReactNode } from 'react'
import {
  Activity,
  ArrowDownLeft,
  ArrowUpRight,
  ArrowRight,
  Check,
  Cpu,
  MemoryStick,
  HardDrive,
  Clock3,
  Thermometer,
  MonitorCog,
  Server,
  LogIn,
  ShieldCheck,
  FolderPlus,
  CloudCheck,
  TriangleAlert,
} from 'lucide-react'
import type { Metric, Log } from '../server/model.ts'
import { useApp, Wait, CardHead, Choice, Skeleton } from './ui'
import { ago, bytes, go, health } from './format'
import './dashboard.css'

export function HealthCard() {
  const {
    data: { system: s, storage },
    errors,
  } = useApp()
  const checking = !storage && !errors.storage
  const healthy =
    !s?.temperatureWarning &&
    storage &&
    !errors.storage &&
    storage.volumes.length &&
    storage.drives.every((d) => health(d.status) && (!d.smart || health(d.smart))) &&
    storage.volumes.every((v) => health(v.status)) &&
    storage.pools.every((p) => health(p.status))
  return (
    <article className="card healthCard">
      <CardHead title="System health" to="system" />
      <Wait forKey="system">
        {s && (
          <>
            {/* Storage drives the verdict, so stay neutral until it has loaded rather than flag a false alert. */}
            {!s.temperatureWarning && checking ? (
              <button className="healthState pending" onClick={() => go('system')} aria-busy="true">
                <Clock3 />
                Checking storage…
              </button>
            ) : (
              <button
                className={'healthState ' + (healthy ? '' : errors.storage ? 'pending' : 'caution')}
                onClick={() => go(errors.storage && !s.temperatureWarning ? 'storage' : 'system')}
              >
                {healthy ? <Check /> : <TriangleAlert />}
                {healthy
                  ? 'Healthy'
                  : s.temperatureWarning
                    ? 'Temperature alert'
                    : errors.storage
                      ? 'Storage status unavailable'
                      : 'Check storage'}
              </button>
            )}
            <div className="healthDetails">
              <div className="specs">
                {[
                  [Server, 'Model', s.model],
                  [MonitorCog, 'DSM version', s.version],
                  [Clock3, 'Uptime', s.uptime],
                  [Thermometer, 'Temperature', s.temp ? s.temp + ' °C' : '—'],
                ].map(([Icon, label, value]: any) => (
                  <div key={label}>
                    <Icon />
                    {label}
                    <b>{value || '—'}</b>
                  </div>
                ))}
              </div>
              {storage && storage.drives.length > 0 && (
                <div className="driveStatus">
                  <button onClick={() => go('storage')}>
                    <b>Drives</b>
                    <small>{storage.drives.length} installed</small>
                  </button>
                  <div
                    className="driveGrid"
                    style={{
                      gridTemplateColumns: 'repeat(' + Math.min(storage.drives.length, 4) + ',1fr)',
                    }}
                  >
                    {storage.drives.map((d, i) => {
                      const ok = health(d.status) && (!d.smart || health(d.smart))
                      return (
                        <button
                          key={d.name + i}
                          className={ok ? 'ok' : 'warn'}
                          onClick={() => go('storage', String(i + 1))}
                          title={[d.name, d.status, d.temp ? d.temp + ' °C' : ''].join(' · ')}
                          aria-label={d.name + ' ' + d.status}
                        >
                          <i />
                          {i + 1}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </Wait>
    </article>
  )
}

export function StorageCard() {
  const {
    data: { storage, shares },
  } = useApp()
  const total = storage?.volumes.reduce((sum, v) => sum + v.total, 0) || 0
  const used = storage?.volumes.reduce((sum, v) => sum + v.used, 0) || 0
  const listed = (shares ?? []).filter((s) => s.used && s.used > 0).sort((a, b) => b.used! - a.used!)
  const sum = listed.reduce((n, s) => n + s.used!, 0)
  const display = sum <= used ? listed.slice(0, listed.length > 3 || used - sum > total * 0.001 ? 2 : 3) : []
  const remainder = used - display.reduce((n, s) => n + s.used!, 0)
  const rows = [
    ...display.map((s) => ({ name: s.name, value: s.used!, path: s.name })),
    ...(remainder > total * 0.001
      ? [{ name: display.length ? 'Other' : 'Used space', value: remainder, path: '' }]
      : []),
    { name: 'Available', value: Math.max(0, total - used), path: '' },
  ]
  const colors = ['var(--teal)', 'var(--blue)', 'var(--gold)']
  let offset = 0
  return (
    <article className="card storageCard">
      <CardHead title="Storage" to="storage">
        <span className="muted small">{bytes(total)} total</span>
      </CardHead>
      <Wait forKey="storage">
        {total ? (
          <div className="storageBody">
            <button className="donut" onClick={() => go('storage')} aria-label="View storage details">
              <svg viewBox="0 0 120 120">
                <circle cx="60" cy="60" r="52" fill="none" stroke="var(--track)" strokeWidth="14" />
                {rows.map((r, i) => {
                  const start = offset
                  const fraction = (r.value / total) * 100
                  offset += fraction
                  return (
                    <circle
                      key={i}
                      cx="60"
                      cy="60"
                      r="52"
                      fill="none"
                      pathLength="100"
                      stroke={i === rows.length - 1 ? 'var(--track)' : colors[i]}
                      strokeWidth="14.2"
                      strokeDasharray={Math.max(0, fraction - 0.44) + ' 100'}
                      strokeDashoffset={-start}
                      transform="rotate(-90 60 60)"
                    />
                  )
                })}
                {rows.length > 1 &&
                  rows.map((r, i) => {
                    const start = (rows.slice(0, i).reduce((n, row) => n + row.value, 0) / total) * 360
                    return (
                      <path
                        key={r.name + i}
                        d="M60 0 V17"
                        stroke="var(--card)"
                        strokeWidth="1.65"
                        transform={'rotate(' + start + ' 60 60)'}
                      />
                    )
                  })}
              </svg>
              <strong>{Math.round((100 * used) / total)}%</strong>
              <span>Used</span>
            </button>
            <div className="legend">
              {rows.map((r, i) => (
                <button key={i} onClick={() => (r.path ? go('files', '/' + r.path) : go('storage'))}>
                  <i style={{ background: i === rows.length - 1 ? 'var(--track)' : colors[i] }} />
                  <span>{r.name}</span>
                  <b>{bytes(r.value)}</b>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="empty">No volumes found</div>
        )}
      </Wait>
    </article>
  )
}
function path(values: number[], max: number, w: number, h: number) {
  const step = w / Math.max(1, values.length - 1)
  const points = values.map((v, i) => [i * step, h - (h * (v || 0)) / (max || 1)])
  return points
    .map(([x, y], i) => {
      if (!i) return 'M0 ' + y
      const [px, py] = points[i - 1]
      return 'C' + (px + step * 0.42) + ' ' + py + ' ' + (x - step * 0.42) + ' ' + y + ' ' + x + ' ' + y
    })
    .join(' ')
}
function series(list: Metric[], key: keyof Metric, count: number) {
  const step = Math.max(1, list.length / count)
  return Array.from(
    { length: Math.min(list.length, count) },
    (_, i) => list[Math.min(list.length - 1, Math.floor((i + 1) * step) - 1)][key],
  )
}
function speed(value: number) {
  if (!Number.isFinite(value)) return '—'
  const n = value >= 1 || value === 0 ? value : value * 1000
  return (
    <>
      {n.toFixed(1)} <small>{value >= 1 || value === 0 ? 'MB/s' : 'KB/s'}</small>
    </>
  )
}
const timeLabel = (v: number) =>
  new Date(v).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
export function Traffic() {
  const { data } = useApp()
  const [minutes, range] = useState(60),
    [hover, setHover] = useState<number>()
  const metrics = data.metrics ?? [],
    last = metrics.at(-1)
  const items = metrics.filter((v) => v.time >= (last?.time || 0) - minutes * 60000)
  const up = series(items, 'up', 76),
    down = series(items, 'down', 76)
  const peak = Math.max(...up, ...down, 0.001)
  const step = 10 ** Math.floor(Math.log10(peak / 4)) / 2
  const max = 4 * Math.ceil(peak / 4 / step) * step
  const id = useId()
  const pointer = hover === undefined ? undefined : items[Math.round(hover * (items.length - 1))]
  const label = (n: number) => +(n * (max < 1 ? 1000 : 1)).toPrecision(3)
  return (
    <article className="card traffic">
      <CardHead title="Network traffic" to="resources">
        <Choice
          mini
          label="Time range"
          value={String(minutes)}
          change={(v) => range(Number(v))}
          options={[5, 15, 60, 360, 1440].map((n) => [
            String(n),
            n === 60 ? 'Last hour' : 'Last ' + (n < 60 ? n + ' min' : n / 60 + ' hours'),
          ])}
        />
      </CardHead>
      <Wait forKey="metrics">
        {last && (
          <>
            <div className="readings">
              <div>
                <span>
                  <ArrowDownLeft />
                  Download
                </span>
                <strong>{speed(last.down)}</strong>
              </div>
              <div>
                <span>
                  <ArrowUpRight />
                  Upload
                </span>
                <strong>{speed(last.up)}</strong>
              </div>
            </div>
            {items.length < 2 ? (
              <div className="empty">Collecting traffic samples…</div>
            ) : (
              <div
                className="plot"
                onPointerLeave={() => setHover(undefined)}
                onPointerMove={(e) => {
                  const b = e.currentTarget.getBoundingClientRect()
                  setHover(Math.min(1, Math.max(0, (e.clientX - b.left) / b.width)))
                }}
              >
                {[0, 1, 2, 3, 4].map((n) => (
                  <div className="gridline" key={n} style={{ top: n * 25 + '%' }}>
                    <span>{label(max * (1 - n / 4))}</span>
                  </div>
                ))}
                <svg preserveAspectRatio="none" viewBox="0 0 500 140">
                  {[
                    [down, 'var(--teal)'],
                    [up, 'var(--blue)'],
                  ].map(([values, color], i) => {
                    const line = path(values as number[], max, 500, 140)
                    return (
                      <g key={i} fill="none">
                        <defs>
                          <linearGradient id={id + i} x2="0" y2="1">
                            <stop offset="0%" stopColor={String(color)} stopOpacity=".22" />
                            <stop offset="100%" stopColor={String(color)} stopOpacity=".015" />
                          </linearGradient>
                        </defs>
                        <path d={line + 'L500 140H0Z'} fill={'url(#' + id + i + ')'} />
                        <path
                          d={line}
                          stroke={String(color)}
                          vectorEffect="non-scaling-stroke"
                          strokeWidth="2.15"
                          strokeLinejoin="round"
                        />
                      </g>
                    )
                  })}
                </svg>
                <div className="times">
                  {[0, 0.2, 0.4, 0.6, 0.8, 1].map((n) => (
                    <span key={n}>
                      {n === 1 ? 'Now' : timeLabel(items[Math.round((items.length - 1) * n)].time)}
                    </span>
                  ))}
                </div>
                {pointer && (
                  <div className="tracker" style={{ left: hover! * 100 + '%' }}>
                    <div style={hover! > 0.55 ? { right: 4 } : { left: 4 }}>
                      <b>{timeLabel(pointer.time)}</b>
                      <br />↓ {speed(pointer.down)}
                      <br />↑ {speed(pointer.up)}
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </Wait>
    </article>
  )
}

export function Resources() {
  const {
    data: { metrics, system },
  } = useApp()
  const last = metrics?.at(-1)
  const id = useId()
  return (
    <article className="card resources">
      <CardHead title="System resources" to="resources" />
      <Wait forKey="metrics">
        {last && (
          <div className="resourceList">
            {(['cpu', 'ram', 'disk'] as const).map((key, i) => {
              const Icon = [Cpu, MemoryStick, HardDrive][i],
                color = ['var(--teal)', 'var(--blue)', 'var(--gold)'][i]

              const list = series(metrics!.slice(-45), key, 40)
              const line = path(list, Math.max(1, ...list) * 1.18, 150, 44)
              return (
                <button key={key} onClick={() => go('resources', key)}>
                  <span className="resourceIcon" style={{ color }}>
                    <Icon />
                  </span>
                  <div>
                    <span>{['CPU', 'Memory', 'Disk activity'][i]}</span>
                    <strong>
                      {last[key] == null || !Number.isFinite(last[key]) ? '—' : Math.round(last[key]) + '%'}
                      {i === 1 && !!system?.ram && <small> of {bytes(system.ram)}</small>}
                    </strong>
                  </div>
                  {list.length > 1 && last[key] != null && (
                    <svg viewBox="0 0 150 44" preserveAspectRatio="none">
                      <defs>
                        <linearGradient id={id + i} x2="0" y2="1">
                          <stop stopColor={color} stopOpacity=".2" />
                          <stop offset="100%" stopColor={color} stopOpacity=".02" />
                        </linearGradient>
                      </defs>
                      <path d={line + 'L150 44H0Z'} fill={'url(#' + id + i + ')'} />
                      <path
                        d={line}
                        fill="none"
                        stroke={color}
                        vectorEffect="non-scaling-stroke"
                        strokeWidth="1.9"
                      />
                    </svg>
                  )}
                </button>
              )
            })}
          </div>
        )}
      </Wait>
    </article>
  )
}
export function ActivityRow({
  entry: l,
  visible = (id) => id !== 'level',
}: {
  entry: Log
  visible?: (id: string) => boolean
}) {
  const Icon = /warn|err/.test(l.level)
    ? TriangleAlert
    : /backup/i.test(l.message)
      ? CloudCheck
      : /sign|login/i.test(l.message)
        ? LogIn
        : /folder/i.test(l.message)
          ? FolderPlus
          : /test|security/i.test(l.message)
            ? ShieldCheck
            : Activity
  return (
    <div className="activityRow">
      <span className={'activityIcon ' + (Icon === TriangleAlert ? 'warn' : '')}>
        <Icon />
      </span>
      <div>
        <b>{l.message}</b>
        {(visible('user') || visible('level')) && (
          <small>
            {[visible('user') && l.user, visible('level') && l.level].filter(Boolean).join(' · ')}
          </small>
        )}
      </div>
      {visible('time') && <time title={new Date(l.time).toLocaleString()}>{ago(l.time)}</time>}
    </div>
  )
}
function ActivityCard() {
  const { data } = useApp()
  return (
    <section className="dsActivity">
      <div className="toolRow">
        <h2>Recent activity</h2>
        <a href="#activity">
          View all <ArrowRight />
        </a>
      </div>
      <Wait forKey="logs">
        {data.logs?.length ? (
          data.logs.slice(0, 4).map((l, i) => <ActivityRow entry={l} key={l.time + ':' + i} />)
        ) : (
          <p className="dashNote">No activity recorded yet</p>
        )}
      </Wait>
    </section>
  )
}
const clean = (path: string) => path.split('/').filter(Boolean).join('/')
/**
 * Folder pins in sidebar order: `pinOrder` holds the sidebar's arrangement (`files//<path>` beside app
 * ids), and pins it does not mention yet follow in the order they were added. Nested paths are kept and
 * matched on their top-level shared folder, so a pin whose share is gone (or hidden) drops out quietly.
 */
export function quickFolders(pins: string[], order: string[], shares: { name: string }[] = []) {
  const pinned = new Set(pins.map(clean).filter(Boolean))
  const ordered = order.filter((id) => id.startsWith('files//')).map((id) => clean(id.slice(7)))
  const names = new Set(shares.map((s) => s.name))
  return [...new Set([...ordered.filter((p) => pinned.has(p)), ...pinned])].filter((p) =>
    names.has(p.split('/')[0]),
  )
}
function QuickAccess() {
  const { data, prefs, modal } = useApp()
  const folders = quickFolders(prefs.pins, prefs.pinOrder, data.shares)
  const add = (
    <button className="quickAdd" onClick={() => modal('addpin')}>
      <Plus />
      Add folder
    </button>
  )
  return (
    <section className="dsQuick">
      <div className="toolRow">
        <h2>Quick access</h2>
        {folders.length > 0 && add}
      </div>
      <Wait forKey="shares">
        {folders.length ? (
          <div className="quickList">
            {folders.map((path) => {
              const parts = path.split('/')
              const share = data.shares?.find((s) => s.name === parts[0])
              return (
                <button key={path} onClick={() => go('files', '/' + path)} title={'/' + path}>
                  <FolderClosed />
                  <b>{parts.at(-1)}</b>
                  <small>
                    {parts.length > 1
                      ? parts.slice(0, -1).join(' / ')
                      : share?.description || 'Shared folder'}
                  </small>
                  <ArrowUpRight />
                </button>
              )
            })}
          </div>
        ) : (
          <div className="quickEmpty">
            <p className="dashNote">Pin folders from Files or the sidebar to open them from here.</p>
            {add}
          </div>
        )}
      </Wait>
    </section>
  )
}
function Capacity() {
  const { data } = useApp()
  const volumes = data.storage?.volumes || []
  const used = volumes.reduce((n, v) => n + v.used, 0)
  const total = volumes.reduce((n, v) => n + v.total, 0)
  const ratio = total ? used / total : 0
  return (
    <section className="capacityMatrix">
      <Wait forKey="storage">
        {total ? (
          <>
            <div>
              <h2>
                <a href="#storage">
                  Capacity
                  <ArrowUpRight aria-hidden="true" />
                </a>
              </h2>
              <strong>
                {(ratio * 100).toFixed(1)}
                <span>%</span>
              </strong>
              <div>
                {bytes(used)} used <small> / </small> {bytes(total)}
              </div>
            </div>
            <div className="matrixBars" aria-hidden="true">
              {Array.from({ length: 200 }, (_, i) => (
                <i key={i} className={i < Math.round(200 * ratio) ? 'used' : ''} />
              ))}
            </div>
          </>
        ) : (
          <p>No mounted volumes</p>
        )}
      </Wait>
    </section>
  )
}
function TrafficBars() {
  const { data } = useApp()
  const [range, choose] = useState('60')
  const samples = data.metrics || []
  const last = samples.at(-1)
  const list = samples.filter((v) => v.time >= (last?.time ?? 0) - Number(range) * 60000)
  const down = series(list, 'down', 43),
    up = series(list, 'up', 43)
  const peak = Math.max(...down, ...up, 0.001)
  const [pointer, point] = useState<number>()
  const sample = pointer === undefined ? last : list[Math.round(pointer * (list.length - 1))] || last
  return (
    <section className="dsTraffic">
      <div className="toolRow">
        <h2>
          <a href="#history">
            Traffic
            <ArrowUpRight aria-hidden="true" />
          </a>
        </h2>
        <Choice
          mini
          label="Time range"
          value={range}
          change={choose}
          options={[
            ['5', 'Last 5 min'],
            ['15', 'Last 15 min'],
            ['60', 'Last hour'],
            ['360', 'Last 6 hours'],
            ['1440', 'Last 24 hours'],
          ]}
        />
      </div>
      <Wait forKey="metrics">
        {!sample ? (
          <p className="dashNote">Collecting traffic samples…</p>
        ) : (
          <>
            <div className="trafficLegend">
              <b>
                <ArrowDown />
                {speed(sample.down)}
              </b>
              <b>
                <ArrowUp />
                {speed(sample.up)}
              </b>
              {pointer !== undefined && <small>{timeLabel(sample.time)}</small>}
            </div>
            <div
              className="trafficBars"
              onPointerLeave={() => point(undefined)}
              onPointerMove={(e) => {
                const r = e.currentTarget.getBoundingClientRect()
                point((e.clientX - r.x) / r.width)
              }}
            >
              {down.map((v, i) => (
                <div
                  key={i}
                  style={{
                    opacity: pointer === undefined || Math.round(pointer * (down.length - 1)) === i ? 1 : 0.5,
                  }}
                >
                  <i style={{ height: Math.max(0.7, (v * 59) / peak) + '%' }} />
                  <i style={{ height: Math.max(0.7, (up[i] * 34) / peak) + '%' }} />
                </div>
              ))}
            </div>
            <div className="toolRow">
              {down.length > 1 ? (
                [0, 0.25, 0.5, 0.75, 1].map((n) => (
                  <small key={n}>{timeLabel(list[Math.round((list.length - 1) * n)].time)}</small>
                ))
              ) : (
                <small>Collecting traffic samples…</small>
              )}
            </div>
          </>
        )}
      </Wait>
    </section>
  )
}
const percent = (n?: number) => (n == null || !Number.isFinite(n) ? '—' : Math.round(n) + '%')
function Readings() {
  const { data, errors } = useApp()
  const m = data.metrics?.at(-1),
    drives = data.storage?.drives
  // Until a resource has answered, show a placeholder rather than a dash that reads as "no value".
  const pending = (key: 'metrics' | 'storage' | 'system') => !data[key] && !errors[key]
  const rows: [string, ReactNode][] = [
    ['CPU', pending('metrics') ? null : percent(m?.cpu)],
    ['Memory', pending('metrics') ? null : percent(m?.ram)],
    ['Temperature', pending('system') ? null : data.system?.temp ? data.system.temp + '°C' : '—'],
    [
      'Healthy drives',
      pending('storage')
        ? null
        : drives
          ? drives.filter((d) => health(d.status) && (!d.smart || health(d.smart))).length +
            ' / ' +
            drives.length
          : '—',
    ],
    ['Uptime', pending('system') ? null : data.system?.uptime || '—'],
  ]
  return (
    <section className="dsSystem">
      <div className="toolRow">
        <h2>
          <a href="#system">
            System
            <ArrowUpRight aria-hidden="true" />
          </a>
        </h2>
      </div>
      {rows.map(([k, v]) => (
        <div className="toolRow" key={k}>
          <span>{k}</span>
          {v == null ? <Skeleton variant="line" /> : <b>{v}</b>}
        </div>
      ))}
    </section>
  )
}
function Shared() {
  const { data } = useApp()
  return (
    <section className="dsShares">
      <div className="toolRow">
        <h2>Shared folders</h2>
        <a href="#files">
          View all {data.shares?.length}
          <ArrowRight />
        </a>
      </div>
      <Wait forKey="shares">
        {data.shares?.slice(0, 5).map((s) => (
          <button key={s.name} onClick={() => go('files', '/' + s.name)}>
            <FolderClosed />
            <b>{s.name}</b>
            <small>{s.description || s.volume}</small>
            <span>{s.used == null ? '—' : bytes(s.used)}</span>
            <ArrowUpRight />
          </button>
        ))}
      </Wait>
    </section>
  )
}
export function Dashboard() {
  const { prefs } = useApp()
  const cards: Record<string, () => React.ReactNode> = {
    'System health': HealthCard,
    Storage: Capacity,
    'Network traffic': TrafficBars,
    'System resources': Readings,
    'Shared folders': Shared,
    'Recent activity': ActivityCard,
    'Quick access': QuickAccess,
  }
  return (
    <div className="stoneHome">
      {prefs.widgets.map((name) => {
        const Widget = cards[name]
        return Widget && <Widget key={name} />
      })}
    </div>
  )
}

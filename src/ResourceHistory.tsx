import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Choice, DSMlink, Skeleton, useApp } from './ui'
import './monitor.css'
type Sample = { time: number; value: number }
const stamp = (time: number, days: boolean) =>
  new Date(time).toLocaleString(
    undefined,
    days ? { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' } : { timeStyle: 'short' },
  )
const amount = (value: number, suffix: string) => +value.toFixed(1) + suffix
function Chart({
  title,
  points,
  suffix,
  loading,
}: {
  title: string
  points: Sample[]
  suffix: string
  loading?: boolean
}) {
  const [at, move] = useState<number>()
  const max = Math.max(suffix === '%' ? 100 : 1, ...points.map((p) => p.value))
  const current = points[at ?? -1] || points.at(-1)
  // Show dates only when the chart spans more than a day; otherwise the time alone is clearer.
  const days = points.length > 1 && points.at(-1)!.time - points[0].time > 86400000
  const peak = Math.max(...points.map((p) => p.value))
  const average = points.reduce((sum, p) => sum + p.value, 0) / (points.length || 1)
  return (
    <section className="historyPlot">
      <div className="toolRow">
        <h2>{title}</h2>
        {current && !loading && (
          <strong>
            {amount(current.value, suffix)} <small>· {stamp(current.time, true)}</small>
          </strong>
        )}
      </div>
      {loading ? (
        <Skeleton variant="chart" />
      ) : points.length < 2 ? (
        <div className="historyWait">Collecting samples. The chart appears after the next update.</div>
      ) : (
        <>
          <div className="historyTrack">
            <span className="historyScale" aria-hidden="true">
              {amount(max, suffix)}
            </span>
            <svg
              role="img"
              aria-label={title + ' from ' + new Date(points[0].time).toLocaleString()}
              viewBox="0 0 800 116"
              preserveAspectRatio="none"
              onPointerLeave={() => move(undefined)}
              onPointerMove={(e) => {
                const bounds = e.currentTarget.getBoundingClientRect()
                move(Math.round(((e.clientX - bounds.x) / bounds.width) * (points.length - 1)))
              }}
            >
              <polyline
                stroke="var(--accent)"
                strokeWidth="2"
                fill="none"
                vectorEffect="non-scaling-stroke"
                points={points
                  .map((p, i) => [(800 * i) / (points.length - 1), 114 - (p.value * 112) / max].join(','))
                  .join(' ')}
              />
              {at !== undefined && (
                <path stroke="currentColor" d={'M' + (800 * at) / (points.length - 1) + ' 0v116'} />
              )}
            </svg>
          </div>
          <div className="toolRow">
            <small>{stamp(points[0].time, days)}</small>
            <small>
              Avg <b>{amount(average, suffix)}</b> · Peak <b>{amount(peak, suffix)}</b>
            </small>
            <small>{stamp(points.at(-1)!.time, days)}</small>
          </div>
        </>
      )}
    </section>
  )
}
export default function ResourceHistory() {
  const { session, read, data } = useApp()
  const [period, select] = useState('live')
  const archive = useQuery<{ cpu: Sample[]; ram: Sample[] }>({
    queryKey: ['history', period],
    queryFn: ({ signal }) => read('resourceHistory', { range: period }, signal),
    enabled: period !== 'live' && session.mode === 'live',
  })
  const raw = data.metrics || []
  const items = period === 'live' ? raw.slice(-720) : raw
  return (
    <article className="card panel">
      <div className="toolbar">
        <Choice
          label="Time range"
          value={period}
          change={select}
          options={
            session.mode === 'demo'
              ? [
                  ['live', 'Recent samples'],
                  ['demo', 'Last 24 hours'],
                ]
              : [
                  ['live', 'Live session'],
                  ['week', 'Last 7 days'],
                  ['month', 'Last 30 days'],
                  ['half_year', 'Last 6 months'],
                  ['year', 'Last 12 months'],
                ]
          }
        />
        <DSMlink app="SYNO.SDS.ResourceMonitor.Instance" label="Resource Monitor" />
      </div>
      {archive.error && (
        <p className="mo-warning" role="alert">
          {archive.error.message} Showing this session.
        </p>
      )}
      {(['cpu', 'ram', 'disk', 'down', 'up'] as const).map((k, i) => {
        const loading = archive.isLoading
        const item = archive.data?.[k as 'cpu' | 'ram']
        if (archive.data && !item && !loading) return null
        if (loading && i > 1) return null
        return (
          <Chart
            key={k}
            loading={loading}
            title={['CPU', 'Memory', 'Disk activity', 'Download', 'Upload'][i]}
            suffix={i < 3 ? '%' : ' MB/s'}
            points={
              item ?? items.filter((p) => Number.isFinite(p[k])).map((p) => ({ time: p.time, value: p[k] }))
            }
          />
        )
      })}
    </article>
  )
}

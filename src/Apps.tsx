import ExtraApps from './ExtraApps'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowUpRight, Box, Search } from 'lucide-react'
import { Action, Choice, DSMlink, ErrorBox, Status, Wait, useApp } from './ui'
import { bytes, go } from './format'
import { launchTargets } from './appRuntime'
import { PinLink } from './Sidebar'
import { destination } from './navigation'
import type { Offer } from '../server/apps.ts'
import type { Data } from '../server/model.ts'
const center = 'SYNO.SDS.PkgManApp.Instance'
function Host({ pkg }: { pkg: Data['packages'][number] }) {
  const { session, run } = useApp()
  const { native, launch, portal } = launchTargets(pkg, session.mode === 'live' ? session.url : '')
  const running = /^(running|started|active)$/i.test(pkg.status)
  return (
    <article className="card panel">
      <div className="toolRow">
        <h2>{pkg.name}</h2>
        <Status value={pkg.status} />
        <PinLink id={'packages/' + pkg.id} label={pkg.name} />
      </div>
      <p>
        {pkg.id} · {pkg.version}
      </p>
      <div className="toolbar">
        {native && (
          <a className="btn primary" href={destination(native)}>
            Open in DSUI
          </a>
        )}
        {launch && <DSMlink app={pkg.launch} label="Open in DSM" />}
        {portal && (
          <a className="btn" href={portal} target="_blank" rel="noreferrer">
            Open portal <ArrowUpRight />
          </a>
        )}
        {pkg.startable !== false && /^(running|started|active|stopped|stop)$/i.test(pkg.status) && (
          <Action
            label={running ? 'Stop' : 'Start'}
            title={(running ? 'Stop ' : 'Start ') + pkg.name + '?'}
            act={() => run('package', { id: pkg.id, action: running ? 'stop' : 'start' })}
          >
            <p>{running ? 'Active clients may be disconnected.' : 'DSM will start this service.'}</p>
          </Action>
        )}
        <DSMlink app={center} label="Package Center" />
      </div>
      {!native && !portal && !launch && (
        <p>
          {running
            ? 'No standalone interface was advertised for this package.'
            : 'Start this service in DSM to access its application.'}
        </p>
      )}
      {portal && (
        <>
          <p>Sign in through the portal if prompted. If the app blocks embedded views, use Open portal.</p>
          <iframe
            key={portal}
            title={pkg.name}
            className="appHost"
            referrerPolicy="no-referrer"
            sandbox="allow-forms allow-scripts allow-same-origin allow-downloads"
            src={portal}
          />
        </>
      )}
    </article>
  )
}
export default function Apps() {
  const { data, part, run, read, session } = useApp()
  const [q, filter] = useState('')
  const [tab, choose] = useState('Installed')
  const [submitted, track] = useState<Record<string, string>>({})
  const active = data.packages?.find((p) => p.id === part)
  const catalog = useQuery<Offer[]>({
    queryKey: ['catalog'],
    queryFn: ({ signal }) => read('catalog', {}, signal),
    enabled: !active && tab !== 'Installed',
  })
  const matches = (s: string) => s.toLowerCase().includes(q.toLowerCase())
  if (part === 'downloads' || part === 'photos') return <ExtraApps app={part} />
  if (active)
    return (
      <>
        <button className="textLink" onClick={() => go('packages')}>
          ← All packages
        </button>
        <Host pkg={active} />
      </>
    )
  const offers = catalog.data?.filter(
    (o) => (tab === 'Updates' ? !!o.previous : !o.previous) && matches(o.name),
  )
  const installed = data.packages?.filter((p) => matches(p.name + ' ' + p.id))
  return (
    <article className="card panel">
      <div className="toolbar">
        <Choice
          label="Packages"
          options={['Installed', 'Available', 'Updates']}
          value={tab}
          change={choose}
        />
        <div className="searchField">
          <Search />
          <input placeholder="Find a package" value={q} onChange={(e) => filter(e.target.value)} />
        </div>
        <DSMlink app={center} label="Package Center" />
      </div>
      {tab === 'Installed' ? (
        <Wait forKey="packages">
          {installed?.map((p) => {
            const { native, launch } = launchTargets(p, session.mode === 'live' ? session.url : '')
            return (
              <div key={p.id} className="row pkgLine">
                <Box />
                <button className="rowTitle" onClick={() => go('packages', p.id)}>
                  <b>{p.name}</b>
                  <small>
                    {p.version}
                    {p.update ? ' · Update available' : ''}
                  </small>
                </button>
                <Status value={p.status} />
                <PinLink id={'packages/' + p.id} label={p.name} />
                {native ? (
                  <a className="btn" href={destination(native)}>
                    Open
                  </a>
                ) : launch ? (
                  <DSMlink app={p.launch} />
                ) : (
                  <button className="btn" onClick={() => go('packages', p.id)}>
                    Details
                  </button>
                )}
              </div>
            )
          })}
          {!installed?.length && <div className="empty">No matching packages</div>}
        </Wait>
      ) : catalog.error || !offers ? (
        <ErrorBox error={catalog.error?.message} retry={() => void catalog.refetch()} />
      ) : (
        <>
          {!offers.length && (
            <div className="empty">
              {q
                ? 'No matching packages'
                : tab === 'Updates'
                  ? 'No updates available'
                  : 'No packages available'}
            </div>
          )}
          {offers.map((o) => (
            <div key={o.id} className="row pkgLine">
              <div className="rowTitle">
                <b>{o.name}</b>
                <small>
                  {o.previous && o.previous + ' → '}
                  {o.version} · {bytes(o.size)}
                </small>
                <p>{o.description}</p>
              </div>
              {submitted[o.id] === o.version ? (
                <small>Submitted to DSM</small>
              ) : o.quick ? (
                <Action
                  label={o.previous ? 'Update' : 'Install'}
                  title={(o.previous ? 'Update ' : 'Install ') + o.name + '?'}
                  act={async () => {
                    await run('installPackage', { id: o.id, version: o.version, previous: o.previous })
                    track((prev) => ({ ...prev, [o.id]: o.version }))
                    void catalog.refetch()
                  }}
                >
                  <p>
                    Synology · {o.version} · {bytes(o.size)}. DSM will use its default installation volume.{' '}
                    {o.previous
                      ? 'Updating can interrupt clients.'
                      : 'You can start the package once it is installed.'}
                  </p>
                  {!!o.dependencies.length && <p>Requires {o.dependencies.join(', ')}</p>}
                </Action>
              ) : (
                <DSMlink app={center} label="Review in DSM" />
              )}
            </div>
          ))}
        </>
      )}
    </article>
  )
}

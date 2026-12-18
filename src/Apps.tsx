import ExtraApps from './ExtraApps'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowUpRight, Box, Search } from 'lucide-react'
import { Tabs } from '@base-ui/react/tabs'
import { Action, DSMlink, ErrorBox, Status, Wait, useApp } from './ui'
import { bytes, go } from './format'
import { launchTargets } from './appRuntime'
import { PinLink } from './Sidebar'
import { destination, isAdmin } from './navigation'
import type { Offer } from '../server/apps.ts'
import type { Data } from '../server/model.ts'
const nativeSummary: Record<string, string> = {
  files: 'Browse shared folders and transfer files',
  'monitor/docker': 'Containers, images and logs',
  'packages/downloads': 'Download queue and transfer speeds',
  'packages/photos': 'Albums and photo previews',
  protection: 'Backup tasks and recovery',
  'protection/snapshots': 'Snapshots and retention schedules',
  'protection/sync': 'Cloud connections and sync status',
  'monitor/logs': 'System, connection and file transfer logs',
  'control/smb': 'Windows and macOS file sharing',
}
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
function Launcher() {
  const { session, data, part } = useApp()
  const [text, filter] = useState('')
  const admin = isAdmin(session)
  const exposed = (session.apps || []).map((a) => {
    const pkg = data.packages?.find((p) => a.launch === p.launch || a.id === p.id)
    return {
      id: a.id,
      title: a.url ? a.title : (pkg?.name ?? a.title),
      app: pkg ?? { id: a.id, name: a.title, status: 'running', version: '', launch: a.launch },
      url: a.url,
    }
  })
  if (admin)
    for (const p of data.packages ?? []) {
      if (exposed.some((a) => p.id === a.app.id || (p.launch && p.launch === a.app.launch))) continue
      const host = launchTargets(p, session.url)
      if (host.native || host.launch || host.portal)
        exposed.push({ id: p.id, title: p.name, app: p, url: undefined })
    }
  const entries = exposed.filter((e) =>
    part ? e.id === part : e.title.toLowerCase().includes(text.toLowerCase()),
  )
  return (
    <article className="card panel">
      {part ? (
        <button className="textLink" onClick={() => go('apps')}>
          ← All applications
        </button>
      ) : (
        <div className="searchField appSearch">
          <Search />
          <input placeholder="Search applications" value={text} onChange={(e) => filter(e.target.value)} />
        </div>
      )}
      {entries.map(({ id, title, app, url }) => {
        const { native, launch, portal } = launchTargets(app, session.url)
        const inlineURL = url ? (new URL(url).origin === session.url ? url : undefined) : portal
        const local = !url && native && (admin || native === 'files')
        return (
          <section key={id} className="appEntry">
            <div className="row pkgLine">
              <Box />
              <div className="rowTitle">
                <b>{title}</b>
                <small>
                  {local && native
                    ? nativeSummary[native] || app.version
                    : inlineURL
                      ? 'Application portal'
                      : url
                        ? 'Web application'
                        : 'DSM'}
                </small>
              </div>
              <PinLink id={'apps/' + id} label={title} />
              {local && (
                <a className="btn" href={destination(native)}>
                  Open
                </a>
              )}
              {inlineURL && !part && (
                <button className="btn" onClick={() => go('apps', id)}>
                  View here
                </button>
              )}
              {(url || launch) && (
                <a className="btn" href={url || launch} target="_blank" rel="noreferrer">
                  {url ? 'Open site' : 'Open in DSM'}
                  <ArrowUpRight />
                </a>
              )}
            </div>
            {part && inlineURL && (
              <iframe
                className="appHost"
                title={title}
                src={inlineURL}
                sandbox="allow-forms allow-scripts allow-same-origin allow-downloads"
                referrerPolicy="no-referrer"
              />
            )}
          </section>
        )
      })}
      {!entries.length && (
        <p className="empty">
          {text ? 'No applications match your search.' : 'No applications available for this account.'}
        </p>
      )}
    </article>
  )
}
export default function Apps() {
  const { data, part, run, read, session, errors, page } = useApp()
  const [q, filter] = useState('')
  const [tab, choose] = useState('Installed')
  const [submitted, track] = useState<Record<string, string>>({})
  const active = data.packages?.find((p) => p.id === part)
  const catalog = useQuery<Offer[]>({
    queryKey: ['catalog'],
    queryFn: ({ signal }) => read('catalog', {}, signal),
    enabled: page === 'packages' && !part && tab !== 'Installed',
  })
  const matches = (s: string) => s.toLowerCase().includes(q.toLowerCase())
  if (page === 'apps') {
    if (isAdmin(session) && !data.packages && !errors.packages) return <ErrorBox />
    return <Launcher />
  }
  if (part === 'downloads' || part === 'photos') return <ExtraApps app={part} />
  if (part)
    return (
      <>
        <button className="textLink" onClick={() => go('packages')}>
          ← All packages
        </button>
        <Wait forKey="packages">
          {active ? <Host pkg={active} /> : <div className="empty">This package is no longer installed.</div>}
        </Wait>
      </>
    )
  const offers = catalog.data?.filter(
    (o) => (tab === 'Updates' ? !!o.previous : !o.previous) && matches(o.name),
  )
  const installed = data.packages?.filter((p) => matches(p.name + ' ' + p.id))
  return (
    <article className="card panel">
      <Tabs.Root value={tab} onValueChange={(v) => choose(String(v))}>
        <Tabs.List className="tabs" aria-label="Packages">
          {['Installed', 'Available', 'Updates'].map((t) => (
            <Tabs.Tab key={t} value={t}>
              {t}
            </Tabs.Tab>
          ))}
        </Tabs.List>
      </Tabs.Root>
      <div className="toolbar">
        <div className="searchField">
          <Search />
          <input
            type="search"
            aria-label="Find a package"
            placeholder="Find a package…"
            value={q}
            onChange={(e) => filter(e.target.value)}
          />
        </div>
        <DSMlink app={center} label="Package Center" />
      </div>
      {tab === 'Installed' ? (
        <Wait forKey="packages">
          {installed?.map((p) => {
            const { native, launch } = launchTargets(p, session.mode === 'live' ? session.url : '')
            return (
              <div key={p.id} className="row pkgLine installedPackage">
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
              <Box />
              <div className="rowTitle">
                <b>{o.name}</b>
                <small>
                  {o.previous && o.previous + ' → '}
                  {o.version} · {bytes(o.size)}
                </small>
                <p>{o.description}</p>
              </div>
              {submitted[o.id] === o.version ? (
                <>
                  <small>{o.previous ? 'Update started' : 'Installation started'}</small>
                  <DSMlink app={center} label="View progress" />
                </>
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
                  <DSMlink app={center} label="Open Package Center" />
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

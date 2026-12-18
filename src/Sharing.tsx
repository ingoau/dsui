import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FolderOpen, Link2, Search, Trash2, Upload } from 'lucide-react'
import { Choice, Dialog, DSMlink, ErrorBox, Skeleton, Status, useApp } from './ui'
import { access, CopyLink, expiry, LinkDetails, status, type SharingLink } from './SharingLink'

function Revoke({ link, close }: { link: SharingLink; close: () => void }) {
  const { read, notice } = useApp()
  const cache = useQueryClient()
  const revoke = useMutation({
    mutationFn: () => read('fileUnshare', { id: link.id }),
    onSuccess() {
      cache.setQueryData<SharingLink[]>(['sharing'], (links) => links?.filter((l) => l.id !== link.id))
      void cache.invalidateQueries({ queryKey: ['sharing'] })
      notice('Link revoked')
      close()
    },
  })
  return (
    <Dialog
      title={link.request ? 'Revoke upload request?' : 'Revoke sharing link?'}
      close={() => !revoke.isPending && close()}
    >
      <p>
        Anyone using this link will lose {link.request ? 'upload access to' : 'access to'} <b>{link.path}</b>.{' '}
        The files will stay on your NAS.
      </p>
      {revoke.error && <ErrorBox error={revoke.error.message} />}
      <footer>
        <button className="btn" onClick={close} disabled={revoke.isPending}>
          Cancel
        </button>
        <button className="btn destructive" onClick={() => revoke.mutate()} disabled={revoke.isPending}>
          {revoke.isPending ? 'Revoking…' : 'Revoke'}
        </button>
      </footer>
    </Dialog>
  )
}

type Selection = { link: SharingLink; action: 'details' | 'manual' | 'revoke' }

export default function Sharing() {
  const { read, session } = useApp()
  const [search, setSearch] = useState('')
  const [kind, setKind] = useState('all')
  const [selection, select] = useState<Selection>()
  const available = session.mode === 'demo' || !!session.apis?.includes('SYNO.FileStation.Sharing')
  const query = useQuery<SharingLink[]>({
    queryKey: ['sharing'],
    queryFn: ({ signal }) => read('fileLinks', {}, signal),
    enabled: available,
  })
  if (!available)
    return (
      <div className="empty">
        File Station sharing is unavailable for this account.
        <DSMlink label="Open File Station" app="SYNO.SDS.App.FileStation3.Instance" />
      </div>
    )
  if (query.isPending) return <Skeleton />
  if (query.isError) return <ErrorBox error={query.error.message} retry={() => void query.refetch()} />

  const keyword = search.trim().toLowerCase()
  const links = query.data.filter(
    (link) =>
      (kind === 'all' || (kind === 'requests') === !!link.request) &&
      (!keyword ||
        [link.path, link.id, link.url, access(link), status(link), expiry(link)]
          .join(' ')
          .toLowerCase()
          .includes(keyword)),
  )
  const openFiles = (
    <a href="#files" className="btn">
      <FolderOpen />
      Open files
    </a>
  )
  if (!query.data.length)
    return (
      <div className="sharingEmpty">
        <b>No sharing links</b>
        <p>Choose “Share link…” on a file or folder in Files. Select a folder to request uploads.</p>
        {openFiles}
      </div>
    )
  return (
    <section className="sharing">
      <div className="toolbar">
        <div className="searchField">
          <Search />
          <input
            type="search"
            aria-label="Search sharing links"
            placeholder="Search sharing links…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <Choice
          label="Filter by access"
          options={[
            ['all', 'All links'],
            ['downloads', 'View and download'],
            ['requests', 'Upload requests'],
          ]}
          value={kind}
          change={setKind}
        />
        <small role="status">
          {links.length} {links.length === 1 ? 'link' : 'links'}
        </small>
        {openFiles}
      </div>
      {session.mode === 'demo' && (
        <p className="sharingNote">Demo links are local examples and cannot be opened.</p>
      )}
      {!links.length ? (
        <div className="empty">
          No links match these filters.
          <button
            className="textLink"
            onClick={() => {
              setKind('all')
              setSearch('')
            }}
          >
            Clear filters
          </button>
        </div>
      ) : (
        <table aria-label="Sharing links">
          <thead>
            <tr>
              <th>Path</th>
              <th>Access</th>
              <th>Status</th>
              <th>Expires</th>
              <th>
                <span className="srOnly">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {links.map((link) => (
              <tr key={link.id}>
                <td>
                  <button className="sharingItem" onClick={() => select({ link, action: 'details' })}>
                    {link.request ? <Upload /> : <Link2 />}
                    <span>
                      <b>{link.path}</b>
                      <small title={'Link ID ' + link.id}>
                        {link.temporary
                          ? 'Temporary DSUI link'
                          : link.publicURL
                            ? 'DSUI link'
                            : 'File Station link'}
                      </small>
                    </span>
                  </button>
                </td>
                <td>{access(link)}</td>
                <td>
                  <Status value={status(link)} />
                </td>
                <td className="sharingExpiry">{expiry(link)}</td>
                <td className="sharingActions">
                  <CopyLink link={link} manual={() => select({ link, action: 'manual' })} />
                  <button
                    className="icon danger"
                    title="Revoke link"
                    aria-label="Revoke link"
                    onClick={() => select({ link, action: 'revoke' })}
                  >
                    <Trash2 />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {selection &&
        (selection.action === 'revoke' ? (
          <Revoke link={selection.link} close={() => select(undefined)} />
        ) : (
          <Dialog title="Link details" close={() => select(undefined)}>
            <LinkDetails link={selection.link} manual={selection.action === 'manual'} />
            <footer>
              <a
                className="btn"
                href={
                  '#files/' +
                  encodeURIComponent(selection.link.path.slice(0, selection.link.path.lastIndexOf('/')))
                }
              >
                <FolderOpen />
                Show in Files
              </a>
              <button className="btn primary" onClick={() => select(undefined)}>
                Done
              </button>
            </footer>
          </Dialog>
        ))}
    </section>
  )
}

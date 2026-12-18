import { useEffect, useState } from 'react'
import { ArrowUp, ChevronRight, Copy, Folder, Link2, Trash2 } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { useDirectory } from './store'
import { Dialog, ErrorBox, useApp, DSMlink } from './ui'
import { Rows } from './List'
import { bytes } from './format'
import type { Entry } from '../server/model.ts'
import { parent, inBin, plan, type Job, type Source, type Resolution } from './filePlan'
import { batchVerb, transferBatch } from './fileTransfers'

type Close = { close: () => void }
export type Batch = { job: Job; items: Source[]; target?: string }
export function TransferDialog({ request, close, started }: { request: Batch; started: () => void } & Close) {
  const { read, session, notice } = useApp()
  const cache = useQueryClient()
  const { job, items } = request
  const [target, pick] = useState(request.target || '')
  const [decisions, choose] = useState(new Map<string, Resolution>())
  const [apply, setApply] = useState(true)
  const deleting = job === 'delete',
    uploading = job === 'upload'
  const [fixed, review] = useState(request.target !== undefined || deleting)
  const directory = useDirectory(target, !fixed)
  const blocked = new Set(items.map((item) => item.path))
  const dirs = directory.data?.filter((f) => f.folder && f.name !== '#recycle' && !blocked.has(f.path))
  const labels = { move: 'Move', copy: 'Copy', delete: 'Delete', upload: 'Upload' }
  const who = items.length === 1 ? items[0].name : items.length + ' items'
  const [busy, set] = useState(false)
  const [issue, warn] = useState('')
  const [existing, setExisting] = useState<Entry[]>()
  useEffect(() => {
    if (!fixed || deleting) return
    let active = true
    read('files', { path: target }).then(
      (list) => {
        if (active) setExisting(list)
      },
      (e: Error) => {
        if (active) warn(e.message)
      },
    )
    return () => {
      active = false
    }
  }, [fixed, target])
  const same = job === 'move' && items.some((f) => parent(f.path) === target)
  const ready = deleting || !!existing
  let result: ReturnType<typeof plan> | undefined,
    error = ''
  if (ready) {
    try {
      result = plan(job, items, target, existing || [], decisions)
    } catch (e) {
      error = (e as Error).message
    }
  }
  const conflict = result?.conflicts[0]
  function resolve(choice: Resolution) {
    if (!result || !conflict) return
    const next = new Map(decisions)
    for (const c of apply ? result.conflicts : [conflict]) {
      if (choice !== 'overwrite' || c.allowOverwrite) next.set(c.entry.path, choice)
    }
    choose(next)
  }
  function submit() {
    if (!fixed) {
      review(true)
      return
    }
    if (!result || conflict) return
    set(true)
    if (result.queue.length)
      void transferBatch(
        job,
        result.queue,
        target,
        session.mode === 'demo',
        read,
        notice,
        () => void cache.invalidateQueries({ queryKey: ['files'] }),
      )
    else notice('All items skipped')
    started()
    close()
  }
  const destructive = deleting || result?.queue.some((i) => i.overwrite)
  return (
    <Dialog title={labels[job] + ' ' + who} close={close}>
      {!fixed ? (
        <div className="fmTargets">
          <div className="inline crumb">
            {target && (
              <button className="icon" aria-label="Parent folder" onClick={() => pick(parent(target))}>
                <ArrowUp />
              </button>
            )}
            <b>{target || 'All shares'}</b>
          </div>
          <div className="results">
            {dirs && (
              <Rows rows={dirs} resetKey={target} label="Destination folders">
                {(f) => (
                  <button key={f.path} onClick={() => pick(f.path)}>
                    <Folder />
                    {f.name}
                    <ChevronRight />
                  </button>
                )}
              </Rows>
            )}
            {(!dirs || directory.error) && (
              <ErrorBox error={directory.error?.message} retry={() => void directory.refetch()} />
            )}
            {dirs && !dirs.length && <p>No subfolders</p>}
          </div>
          {same && <small>Items are already in this folder.</small>}
        </div>
      ) : deleting ? (
        <p>
          Delete {who}
          {items.some((f) => f.folder) ? ' including folder contents' : ''}?{' '}
          {items.some((f) => inBin(f.path))
            ? 'Deletion from the recycle bin is permanent.'
            : 'If the recycle bin is disabled, deletion is permanent.'}
        </p>
      ) : (
        <>
          <p>
            Destination <b>{target}</b>
          </p>
          {conflict ? (
            <div className="fmConflict">
              <strong>{conflict.entry.name} already exists</strong>
              {result!.conflicts.length > 1 && (
                <label>
                  <input type="checkbox" checked={apply} onChange={(e) => setApply(e.target.checked)} /> Apply
                  to all {result!.conflicts.length} conflicts
                </label>
              )}
              {conflict.allowOverwrite && (
                <p>Overwrite replaces matching files, including files inside matching folders.</p>
              )}
              {job === 'move' && (
                <p>
                  Copy instead saves a renamed copy at the destination and keeps the original in its folder.
                </p>
              )}
              <div className="inline">
                <button className="btn" onClick={() => resolve('skip')}>
                  Skip
                </button>
                <button className="btn" onClick={() => resolve('both')}>
                  {job === 'move' ? 'Copy instead' : 'Keep both'}
                </button>
                {conflict.allowOverwrite && (
                  <button className="btn destructive" onClick={() => resolve('overwrite')}>
                    Overwrite
                  </button>
                )}
              </div>
            </div>
          ) : result ? (
            <div className="fmReview">
              {result.queue.slice(0, 8).map(({ entry, name, overwrite }) => (
                <div key={entry.path}>
                  <span>
                    {entry.name}
                    {entry.name !== name ? ' → ' + name : ''}
                  </span>
                  <small>
                    {job === 'move' && name !== entry.name
                      ? 'Copy and keep original'
                      : overwrite
                        ? 'Overwrite'
                        : entry.folder
                          ? 'Folder'
                          : bytes(entry.size)}
                  </small>
                </div>
              ))}
              {result.queue.length > 8 && <p>+ {result.queue.length - 8} more</p>}
              {result.skipped > 0 && <p>{result.skipped} skipped</p>}
              {destructive && (
                <p>
                  {result.queue.filter((item) => item.overwrite).length} existing items will be overwritten or
                  merged.
                </p>
              )}
              {job === 'move' && result.queue.some((item) => item.name !== item.entry.name) && (
                <p>Renamed items will be copied. Their originals will stay in place.</p>
              )}
              {job === 'copy' && result.queue.some((item) => item.name !== item.entry.name) && (
                <p>Keep both uses a temporary transfer folder at the destination.</p>
              )}
              {decisions.size > 0 && (
                <button className="btn" onClick={() => choose(new Map())}>
                  Review conflicts
                </button>
              )}
            </div>
          ) : !error && !issue ? (
            <p>Checking destination…</p>
          ) : null}
        </>
      )}
      {(issue || error) && <ErrorBox error={issue || error} />}
      <footer>
        <button className="btn" onClick={close}>
          Cancel
        </button>
        {fixed && !deleting && !uploading && (
          <button
            className="btn"
            onClick={() => {
              review(false)
              setExisting(undefined)
              warn('')
              choose(new Map())
            }}
          >
            Change folder
          </button>
        )}
        {!conflict && (
          <button
            className={'btn ' + (destructive ? 'destructive' : 'primary')}
            disabled={busy || (fixed ? !result : !dirs || !!directory.error || !target || same)}
            onClick={submit}
          >
            {!fixed
              ? labels[job] + ' here'
              : !result?.queue.length && ready
                ? 'Done'
                : batchVerb(job, result?.queue ?? [])}
          </button>
        )}
      </footer>
    </Dialog>
  )
}

export function NameDialog({ entry, close, renamed }: { entry: Entry | 'new'; renamed: () => void } & Close) {
  const { run, notice, part } = useApp()
  const [issue, warn] = useState(''),
    [busy, set] = useState(false)
  return (
    <Dialog title={entry === 'new' ? 'New folder' : 'Rename'} close={() => !busy && close()}>
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          const name = new FormData(e.currentTarget).get('name')
          set(true)
          try {
            await run(entry === 'new' ? 'mkdir' : 'rename', {
              path: entry === 'new' ? part : entry.path,
              name,
            })
            notice(entry === 'new' ? 'Folder created' : 'Renamed')
            renamed()
            close()
          } catch (e) {
            warn((e as Error).message)
          } finally {
            set(false)
          }
        }}
      >
        <label>
          Name
          <input
            name="name"
            required
            maxLength={255}
            defaultValue={entry === 'new' ? '' : entry.name}
            autoFocus
            onFocus={(e) => e.currentTarget.select()}
          />
        </label>
        {issue && <ErrorBox error={issue} />}
        <footer>
          <button type="button" className="btn" disabled={busy} onClick={close}>
            Cancel
          </button>
          <button className="btn primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </footer>
      </form>
    </Dialog>
  )
}

type Link = {
  id: string
  path: string
  url: string
  expires: string
  status: string
  publicURL?: string
  temporary?: boolean
  request?: boolean
}
function shareURL(item: Link) {
  return item.publicURL ? new URL(item.publicURL, location.href).href : item.url
}
export function ShareDialog({ entry, close }: { entry?: Entry } & Close) {
  const { read, notice, session } = useApp()
  const [links, setLinks] = useState<Link[]>(),
    [request, setRequest] = useState(false),
    [issue, warn] = useState(''),
    [busy, set] = useState(false),
    [revoke, ask] = useState<Link>()
  useEffect(() => {
    if (!entry) read('fileLinks', {}).then(setLinks, (e: Error) => warn(e.message))
  }, [entry])
  async function act(op: string, b: unknown) {
    set(true)
    warn('')
    try {
      const result = await read(op, b)
      if (op === 'fileShare' || op === 'fileRequest') setLinks([result])
      else {
        setLinks(links?.filter((l) => l.id !== revoke?.id))
        ask(undefined)
        notice('Link revoked')
      }
    } catch (e) {
      warn((e as Error).message)
    } finally {
      set(false)
    }
  }
  return (
    <Dialog title={entry ? 'Share ' + entry.name : 'Sharing links'} close={() => !busy && close()}>
      {session.mode === 'demo' && <p>Demo links are local examples and cannot be opened.</p>}
      {issue && <ErrorBox error={issue} />}
      {entry && !links ? (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            const form = new FormData(e.currentTarget)
            void act(request ? 'fileRequest' : 'fileShare', {
              path: entry.path,
              password: form.get('password'),
              expires: form.get('expires'),
              message: form.get('message') || '',
            })
          }}
        >
          {entry.folder && (
            <label>
              Access
              <select
                value={request ? 'request' : 'read'}
                onChange={(e) => setRequest(e.target.value === 'request')}
              >
                <option value="read">View and download</option>
                <option value="request">Request files · Upload only</option>
              </select>
            </label>
          )}
          {request ? (
            <>
              <p>
                Invite people to upload files without seeing the contents of this folder. Uploads open in File
                Station.
              </p>
              <label>
                Message (optional)
                <input name="message" maxLength={500} />
              </label>
              {issue && <DSMlink label="Open File Station" app="SYNO.SDS.App.FileStation3.Instance" />}
            </>
          ) : (
            <p>Anyone with this link can access the item until it expires. Set a password to limit access.</p>
          )}
          <label>
            Expiry date
            <input
              type="date"
              name="expires"
              required
              min={new Date().toISOString().slice(0, 10)}
              defaultValue={new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)}
            />
          </label>
          <label>
            Password (optional)
            <input type="password" name="password" autoComplete="new-password" maxLength={16} />
          </label>
          <footer>
            <button className="btn" type="button" onClick={close}>
              Cancel
            </button>
            <button className="btn primary" disabled={busy}>
              <Link2 />
              {request ? 'Create file request' : 'Create link'}
            </button>
          </footer>
        </form>
      ) : revoke ? (
        <>
          <p>Revoke the sharing link for {revoke.path}? Anyone using this URL will lose access.</p>
          <footer>
            <button className="btn" onClick={() => ask(undefined)}>
              Cancel
            </button>
            <button
              className="btn destructive"
              disabled={busy}
              onClick={() => void act('fileUnshare', { id: revoke.id })}
            >
              Revoke
            </button>
          </footer>
        </>
      ) : (
        <div className="fmLinks">
          {!links && !issue && <p>Loading links…</p>}
          {links?.length === 0 && <p>No sharing links</p>}
          {links?.map((link) => (
            <div key={link.id}>
              <b>{link.path}</b>
              <small>
                {link.request ? 'Upload request · ' : ''}
                {link.publicURL ? 'DSUI · ' : ''}
                {link.status}
                {link.expires && link.expires !== '0' ? ' · Expires ' + link.expires : ''}
              </small>
              <div className="inline">
                <input
                  aria-label="Sharing link"
                  readOnly
                  value={shareURL(link)}
                  onFocus={(e) => e.target.select()}
                />
                <button
                  className="icon"
                  aria-label="Copy link"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(shareURL(link))
                      notice('Link copied')
                    } catch {
                      warn('Select the link and copy it manually.')
                    }
                  }}
                >
                  <Copy />
                </button>
                <button className="icon danger" aria-label="Revoke link" onClick={() => ask(link)}>
                  <Trash2 />
                </button>
              </div>
              {link.temporary && (
                <small>
                  This DSUI URL expires when the server restarts. The original File Station link stays valid
                  until its expiry date.
                </small>
              )}
              {link.publicURL && (
                <details>
                  <summary>Original File Station link</summary>
                  <input
                    aria-label="Original File Station link"
                    readOnly
                    value={link.url}
                    onFocus={(e) => e.target.select()}
                  />
                </details>
              )}
            </div>
          ))}
        </div>
      )}
    </Dialog>
  )
}

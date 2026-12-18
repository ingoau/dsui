import { useEffect, useState } from 'react'
import { ArrowUp, ChevronRight, Folder, Link2 } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { useDirectory } from './store'
import { Dialog, ErrorBox, useApp, DSMlink } from './ui'
import { Rows } from './List'
import { LinkDetails, type SharingLink } from './SharingLink'
import { bytes } from './format'
import type { Entry } from '../server/model.ts'
import { parent, inBin, plan, type Job, type Source, type Resolution } from './filePlan'
import { batchVerb, transferBatch } from './fileTransfers'

type Close = { close: () => void }
export type Batch = { job: Job; items: Source[]; target?: string }
export function TransferDialog({ request, close, started }: { request: Batch; started: () => void } & Close) {
  const { read, session, notice, data } = useApp()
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
          {!target && <small className="fmHint">Open a shared folder to choose the destination.</small>}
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
        <DeleteSummary items={items} who={who} shares={data.shares} admin={session.admin !== false} />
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
  const creating = entry === 'new'
  return (
    <Dialog title={creating ? 'New folder' : 'Rename ' + entry.name} close={() => !busy && close()}>
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          const name = new FormData(e.currentTarget).get('name')
          if (!creating && name === entry.name) return close()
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
            defaultValue={creating ? '' : entry.name}
            autoFocus
            onFocus={(e) => {
              // Select the name without its extension, as desktop file managers do.
              const field = e.currentTarget
              const dot = creating || entry.folder ? -1 : field.value.lastIndexOf('.')
              if (dot > 0) field.setSelectionRange(0, dot)
              else field.select()
            }}
          />
        </label>
        {issue && <ErrorBox error={issue} />}
        <footer>
          <button type="button" className="btn" disabled={busy} onClick={close}>
            Cancel
          </button>
          <button className="btn primary" disabled={busy}>
            {creating ? (busy ? 'Creating…' : 'Create') : busy ? 'Renaming…' : 'Rename'}
          </button>
        </footer>
      </form>
    </Dialog>
  )
}

export function ShareDialog({ entry, close }: { entry: Entry } & Close) {
  const { read, session } = useApp()
  const cache = useQueryClient()
  const [link, created] = useState<SharingLink>(),
    [request, setRequest] = useState(false),
    [issue, warn] = useState(''),
    [busy, set] = useState(false)
  async function create(body: unknown) {
    set(true)
    warn('')
    try {
      created(await read(request ? 'fileRequest' : 'fileShare', body))
      void cache.invalidateQueries({ queryKey: ['sharing'] })
    } catch (e) {
      warn((e as Error).message)
    } finally {
      set(false)
    }
  }
  return (
    <Dialog title={'Share ' + entry.name} close={() => !busy && close()}>
      {session.mode === 'demo' && <p>Demo links are local examples and cannot be opened.</p>}
      {issue && <ErrorBox error={issue} />}
      {!link ? (
        <form
          className="fmForm"
          onSubmit={(e) => {
            e.preventDefault()
            const form = new FormData(e.currentTarget)
            void create({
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
                <option value="request">Upload only (file request)</option>
              </select>
            </label>
          )}
          {request ? (
            <>
              <p>
                People with the link can upload files to this folder without seeing what is in it. Uploads
                open in File Station.
              </p>
              <label>
                Message (optional)
                <input name="message" maxLength={500} />
              </label>
              {issue && <DSMlink label="Open File Station" app="SYNO.SDS.App.FileStation3.Instance" />}
            </>
          ) : (
            <p>
              Anyone with the link can view and download this item until it expires. Add a password to limit
              access.
            </p>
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
            <button className="btn" type="button" disabled={busy} onClick={close}>
              Cancel
            </button>
            <button className="btn primary" disabled={busy}>
              <Link2 />
              {request ? 'Create file request' : 'Create link'}
            </button>
          </footer>
        </form>
      ) : (
        <>
          <LinkDetails link={link} />
          <footer>
            <a href="#sharing" className="btn">
              Manage links
            </a>
            <button className="btn primary" onClick={close}>
              Done
            </button>
          </footer>
        </>
      )}
    </Dialog>
  )
}

function DeleteSummary({
  items,
  who,
  shares,
  admin,
}: {
  items: Source[]
  who: string
  shares?: { name: string; bin: boolean; binAdminOnly?: boolean }[]
  admin: boolean
}) {
  const contents = items.some((f) => f.folder) ? ', including everything inside,' : ''
  const names = [...new Set(items.map((f) => f.path.split('/')[1]))]
  const found = names.map((name) => shares?.find((s) => s.name === name))
  const bins = found.map((share) => share?.bin)
  const restorable = admin || found.every((share) => !share?.binAdminOnly)
  const subject = (
    <>
      <b>{who}</b>
      {contents}
    </>
  )
  if (items.some((f) => inBin(f.path)))
    return <p>{subject} will be deleted permanently. This can’t be undone.</p>
  if (bins.every((bin) => bin === true))
    return (
      <p>
        {subject} will move to the recycle bin
        {names.length === 1 ? ' of ' + names[0] : ''}.
        {restorable && <> You can restore {items.length === 1 ? 'it' : 'them'} from there.</>}
      </p>
    )
  if (bins.every((bin) => bin === false))
    return (
      <p>
        {subject} will be deleted permanently because the recycle bin is turned off
        {names.length === 1 ? ' for ' + names[0] : ''}. This can’t be undone.
      </p>
    )
  return (
    <p>
      Delete <b>{who}</b>
      {contents && ' and everything inside'}? If the recycle bin is turned off, deletion is permanent.
    </p>
  )
}

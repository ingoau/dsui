import { Ellipsis, Copy, MoveRight, Trash2 } from 'lucide-react'
import { useEffect, useState, useRef } from 'react'
import {
  ChevronRight,
  Folder,
  FileText,
  FileImage,
  FileAudio,
  FileVideo,
  FileArchive,
  Download,
  Upload,
  PenLine,
  FolderPlus,
  ArrowUp,
  ArrowDown,
  Pin,
  Search,
  LayoutGrid,
  List,
} from 'lucide-react'
import type { Entry } from '../server/model.ts'
import { bytes, go } from './format'
import { useApp, Dialog, ErrorBox, DSMlink } from './ui'
export function Files() {
  const { part, run, version, prefs, setPrefs, notice } = useApp()
  const [selected, select] = useState<Entry>()
  const chain = part.split('/').filter(Boolean)
  const [cache, save] = useState<Record<string, Entry[]>>({})
  const [search, filter] = useState(''),
    [grid, setGrid] = useState(false)
  const [error, fail] = useState(''),
    [issue, warn] = useState(''),
    [busy, set] = useState(false)
  const [edit, open] = useState<Entry | 'new'>()
  const [file, upload] = useState<File>()
  const [sort, order] = useState<keyof Entry>('name'),
    [asc, direction] = useState(true)
  const input = useRef<HTMLInputElement>(null)
  const current = cache[part]
  useEffect(() => {
    let active = true
    fail('')
    filter('')
    run('files', { path: part })
      .then((list) => {
        if (active) save((c) => ({ ...c, [part]: list }))
      })
      .catch((e) => {
        if (active) fail(e.message)
      })
    return () => {
      active = false
    }
  }, [part, version])
  const list = current
    ?.filter((f) => f.name.toLowerCase().includes(search.toLowerCase()))
    .sort(
      (a, b) =>
        Number(b.folder) - Number(a.folder) ||
        (asc ? 1 : -1) *
          (sort === 'name'
            ? a.name.localeCompare(b.name, undefined, { numeric: true })
            : Number(a[sort]) - Number(b[sort])),
    )
  function close() {
    open(undefined)
    warn('')
    upload(undefined)
  }
  async function act(op: string, b: unknown) {
    set(true)
    try {
      await run(op, b)
      close()
      save({})
      notice(op === 'upload' ? 'Uploaded' : op === 'mkdir' ? 'Folder created' : 'Renamed')
    } catch (e) {
      warn((e as Error).message)
    } finally {
      set(false)
    }
  }
  async function download(f: Entry) {
    try {
      const url = URL.createObjectURL(await run('download', { path: f.path }))
      const a = document.createElement('a')
      a.href = url
      a.download = f.name
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 60000)
    } catch (e) {
      notice((e as Error).message)
    }
  }
  return (
    <article className="card panel">
      {selected && (
        <FileActions
          entry={selected}
          close={() => select(undefined)}
          onRename={() => {
            open(selected)
            select(undefined)
          }}
        />
      )}
      <div className="toolbar">
        <div className="inline crumb">
          {part && (
            <button
              className="icon"
              aria-label="Up one level"
              onClick={() => go('files', part.slice(0, part.lastIndexOf('/')))}
            >
              <ArrowUp />
            </button>
          )}
          <button onClick={() => go('files')}>All shares</button>
          {chain.map((name, i) => (
            <span className="inline" key={i}>
              <ChevronRight />
              <button onClick={() => go('files', '/' + chain.slice(0, i + 1).join('/'))}>{name}</button>
            </span>
          ))}
        </div>
        <div className="inline">
          {part ? (
            <>
              <button className="btn" onClick={() => open('new')}>
                <FolderPlus />
                New folder
              </button>
              <input
                type="file"
                hidden
                style={{ display: 'none' }}
                ref={input}
                onChange={(e) => {
                  upload(e.target.files?.[0])
                  e.target.value = ''
                }}
              />
              <button className="btn primary" onClick={() => input.current?.click()}>
                <Upload />
                Upload
              </button>
            </>
          ) : (
            <>
              <button className="btn" onClick={() => go('shares')}>
                Manage shares
              </button>
              <DSMlink label="File Station" app="SYNO.SDS.App.FileStation3.Instance" />
            </>
          )}
        </div>
      </div>
      <div className="toolbar">
        <div className="searchField">
          <Search />
          <input
            aria-label="Filter files"
            value={search}
            placeholder="Filter this folder…"
            onChange={(e) => filter(e.target.value)}
          />
        </div>
        <div className="inline">
          <select
            aria-label="Sort files"
            value={sort}
            onChange={(e) => order(e.target.value as keyof Entry)}
          >
            <option value="name">Name</option>
            <option value="size">Size</option>
            <option value="modified">Modified</option>
          </select>
          <button aria-label="Reverse order" className="icon" onClick={() => direction(!asc)}>
            {asc ? <ArrowUp /> : <ArrowDown />}
          </button>
          <button aria-label="Change view" className="icon" onClick={() => setGrid(!grid)}>
            {grid ? <List /> : <LayoutGrid />}
          </button>
        </div>
      </div>
      {!current || error ? (
        <ErrorBox error={error} />
      ) : list?.length ? (
        <div className={grid ? 'tiles' : ''}>
          {list.map((f) => {
            const pinned = prefs.pins.includes(f.name)
            const Icon = f.folder
              ? Folder
              : /\.(png|jpe?g|webp)$/i.test(f.name)
                ? FileImage
                : /\.(mp4|mkv|mov)$/i.test(f.name)
                  ? FileVideo
                  : /\.(mp3|flac|aac)$/i.test(f.name)
                    ? FileAudio
                    : /\.(7z|zip|gz)$/i.test(f.name)
                      ? FileArchive
                      : FileText
            return (
              <div className="fileRow" key={f.path}>
                <button onClick={() => (f.folder ? go('files', f.path) : download(f))}>
                  <Icon className={f.folder ? 'folderIcon' : ''} />
                  <b>{f.name}</b>
                </button>
                {!grid && (
                  <>
                    <small>{f.folder ? 'Folder' : bytes(f.size)}</small>
                    <small>{f.modified ? new Date(f.modified).toLocaleDateString() : ''}</small>
                  </>
                )}
                <div className="inline">
                  {!part ? (
                    <button
                      className={'icon ' + (pinned ? 'pinned' : '')}
                      aria-label={pinned ? 'Unpin' : 'Pin'}
                      onClick={() =>
                        setPrefs({
                          pins: pinned ? prefs.pins.filter((n) => n !== f.name) : [...prefs.pins, f.name],
                        })
                      }
                    >
                      <Pin />
                    </button>
                  ) : (
                    <>
                      <button
                        aria-label={'More actions for ' + f.name}
                        className="icon"
                        onClick={() => select(f)}
                      >
                        <Ellipsis />
                      </button>
                      {!f.folder && (
                        <button
                          aria-label={'Download ' + f.name}
                          className="icon"
                          onClick={() => download(f)}
                        >
                          <Download />
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      ) : (
        <div className="empty">{search ? 'No matching items' : 'This folder is empty'}</div>
      )}
      {(edit || file) && (
        <Dialog
          title={file ? 'Upload file' : edit === 'new' ? 'New folder' : 'Rename'}
          close={() => !busy && close()}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const b = new FormData(e.currentTarget)
              if (file) {
                b.set('file', file)
                b.set('path', part)
                void act('upload', b)
              } else if (edit)
                void act(edit === 'new' ? 'mkdir' : 'rename', {
                  path: edit === 'new' ? part : edit.path,
                  name: b.get('name'),
                })
            }}
          >
            {file ? (
              <p>
                Upload {file.name} ({bytes(file.size)}) to {part}? Files must be smaller than 64 MiB.
              </p>
            ) : (
              <label>
                Name
                <input
                  name="name"
                  pattern="[^/]+"
                  required
                  autoFocus
                  defaultValue={edit && edit !== 'new' ? edit.name : ''}
                />
              </label>
            )}
            {issue && <ErrorBox error={issue} />}
            <footer>
              <button type="button" className="btn" disabled={busy} onClick={close}>
                Cancel
              </button>
              <button className="btn primary" disabled={busy}>
                {busy ? 'Saving…' : file ? 'Upload' : 'Save'}
              </button>
            </footer>
          </form>
        </Dialog>
      )}
    </article>
  )
}
function FileActions({
  entry,
  close,
  onRename,
}: {
  entry: Entry
  close: () => void
  onRename: () => void
}) {
  const { run, refresh, notice } = useApp()
  const [action, setAction] = useState('')
  const [target, pick] = useState('')
  const [dirs, load] = useState<Entry[]>()
  const [error, fail] = useState(''),
    [busy, set] = useState(false)
  useEffect(() => {
    if (!['copy', 'move'].includes(action)) return
    let active = true
    load(undefined)
    fail('')
    run('files', { path: target })
      .then((rows: Entry[]) => {
        if (active) load(rows.filter((f) => f.folder && f.path !== entry.path))
      })
      .catch((e) => {
        if (active) fail(e.message)
      })
    return () => {
      active = false
    }
  }, [target, action])
  async function execute() {
    set(true)
    fail('')
    try {
      const task = await run('fileTask', { action, target, path: entry.path })
      let complete = task.finished
      for (let i = 0; i < 20 && !complete; i++) {
        await new Promise((r) => setTimeout(r, 700))
        complete = (await run('fileStatus', { action, taskid: task.taskid })).finished
      }
      if (!complete) notice('Still running in File Station. Refresh when it finishes.')
      else notice(action === 'move' ? 'Moved' : action === 'copy' ? 'Copied' : 'Deleted')
      void refresh()
      close()
    } catch (e) {
      fail((e as Error).message)
    } finally {
      set(false)
    }
  }
  const deleting = action === 'delete'
  return (
    <Dialog title={entry.name} close={() => !busy && close()}>
      {!action ? (
        <div className="results">
          <button onClick={onRename}>
            <PenLine />
            Rename
          </button>
          <button onClick={() => setAction('copy')}>
            <Copy />
            Copy to…
          </button>
          <button onClick={() => setAction('move')}>
            <MoveRight />
            Move to…
          </button>
          <button className="danger" onClick={() => setAction('delete')}>
            <Trash2 />
            Delete…
          </button>
        </div>
      ) : (
        <>
          {deleting ? (
            <p>
              Delete {entry.name}
              {entry.folder ? ' and everything in it' : ''}? If the recycle bin is disabled this is
              permanent.
            </p>
          ) : (
            <>
              <div className="inline crumb">
                {target && (
                  <button
                    className="icon"
                    disabled={busy}
                    onClick={() => pick(target.slice(0, target.lastIndexOf('/')))}
                  >
                    <ArrowUp />
                  </button>
                )}
                {target || 'All shares'}
              </div>
              <div className="results">
                {dirs?.map((f) => (
                  <button disabled={busy} key={f.path} onClick={() => pick(f.path)}>
                    <Folder className="folderIcon" />
                    {f.name}
                  </button>
                ))}
                {!dirs && !error && <ErrorBox />}
                {dirs && !dirs.length && <p>No subfolders</p>}
              </div>
            </>
          )}
          {error && <ErrorBox error={error} />}
          <footer>
            <button className="btn" disabled={busy} onClick={close}>
              Cancel
            </button>
            <button
              className={'btn ' + (deleting ? 'destructive' : 'primary')}
              disabled={
                busy ||
                (!deleting &&
                  (!dirs || !target || target === entry.path.slice(0, entry.path.lastIndexOf('/'))))
              }
              onClick={execute}
            >
              {busy ? 'Working…' : deleting ? 'Delete' : action === 'move' ? 'Move here' : 'Copy here'}
            </button>
          </footer>
        </>
      )}
    </Dialog>
  )
}

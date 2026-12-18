import { useEffect, useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Folder,
  ImageOff,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react'
import type { Albums, Download, Photos, Queue } from '../server/extraApps.ts'
import { bytes, nice } from './format'
import { Choice, Dialog, DSMlink, ErrorBox, Skeleton, useApp } from './ui'
import './extraApps.css'

type Album = Albums['items'][number]
type Picture = Photos['items'][number] & { src?: string }

function Title({
  app,
  refresh,
  busy,
}: {
  app: 'downloads' | 'photos'
  refresh?: () => void
  busy?: boolean
}) {
  const { data } = useApp()
  const pkg = data.packages?.find(
    (p) => p.id === (app === 'downloads' ? 'DownloadStation' : 'SynologyPhotos'),
  )
  return (
    <header className="extraLine extraHead">
      <a href="#packages" className="btn">
        <ArrowLeft />
        Packages
      </a>
      <h2>{app === 'downloads' ? 'Download Station' : 'Synology Photos'}</h2>
      <div className="extraRight">
        {refresh && (
          <button className="btn square" onClick={refresh} aria-label="Refresh app" title="Refresh">
            <RefreshCw className={busy ? 'spin' : ''} />
          </button>
        )}
        {pkg?.launch && /^SYNO(?:\.[\w$]+)+$/.test(pkg.launch) && <DSMlink app={pkg.launch} />}
      </div>
    </header>
  )
}

function Pages({
  offset,
  step,
  next,
  set,
}: {
  offset: number
  step: number
  next: boolean
  set: (offset: number) => void
}) {
  return !offset && !next ? null : (
    <div className="extraLine extraPages">
      <button className="btn" disabled={!offset} onClick={() => set(offset - step)}>
        <ChevronLeft />
        Previous
      </button>
      <small>Page {offset / step + 1}</small>
      <button className="btn" disabled={!next} onClick={() => set(offset + step)}>
        Next
        <ChevronRight />
      </button>
    </div>
  )
}

function demoQueue(): Queue {
  const rows: [string, string, number, number, number][] = [
    ['Debian installation image.iso', 'downloading', 4_400_000_000, 2_950_000_000, 10_400_000],
    ['Project assets.zip', 'paused', 964_000_000, 185_000_000, 0],
    ['Reference archive.tar.gz', 'waiting', 127_000_000, 0, 0],
    ['Installation notes.pdf', 'finished', 250_000, 250_000, 0],
  ]
  return {
    next: false,
    total: rows.length,
    tasks: rows.map(([title, status, size, done, down], i) => ({
      id: 'demo' + i,
      revision: 'demo' + i,
      title,
      size,
      status,
      done,
      down,
      up: 0,
    })),
  }
}

function Downloads() {
  const { read, run, session, notice, data } = useApp()
  const cache = useQueryClient()
  const demo = session.mode === 'demo'
  const [offset, setOffset] = useState(0)
  const [filter, setFilter] = useState('')
  const [target, setTarget] = useState('')
  const [url, setUrl] = useState('')
  const [dialog, setDialog] = useState<'add' | Download>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const key = ['detail', 'extraApps', 'downloads', offset]
  const queue = useQuery<Queue>({
    queryKey: key,
    queryFn: ({ signal }) =>
      demo
        ? (cache.getQueryData<Queue>(key) ?? demoQueue())
        : read('extraApps', { action: 'downloads', offset }, signal),
    refetchInterval: demo || dialog || busy ? false : 6000,
    retry: false,
  })
  const visible = queue.data?.tasks.filter((t) =>
    (t.title + ' ' + t.status).toLowerCase().includes(filter.toLowerCase()),
  )
  const sum = (key: 'down' | 'up') =>
    bytes(queue.data?.tasks.reduce((total, t) => total + t[key], 0) ?? 0) + '/s'
  function close() {
    if (!busy) {
      setDialog(undefined)
      setUrl('')
      setTarget('')
      setError('')
    }
  }
  async function apply(command: 'add' | 'pause' | 'resume' | 'delete', item?: Download) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      if (demo) {
        const items = queue.data?.tasks ?? []
        let tasks: Download[]
        if (command === 'add') {
          const link = new URL(url)
          if (!/^https?:$/.test(link.protocol) || link.username || link.password || /[,\s]/.test(url))
            throw Error('Choose a single HTTP or HTTPS link without credentials.')
          tasks = [
            {
              id: 'demo-' + Date.now(),
              title: link.pathname.split('/').pop() || link.hostname,
              size: 0,
              status: 'waiting',
              revision: 'demo',
              done: 0,
              down: 0,
              up: 0,
            },
            ...items,
          ]
        } else if (command === 'delete') tasks = items.filter((t) => t.id !== item?.id)
        else
          tasks = items.map((t) =>
            t.id === item?.id
              ? {
                  ...t,
                  status: command === 'pause' ? 'paused' : 'downloading',
                  down: command === 'pause' ? 0 : 3_800_000,
                }
              : t,
          )
        cache.setQueryData(key, { tasks, total: tasks.length, next: false })
      } else {
        await run(
          'extraApps',
          command === 'add'
            ? { action: 'addDownload', url, target }
            : {
                action: 'changeDownload',
                id: item?.id,
                revision: item?.revision,
                command,
                confirm: command === 'delete' ? item?.id : undefined,
              },
        )
        if (command === 'delete' && offset && queue.data?.tasks.length === 1) setOffset(offset - 50)
        void cache.invalidateQueries({ queryKey: key.slice(0, 3) })
      }
      close()
      notice(demo ? 'Demo queue updated' : 'Download Station accepted the request')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const warning = error && (
    <p className="extraError" role="alert">
      {error}
    </p>
  )
  return (
    <article className="extraApp">
      <Title app="downloads" refresh={() => void queue.refetch()} busy={queue.isFetching} />
      <div className="extraLine extraTools">
        <input
          type="search"
          placeholder="Filter page by name or status"
          aria-label="Filter downloads"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        <div className="extraRight">
          <span>
            <ArrowDown />
            {sum('down')}
          </span>
          <span>
            <ArrowUp />
            {sum('up')}
          </span>
          <button
            className="btn primary"
            disabled={busy || !queue.data || !!queue.error}
            onClick={() => {
              setError('')
              setDialog('add')
            }}
          >
            <Plus />
            Add download
          </button>
        </div>
      </div>
      {!dialog && warning}
      {!queue.data ? (
        queue.error ? (
          <ErrorBox error={queue.error.message} retry={queue.refetch} />
        ) : (
          <Skeleton />
        )
      ) : (
        <div className="extraList">
          {queue.error && (
            <p className="extraError" role="alert">
              Showing the last loaded queue. {queue.error.message}
            </p>
          )}
          <div className="extraLine extraSub">
            <h3>
              Queue
              {queue.data.total !== null && <small> · {queue.data.total}</small>}
            </h3>
            {demo && <small>Demo queue · No network transfers</small>}
          </div>
          {visible?.map((task) => {
            const pausable = ['waiting', 'downloading', 'seeding', 'finishing'].includes(task.status)
            const resumable = ['paused', 'error'].includes(task.status)
            return (
              <div className="extraLine queueTask" key={task.id}>
                <div className="queueName">
                  <strong>{task.title}</strong>
                  <small>
                    {nice(task.status)} ·{' '}
                    {task.size ? bytes(task.done) + ' of ' + bytes(task.size) : 'Size unknown'}
                    {task.down ? ' · ' + bytes(task.down) + '/s' : ''}
                  </small>
                  {task.size > 0 && (
                    <progress value={task.done} max={task.size} aria-label={'Progress of ' + task.title} />
                  )}
                </div>
                <div className="extraRight">
                  {(pausable || resumable) && (
                    <button
                      className="btn"
                      disabled={busy}
                      onClick={() => void apply(pausable ? 'pause' : 'resume', task)}
                    >
                      {pausable ? (
                        <>
                          <Pause />
                          Pause
                        </>
                      ) : (
                        <>
                          <Play />
                          Resume
                        </>
                      )}
                    </button>
                  )}
                  <button
                    className="btn square"
                    title="Remove"
                    aria-label={'Remove ' + task.title}
                    disabled={busy}
                    onClick={() => {
                      setError('')
                      setDialog(task)
                    }}
                  >
                    <Trash2 />
                  </button>
                </div>
              </div>
            )
          })}
          {!visible?.length && (
            <p className="extraEmpty">
              {filter
                ? 'No downloads on this page match “' + filter + '”.'
                : offset
                  ? 'No downloads on this page.'
                  : 'The download queue is empty. Add a link to start a download.'}
            </p>
          )}
          <Pages
            offset={offset}
            step={50}
            next={queue.data.next}
            set={(n) => {
              setFilter('')
              setOffset(n)
            }}
          />
        </div>
      )}
      {dialog && (
        <Dialog title={dialog === 'add' ? 'Add download' : 'Remove this task?'} close={close}>
          <form
            className="extraForm"
            onSubmit={(e: FormEvent) => {
              e.preventDefault()
              if (dialog === 'add') void apply('add')
              else void apply('delete', dialog)
            }}
          >
            {dialog === 'add' ? (
              <>
                <label>
                  Download URL
                  <input
                    type="url"
                    autoComplete="off"
                    required
                    maxLength={4096}
                    placeholder="https://"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                  />
                </label>
                <label>
                  Destination
                  <Choice
                    label="Destination"
                    options={['', ...(data.shares ?? []).map((s) => s.name)].map((name) => [
                      name,
                      name || 'Choose a share',
                    ])}
                    value={target}
                    change={setTarget}
                  />
                </label>
                <small>
                  {demo
                    ? 'No request will be sent in demo mode.'
                    : 'Download Station will fetch this link from the NAS. Only use URLs you trust.'}
                </small>
              </>
            ) : (
              <>
                <strong>{dialog.title}</strong>
                <p>This removes the task from Download Station. Any incomplete transfer may be lost.</p>
              </>
            )}
            {warning}
            <footer className="extraRight">
              <button type="button" className="btn" disabled={busy} onClick={close}>
                Cancel
              </button>
              <button
                className={'btn ' + (dialog === 'add' ? 'primary' : 'destructive')}
                disabled={busy || (dialog === 'add' && (!url || !target))}
              >
                {dialog === 'add' ? 'Add to queue' : 'Remove task'}
              </button>
            </footer>
          </form>
        </Dialog>
      )}
    </article>
  )
}

function PhotoPreview({ item, large = false }: { item: Picture; large?: boolean }) {
  const { read, session } = useApp()
  const size = large ? 'm' : 'sm'
  const query = useQuery<{ src: string }>({
    queryKey: ['detail', 'extraApps', 'thumbnail', item.id, size],
    queryFn: ({ signal }) => read('extraApps', { action: 'thumbnail', id: item.id, size }, signal),
    retry: false,
    staleTime: 60_000,
    gcTime: 15_000,
    enabled: session.mode === 'live',
  })
  const source = item.src || query.data?.src
  if (source) return <img src={source} alt={item.name} decoding="async" />
  return query.error ? (
    <span className="photoError">
      <ImageOff />
      Preview unavailable
    </span>
  ) : (
    <span className="photoSkeleton" role="img" aria-label="Loading preview" />
  )
}

function Lightbox({
  items,
  index,
  select,
  close,
}: {
  items: Picture[]
  index: number
  select: (index: number) => void
  close: () => void
}) {
  const item = items[index]
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') e.preventDefault()
      if (e.key === 'ArrowRight' && index < items.length - 1) select(index + 1)
      if (e.key === 'ArrowLeft' && index > 0) select(index - 1)
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [index, items.length, select])
  return (
    <Dialog title={item.name} close={close} wide>
      <div className="photoView">
        <PhotoPreview item={item} large />
      </div>
      <div className="extraLine">
        <button
          className="btn"
          disabled={index === 0}
          onClick={() => select(index - 1)}
          aria-label="Previous photo"
        >
          <ChevronLeft />
        </button>
        <small>
          {[
            index + 1 + ' / ' + items.length,
            item.time ? new Date(item.time * 1000).toLocaleDateString() : '',
            item.width && item.height ? item.width + ' × ' + item.height : '',
            item.size ? bytes(item.size) : '',
          ]
            .filter(Boolean)
            .join(' · ')}
        </small>
        <button
          className="btn"
          disabled={index === items.length - 1}
          onClick={() => select(index + 1)}
          aria-label="Next photo"
        >
          <ChevronRight />
        </button>
      </div>
    </Dialog>
  )
}

function Pictures({ album, local, back }: { album: Album; local?: Picture[]; back: () => void }) {
  const { read } = useApp()
  const [offset, setOffset] = useState(0)
  const [index, setIndex] = useState<number>()
  const query = useQuery<Photos>({
    queryKey: ['detail', 'extraApps', 'photos', album.id, offset],
    queryFn: ({ signal }) => read('extraApps', { action: 'photos', album: album.id, offset }, signal),
    enabled: !local,
    retry: false,
  })
  const items = local ?? query.data?.items
  return (
    <>
      <div className="extraLine extraSub">
        <button className="btn" onClick={back}>
          <ChevronLeft />
          Albums
        </button>
        <h3 className="extraGrow">{album.name}</h3>
        {!local && (
          <button
            className="btn square"
            aria-label="Refresh album"
            title="Refresh album"
            onClick={() => void query.refetch()}
          >
            <RefreshCw className={query.isFetching ? 'spin' : ''} />
          </button>
        )}
      </div>
      {!items ? (
        query.error ? (
          <ErrorBox error={query.error.message} retry={query.refetch} />
        ) : (
          <Skeleton />
        )
      ) : (
        <>
          {!items.length && <p className="extraEmpty">This album has no visible items.</p>}
          <div className="photoGrid">
            {items.map((p, i) => (
              <button key={p.id} aria-label={'Preview ' + p.name} onClick={() => setIndex(i)}>
                <span className="photoTile">
                  <PhotoPreview item={p} />
                </span>
                <span className="photoCaption">{p.name}</span>
              </button>
            ))}
          </div>
          <Pages set={setOffset} offset={offset} step={24} next={!!query.data?.next} />
          {index !== undefined && items[index] && (
            <Lightbox items={items} index={index} select={setIndex} close={() => setIndex(undefined)} />
          )}
        </>
      )}
    </>
  )
}

function localPreview(file: File, id: number): Promise<Picture> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () =>
      resolve({
        id,
        name: file.name,
        src: String(reader.result),
        size: file.size,
        time: file.lastModified / 1000,
        width: 0,
        height: 0,
      })
    reader.onerror = () => reject(Error('Unable to open this photo.'))
    reader.readAsDataURL(file)
  })
}

function PhotosApp() {
  const { session, read } = useApp()
  const demo = session.mode === 'demo'
  const [local, setLocal] = useState<Picture[]>()
  const [error, setError] = useState('')
  const [album, setAlbum] = useState<Album>()
  const [offset, setOffset] = useState(0)
  const query = useQuery<Albums>({
    queryKey: ['detail', 'extraApps', 'albums', offset],
    queryFn: ({ signal }) => read('extraApps', { action: 'albums', offset }, signal),
    retry: false,
    enabled: !demo && !album,
  })
  const albums: Album[] | undefined = demo
    ? local
      ? [{ id: 1, name: 'Local preview', count: local.length }]
      : []
    : query.data?.items
  async function open(files: File[]) {
    if (!files.length) return
    setError('')
    if (
      files.length > 24 ||
      files.some((f) => !['image/png', 'image/jpeg', 'image/webp'].includes(f.type)) ||
      files.reduce((sum, f) => sum + f.size, 0) > 25 * 1024 * 1024
    ) {
      setError('Select up to 24 JPEG, PNG or WebP files, 25 MB in total.')
      return
    }
    try {
      setLocal(await Promise.all(files.map(localPreview)))
      setAlbum({ id: 1, name: 'Local preview', count: files.length })
    } catch (e) {
      setError((e as Error).message)
    }
  }
  return (
    <article className="extraApp">
      <Title
        app="photos"
        refresh={demo || album ? undefined : () => void query.refetch()}
        busy={query.isFetching}
      />
      {album ? (
        <Pictures album={album} local={local} back={() => setAlbum(undefined)} />
      ) : (
        <>
          <div className="extraLine extraSub">
            <h3>Albums</h3>
            <small>{demo ? 'Demo · Local preview' : 'Personal space'}</small>
          </div>
          {demo && (
            <div className="extraLine extraTools">
              <label className="btn">
                <Plus />
                Choose photos
                <input
                  type="file"
                  aria-label="Choose photos"
                  className="srOnly"
                  multiple
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => {
                    void open(Array.from(e.target.files ?? []))
                    e.target.value = ''
                  }}
                />
              </label>
              <small>Preview photos on this device without uploading them.</small>
              {local && (
                <button className="btn" onClick={() => setLocal(undefined)}>
                  Clear preview
                </button>
              )}
            </div>
          )}
          {error && (
            <p role="alert" className="extraError">
              {error}
            </p>
          )}
          {!albums ? (
            query.error ? (
              <ErrorBox error={query.error.message} retry={query.refetch} />
            ) : (
              <Skeleton />
            )
          ) : (
            <div className="extraList">
              {!albums.length && !demo && (
                <p className="extraEmpty">No albums yet. Create one in Synology Photos to browse it here.</p>
              )}
              {!albums.length && demo && (
                <p className="extraEmpty">Choose photos above to preview them as an album.</p>
              )}
              {albums.map((a) => (
                <button key={a.id} className="extraLine photoAlbum" onClick={() => setAlbum(a)}>
                  <Folder />
                  <strong>{a.name}</strong>
                  <span className="extraRight">
                    {a.count !== null && (
                      <small>
                        {a.count} {a.count === 1 ? 'item' : 'items'}
                      </small>
                    )}
                    <ChevronRight />
                  </span>
                </button>
              ))}
              <Pages set={setOffset} offset={offset} step={24} next={!!query.data?.next} />
            </div>
          )}
        </>
      )}
    </article>
  )
}

export default function ExtraApps({ app }: { app: 'downloads' | 'photos' }) {
  return app === 'downloads' ? <Downloads /> : <PhotosApp />
}

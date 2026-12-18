import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type DragEvent,
  type MouseEvent,
} from 'react'
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronRight,
  ClipboardPaste,
  Copy,
  CopyPlus,
  Download,
  Ellipsis,
  FileArchive,
  FileAudio,
  FileImage,
  FileText,
  FileVideo,
  Folder,
  FolderOpen,
  FolderPlus,
  Info,
  LayoutGrid,
  Link2,
  List,
  MoveRight,
  PenLine,
  Pin,
  RotateCcw,
  Scissors,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { Menu } from '@base-ui/react/menu'
import type { Entry } from '../server/model.ts'
import { Rows, useList } from './List'
import { useDirectory } from './store'
import { bytes, go, nice, shortcut } from './format'
import { useApp, Dialog, ErrorBox, DSMlink } from './ui'
import { chooseRange, parent, inBin, protectedPath } from './filePlan'
import { dismissTransfer, downloadFile, useTransfers } from './fileTransfers'
import { NameDialog, ShareDialog, TransferDialog, type Batch } from './FileDialogs'
import { useFileSearch } from './FileSearch'
import './files.css'

function fileIcon(entry: Entry) {
  if (entry.folder) return entry.name === '#recycle' ? Trash2 : Folder
  const n = entry.name
  if (/\.(png|jpeg|jpg|webp|heic|gif)$/i.test(n)) return FileImage
  if (/\.(mp4|mkv|mov|avi)$/i.test(n)) return FileVideo
  if (/\.(mp3|flac|aac|wav)$/i.test(n)) return FileAudio
  if (/\.(7z|zip|gz|rar|tar)$/i.test(n)) return FileArchive
  return FileText
}

function Progress() {
  const items = useTransfers()
  if (!items.length) return null
  return (
    <div className="fmProgress" aria-live="polite">
      {items.slice(0, 3).map((t) => (
        <div key={t.id}>
          <span>
            {t.label}
            {t.error ? ' · ' + t.error : ''}
          </span>
          {t.status === 'running' && <progress value={t.progress} max={100} />}
          <small>{t.status === 'running' ? t.progress + '%' : nice(t.status)}</small>
          <button
            className="icon"
            aria-label={(t.cancel ? 'Cancel ' : 'Dismiss ') + t.label}
            onClick={t.cancel || (() => dismissTransfer(t.id))}
          >
            <X />
          </button>
        </div>
      ))}
    </div>
  )
}

type Clipboard = { job: 'copy' | 'move'; items: Entry[] }
type Menu = { x: number; y: number; items: Entry[] }
export function Files({ opener, tools }: { opener: ReactNode; tools: ReactNode }) {
  const { part: route, read, session, prefs, setPrefs, notice, data, shell } = useApp()
  const query = route.startsWith('?q=') ? route.slice(3).trim() : ''
  const part = route.startsWith('?q=') ? '' : route
  const demo = session.mode === 'demo'
  const globalAvailable = demo || session.apis?.includes('SYNO.FileStation.Search')
  const sharing = demo || session.apis?.includes('SYNO.FileStation.Sharing')
  const [search, filter] = useState('')
  const remote = useFileSearch()
  const current = useDirectory(part)
  const { rows, grid, visible, sort, desc, controls, update, resetKey } = useList(
    'files',
    remote.results?.files ?? current.data,
    remote.results ? '' : search,
  )
  const entries = rows.map((row) => row.original)
  const [selection, select] = useState(new Set<string>())
  const selected = entries.filter((f) => selection.has(f.path))
  const [menu, showMenu] = useState<Menu>()
  const [edit, openEdit] = useState<Entry | 'new'>()
  const [details, inspect] = useState<Entry>()
  const [links, share] = useState<Entry>()
  const [batch, review] = useState<Batch>()
  const [clipboard, copy] = useState<Clipboard>()
  const [dropTarget, highlight] = useState<string>()
  const input = useRef<HTMLInputElement>(null)
  const searchField = useRef<HTMLInputElement>(null)
  const pop = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLElement>(null)
  const anchor = useRef(-1)
  const cursor = useRef(-1)
  const forward = useRef<string[]>([])
  const back = useRef<string[]>([])
  const last = useRef(part)
  const drag = useRef<Entry[]>([])
  const chain = part.split('/').filter(Boolean)
  const all = entries.filter((f) => !protectedPath(f.path))
  const canChange = selected.length > 0 && selected.every((f) => !protectedPath(f.path))
  const bin = part && data.shares?.find((s) => s.name === chain[0])?.bin
  const canOpenBin = !!bin && !inBin(part)
  const allChosen = all.length > 0 && all.every((f) => selection.has(f.path))
  const selectAllId = useId()
  function sortBy(id: string) {
    // Names read naturally A to Z; sizes and dates are usually wanted largest or newest first.
    update(sort === id ? { desc: !desc } : { sort: id, desc: id !== 'name' })
  }
  function clear() {
    select(new Set())
    cursor.current = -1
    anchor.current = -1
  }
  function reset() {
    clear()
    filter('')
    remote.clear()
    showMenu(undefined)
  }
  function goTo(path: string) {
    if (path === route) reset()
    else go('files', path)
  }
  useLayoutEffect(() => {
    if (last.current !== part) {
      if (back.current.at(-1) === part) {
        back.current.pop()
        forward.current.push(last.current)
      } else if (forward.current.at(-1) === part) {
        forward.current.pop()
        back.current.push(last.current)
      } else {
        back.current.push(last.current)
        forward.current = []
      }
      last.current = part
    }
    reset()
    openEdit(undefined)
    inspect(undefined)
    share(undefined)
    review(undefined)
  }, [route])
  useEffect(() => {
    if (query) {
      filter(query)
      if (globalAvailable) void remote.search(query, '')
    }
  }, [query, globalAvailable])
  useEffect(() => {
    window.addEventListener('dsui:leave-search', reset)
    return () => {
      window.removeEventListener('dsui:leave-search', reset)
    }
  }, [])
  useLayoutEffect(() => {
    if (!menu || !pop.current) return
    const el = pop.current
    const bounds = el.getBoundingClientRect()
    el.style.left = Math.max(6, Math.min(menu.x, window.innerWidth - bounds.width - 8)) + 'px'
    el.style.top = Math.max(6, Math.min(menu.y, window.innerHeight - bounds.height - 8)) + 'px'
    el.querySelector('button')?.focus({ preventScroll: true })
    const close = (e: Event) => {
      if (e.target instanceof Node && !el.contains(e.target)) showMenu(undefined)
    }
    document.addEventListener('pointerdown', close, true)
    document.addEventListener('focusin', close, true)
    document.addEventListener('scroll', close, true)
    return () => {
      document.removeEventListener('pointerdown', close, true)
      document.removeEventListener('focusin', close, true)
      document.removeEventListener('scroll', close, true)
    }
  }, [menu])
  const pinned = (entry: Entry) => prefs.pins.includes(entry.path.slice(1))
  function pin(entry: Entry) {
    const path = entry.path.slice(1)
    setPrefs({ pins: pinned(entry) ? prefs.pins.filter((n) => n !== path) : [...prefs.pins, path] })
  }
  function download(entry: Entry) {
    void downloadFile(entry, demo, read, notice)
  }
  function activate(entry: Entry) {
    if (entry.folder) goTo(entry.path)
    else inspect(entry)
  }
  function selectionFor(
    i: number,
    e: { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean },
    toggle = false,
  ) {
    const next = chooseRange(
      entries,
      selection,
      anchor.current,
      i,
      e.shiftKey,
      toggle || e.metaKey || e.ctrlKey,
    )
    if (!e.shiftKey || anchor.current < 0) anchor.current = i
    cursor.current = i
    select(next)
  }
  function selectAll() {
    select(new Set(all.map((f) => f.path)))
  }
  function save(job: Clipboard['job'], items: Entry[]) {
    copy({ job, items })
    notice(items.length + ' ready to ' + job)
  }
  function paste(target = part) {
    if (clipboard && target && !inBin(target)) review({ ...clipboard, target })
  }
  function menuFor(e: MouseEvent, entry: Entry, i: number) {
    e.preventDefault()
    e.stopPropagation()
    const items = selection.has(entry.path) ? selected : [entry]
    if (items.length === 1) {
      select(new Set([entry.path]))
      anchor.current = cursor.current = i
    }
    const rect = e.currentTarget.getBoundingClientRect()
    showMenu({ items, x: e.clientX || rect.left, y: e.clientY || rect.bottom })
  }
  function upload(files: FileList | null, target = part) {
    if (!files?.length || !target) return
    review({
      job: 'upload',
      target,
      items: Array.from(files, (file, i) => ({
        file,
        folder: false,
        path: 'upload:' + i,
        name: file.name,
        size: file.size,
        modified: file.lastModified,
      })),
    })
  }
  function drop(e: DragEvent | (globalThis.DragEvent & { dataTransfer: DataTransfer }), target: string) {
    e.preventDefault()
    e.stopPropagation()
    highlight(undefined)
    if (!target || inBin(target)) return
    if (e.dataTransfer.files.length) {
      if (Array.from(e.dataTransfer.items).some((f) => f.webkitGetAsEntry?.()?.isDirectory))
        return notice('Drop individual files to upload.')
      upload(e.dataTransfer.files, target)
    } else if (drag.current.length)
      review({ job: e.ctrlKey || e.altKey || e.metaKey ? 'copy' : 'move', items: drag.current, target })
    drag.current = []
  }
  function dragOver(e: DragEvent | (globalThis.DragEvent & { dataTransfer: DataTransfer }), target: string) {
    if (!target || inBin(target) || (!drag.current.length && !e.dataTransfer.types.includes('Files'))) return
    e.preventDefault()
    e.stopPropagation()
    e.dataTransfer.dropEffect = !drag.current.length || e.ctrlKey || e.altKey || e.metaKey ? 'copy' : 'move'
    highlight(target)
  }
  useEffect(() => {
    // Keep the actual sources in memory. A drag from a different window cannot
    // supply paths or synthesize a move by setting a custom MIME type.
    function treeDrop(e: globalThis.DragEvent) {
      if (!(e.target instanceof Element) || !e.dataTransfer) return
      const destination = e.target.closest<HTMLElement>('[data-fm-folder]')
      const path = destination?.dataset.fmFolder
      if (!path || !destination) return
      const event = e as globalThis.DragEvent & { dataTransfer: DataTransfer }
      if (e.type === 'dragover') {
        dragOver(event, path)
        if (e.defaultPrevented) destination.classList.add('fmOver')
      } else {
        destination.classList.remove('fmOver')
        if (e.type === 'drop') drop(event, path)
        else highlight(undefined)
      }
    }
    const events = ['drop', 'dragover', 'dragleave'] as const
    events.forEach((type) => document.addEventListener(type, treeDrop))
    return () => events.forEach((type) => document.removeEventListener(type, treeDrop))
  }, [])
  function runSearch(scope: string) {
    if (globalAvailable && search.trim()) {
      clear()
      void remote.search(search.trim(), scope)
    }
  }
  useEffect(() => {
    function keyboard(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        (e.target instanceof HTMLElement &&
          e.target.closest(
            // Selection checkboxes keep file shortcuts such as copy, cut and delete working.
            'input:not([type=checkbox]),textarea,select,[contenteditable=true],[role=dialog],[role=menu],[role=listbox]',
          )) ||
        document.querySelector('[role=dialog],[aria-haspopup][aria-expanded=true]')
      )
        return
      if (menu) {
        if (e.key === 'Escape') showMenu(undefined)
        return
      }
      const key = e.key.toLowerCase()
      const cmd = e.metaKey || e.ctrlKey
      const onButton = e.target instanceof HTMLElement && e.target.closest('button,a')
      if (cmd && key === 'f') searchField.current?.focus()
      else if (cmd && key === 'a') selectAll()
      else if (cmd && key === 'v' && clipboard) paste()
      else if (cmd && canChange && (key === 'x' || key === 'c')) save(key === 'c' ? 'copy' : 'move', selected)
      else if (cmd && e.shiftKey && key === 'n' && part && !inBin(part)) openEdit('new')
      else if (key === 'delete' && canChange) review({ job: 'delete', items: selected })
      else if (key === 'f2' && canChange && selected.length === 1) openEdit(selected[0])
      else if (key === 'escape') {
        // Esc clears the selection first, so a pending cut or copy survives deselecting.
        if (selection.size) clear()
        else copy(undefined)
        if (remote.results) reset()
      } else if ((key === 'backspace' || (e.altKey && key === 'arrowup')) && part) goTo(parent(part))
      else if (!cmd && !e.altKey && (!onButton || onButton.closest('.fileRow')) && entries.length) {
        if (['arrowdown', 'arrowup', 'arrowleft', 'arrowright'].includes(key)) {
          const cells = panel.current?.querySelectorAll<HTMLElement>('.tiles .fileRow')
          const cols = cells?.length
            ? Array.from(cells).filter((cell) => cell.offsetTop === cells[0].offsetTop).length
            : 1
          const step = key === 'arrowdown' ? cols : key === 'arrowup' ? -cols : key === 'arrowleft' ? -1 : 1
          const next =
            cursor.current < 0 ? 0 : Math.max(0, Math.min(entries.length - 1, cursor.current + step))
          selectionFor(next, e)
          const button = panel.current?.querySelector<HTMLButtonElement>('[data-entry="' + next + '"]')
          button?.focus({ preventScroll: true })
          button?.scrollIntoView({ block: 'nearest' })
        } else if (key === 'enter' && !onButton && selected.length === 1) activate(selected[0])
        else return
      } else return
      e.preventDefault()
    }
    window.addEventListener('keydown', keyboard)
    return () => window.removeEventListener('keydown', keyboard)
  })
  const picked = menu?.items ?? []
  const one = picked.length === 1 ? picked[0] : undefined
  const canEdit = picked.length > 0 && picked.every((f) => !protectedPath(f.path))
  const error = remote.results ? remote.results.error : current.error?.message
  const destination = one?.folder ? one.path : part
  const restore = one && inBin(one.path) ? parent(one.path).replace('/#recycle', '') : undefined
  const action = (fn: () => void) => () => {
    showMenu(undefined)
    fn()
  }
  const hint = (keys: string) => <kbd aria-hidden>{keys}</kbd>
  const menuGroups = [
    [
      one?.folder && (
        <button key="open" onClick={action(() => goTo(one.path))}>
          <FolderOpen />
          Open
        </button>
      ),
      one && !one.folder && (
        <button key="download" onClick={action(() => download(one))}>
          <Download />
          Download
        </button>
      ),
      one && remote.results && (
        <button key="reveal" onClick={action(() => goTo(parent(one.path)))}>
          <FolderOpen />
          Show in folder
        </button>
      ),
    ],
    [
      one && one.folder && !inBin(one.path) && (
        <button key="pin" onClick={action(() => pin(one))}>
          <Pin />
          {pinned(one) ? 'Unpin from sidebar' : 'Pin to sidebar'}
        </button>
      ),
      one && canEdit && !inBin(one.path) && (
        <button key="rename" aria-keyshortcuts="F2" onClick={action(() => openEdit(one))}>
          <PenLine />
          Rename
          {hint('F2')}
        </button>
      ),
      one && canEdit && !inBin(one.path) && sharing && (
        <button key="share" onClick={action(() => share(one))}>
          <Link2 />
          Share link…
        </button>
      ),
      one && restore && (
        <button key="restore" onClick={action(() => review({ job: 'move', items: [one], target: restore }))}>
          <RotateCcw />
          Restore…
        </button>
      ),
    ],
    [
      canEdit && (
        <button key="copy" onClick={action(() => save('copy', picked))}>
          <Copy />
          Copy
          {hint(shortcut + ' C')}
        </button>
      ),
      canEdit && (
        <button key="cut" onClick={action(() => save('move', picked))}>
          <Scissors />
          Cut
          {hint(shortcut + ' X')}
        </button>
      ),
      clipboard && destination && !inBin(destination) && (
        <button key="paste" onClick={action(() => paste(destination))}>
          <ClipboardPaste />
          {one?.folder ? 'Paste into folder' : 'Paste here'}
          {!one?.folder && hint(shortcut + ' V')}
        </button>
      ),
      canEdit && (
        <button key="copyTo" onClick={action(() => review({ job: 'copy', items: picked }))}>
          <CopyPlus />
          Copy to…
        </button>
      ),
      canEdit && (
        <button key="moveTo" onClick={action(() => review({ job: 'move', items: picked }))}>
          <MoveRight />
          Move to…
        </button>
      ),
    ],
    [
      one && (
        <button key="properties" onClick={action(() => inspect(one))}>
          <Info />
          Properties
        </button>
      ),
    ],
    [
      canEdit && (
        <button
          key="delete"
          className="danger"
          onClick={action(() => review({ job: 'delete', items: picked }))}
        >
          <Trash2 />
          Delete…
          {hint('Del')}
        </button>
      ),
    ],
  ]
    .map((group) => group.filter(Boolean))
    .filter((group) => group.length)
  return (
    <article
      ref={panel}
      aria-label="Files"
      className={'fmPanel' + (part && dropTarget === part ? ' fmOver' : '')}
      onDragOver={(e) => dragOver(e, part)}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) highlight(undefined)
      }}
      onDrop={(e) => drop(e, part)}
    >
      <div className="toolbar fmNav">
        <div className="inline crumb">
          {opener}
          <button
            className="icon"
            title="Back"
            aria-label="Back"
            disabled={!back.current.length}
            onClick={() => goTo(back.current.at(-1)!)}
          >
            <ArrowLeft />
          </button>
          <button
            className="icon"
            title="Forward"
            aria-label="Forward"
            disabled={!forward.current.length}
            onClick={() => goTo(forward.current.at(-1)!)}
          >
            <ArrowRight />
          </button>
          <button
            className="icon"
            title="Up one level"
            aria-label="Up one level"
            disabled={!part}
            onClick={() => goTo(parent(part))}
          >
            <ArrowUp />
          </button>
          <button onClick={() => goTo('')}>All shares</button>
          {chain.map((name, i) => {
            const path = '/' + chain.slice(0, i + 1).join('/')
            return (
              <span className="inline" key={path}>
                <ChevronRight />
                <button
                  className={dropTarget === path ? 'fmOver' : ''}
                  onDragOver={(e) => dragOver(e, path)}
                  onDrop={(e) => drop(e, path)}
                  onClick={() => goTo(path)}
                >
                  {name === '#recycle' ? 'Recycle bin' : name}
                </button>
              </span>
            )
          })}
        </div>
        <div className="inline fmNavActions">
          {tools}
          {clipboard && (
            <span className="inline fmClipboard">
              <button
                className="btn"
                disabled={!part || inBin(part)}
                aria-label={'Paste ' + clipboard.items.length + ' (' + clipboard.job + ')'}
                title={
                  !part || inBin(part) ? 'Open a folder to paste here' : 'Paste here (' + shortcut + ' V)'
                }
                onClick={() => paste()}
              >
                <ClipboardPaste />
                <span>
                  Paste {clipboard.items.length} ({clipboard.job})
                </span>
              </button>
              <button
                className="icon"
                aria-label="Clear clipboard"
                title="Clear clipboard"
                onClick={() => copy(undefined)}
              >
                <X />
              </button>
            </span>
          )}
          {sharing && (
            <button
              className="icon fmWide"
              title="Sharing links"
              aria-label="Manage sharing links"
              onClick={() => go('sharing')}
            >
              <Link2 />
            </button>
          )}
          {bin && !inBin(part) && (
            <button
              className="icon fmWide"
              title="Recycle bin"
              aria-label="Open recycle bin"
              onClick={() => goTo('/' + chain[0] + '/#recycle')}
            >
              <Trash2 />
            </button>
          )}
          {/* Very narrow screens fold the secondary controls into one menu so the bar stays on one row. */}
          {(sharing || canOpenBin || (!part && (session.admin !== false || session.mode === 'live'))) && (
            <Menu.Root modal={false}>
              <Menu.Trigger className="icon fmMore" title="More" aria-label="More folder actions">
                <Ellipsis />
              </Menu.Trigger>
              <Menu.Portal container={shell}>
                <Menu.Positioner className="positioner" align="end" sideOffset={4} collisionPadding={8}>
                  <Menu.Popup className="options" aria-label="More folder actions">
                    {sharing && (
                      <Menu.Item className="option" onClick={() => go('sharing')}>
                        Sharing links
                      </Menu.Item>
                    )}
                    {canOpenBin && (
                      <Menu.Item className="option" onClick={() => goTo('/' + chain[0] + '/#recycle')}>
                        Recycle bin
                      </Menu.Item>
                    )}
                    {!part && session.admin !== false && (
                      <Menu.Item className="option" onClick={() => go('shares')}>
                        Manage shares
                      </Menu.Item>
                    )}
                    {!part && session.mode === 'live' && (
                      <Menu.Item
                        className="option"
                        render={
                          <a
                            href={session.url + '/index.cgi?launchApp=SYNO.SDS.App.FileStation3.Instance'}
                            target="_blank"
                            rel="noreferrer"
                          />
                        }
                      >
                        File Station
                      </Menu.Item>
                    )}
                  </Menu.Popup>
                </Menu.Positioner>
              </Menu.Portal>
            </Menu.Root>
          )}
          {part ? (
            !inBin(part) && (
              <>
                <button
                  className="btn"
                  aria-label="New folder"
                  title="New folder"
                  onClick={() => openEdit('new')}
                >
                  <FolderPlus />
                  <span>New folder</span>
                </button>
                <input
                  type="file"
                  hidden
                  style={{ display: 'none' }}
                  multiple
                  ref={input}
                  onChange={(e) => {
                    upload(e.target.files)
                    e.target.value = ''
                  }}
                />
                <button
                  className="btn primary"
                  title="Upload"
                  aria-label="Upload"
                  onClick={() => input.current?.click()}
                >
                  <Upload />
                  <span>Upload</span>
                </button>
              </>
            )
          ) : (
            <>
              {session.admin !== false && (
                <button className="btn fmWide" onClick={() => go('shares')}>
                  Manage shares
                </button>
              )}
              <span className="fmWide">
                <DSMlink label="File Station" app="SYNO.SDS.App.FileStation3.Instance" />
              </span>
            </>
          )}
        </div>
      </div>
      <div className="toolbar fmTools">
        <form
          className="searchField"
          onSubmit={(e) => {
            e.preventDefault()
            runSearch(part)
          }}
        >
          <Search />
          <input
            ref={searchField}
            aria-label="Filter files"
            placeholder="Filter this folder…"
            value={search}
            onKeyDown={(e) => {
              if (e.key === 'Escape') reset()
            }}
            onChange={(e) => {
              filter(e.target.value)
              remote.clear()
              clear()
            }}
          />
          {search && (
            <button type="button" aria-label="Clear search" onClick={reset}>
              <X />
            </button>
          )}
        </form>
        <div className="inline">
          {current.data && !remote.results && !error && entries.length > 0 && (
            <small className="fmCount" role="status">
              {entries.length} {entries.length === 1 ? 'item' : 'items'}
            </small>
          )}
          {controls}
          <button
            className="icon"
            aria-label="Change view"
            title={grid ? 'List' : 'Grid'}
            onClick={() => update({ grid: !grid })}
          >
            {grid ? <List /> : <LayoutGrid />}
          </button>
        </div>
      </div>
      {search.trim() && globalAvailable && (
        <div className="fmBar">
          {part && (
            <button className="btn" onClick={() => runSearch(part)}>
              <Search />
              Include subfolders
            </button>
          )}
          <button className="btn" onClick={() => runSearch('')}>
            <Search />
            Search all shares
          </button>
          {remote.results && (
            <span role="status">
              {remote.results.working ? 'Searching…' : remote.results.total + ' results'}
            </span>
          )}
        </div>
      )}
      <Progress />
      {entries.length > 0 && !error && (
        <div
          className={
            'fmBar' +
            (selected.length ? ' fmSelecting' : ' fmHead') +
            (!all.length && !selected.length ? ' fmNothingToSelect' : '')
          }
        >
          {all.length > 0 && (
            <input
              id={selectAllId}
              className="fmCheck"
              type="checkbox"
              aria-label={allChosen ? 'Clear selection' : 'Select all'}
              title={allChosen ? 'Clear selection' : 'Select all (' + shortcut + ' A)'}
              checked={allChosen}
              ref={(box) => {
                if (box) box.indeterminate = selected.length > 0 && !allChosen
              }}
              onChange={() => (allChosen ? clear() : selectAll())}
            />
          )}
          {selected.length ? (
            <>
              <b className="fmSelectedCount">{selected.length} selected</b>
              {selected.length === 1 && !selected[0].folder && (
                <button
                  className="icon"
                  aria-label={'Download ' + selected[0].name}
                  title="Download"
                  onClick={() => download(selected[0])}
                >
                  <Download />
                </button>
              )}
              {canChange && (
                <>
                  <button
                    className="icon fmWide"
                    aria-label="Copy"
                    title={'Copy (' + shortcut + ' C)'}
                    onClick={() => save('copy', selected)}
                  >
                    <Copy />
                  </button>
                  <button
                    className="icon fmWide"
                    aria-label="Cut"
                    title={'Cut (' + shortcut + ' X)'}
                    onClick={() => save('move', selected)}
                  >
                    <Scissors />
                  </button>
                  <button className="btn fmWide" onClick={() => review({ items: selected, job: 'copy' })}>
                    Copy to…
                  </button>
                  <button className="btn fmWide" onClick={() => review({ items: selected, job: 'move' })}>
                    Move to…
                  </button>
                  <button
                    className="icon danger"
                    aria-label="Delete selected"
                    title="Delete (Del)"
                    onClick={() => review({ items: selected, job: 'delete' })}
                  >
                    <Trash2 />
                  </button>
                </>
              )}
              <button
                className="icon"
                aria-label="More actions for selection"
                title="More actions"
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect()
                  showMenu({ items: selected, x: rect.left, y: rect.bottom + 4 })
                }}
              >
                <Ellipsis />
              </button>
              <button
                className="icon fmDeselect"
                aria-label="Deselect"
                title="Clear selection (Esc)"
                onClick={clear}
              >
                <X />
              </button>
            </>
          ) : (
            <>
              {!grid && (
                <div className="fmColumns">
                  {(
                    [
                      ['name', 'Name', true],
                      ['size', 'Size', visible('size')],
                      ['modified', 'Modified', visible('modified')],
                    ] as const
                  ).map(
                    ([id, label, shown]) =>
                      shown && (
                        <button
                          key={id}
                          className={'fmColumn' + (sort === id ? ' active' : '')}
                          aria-label={
                            'Sort by ' +
                            label.toLowerCase() +
                            (sort === id ? (desc ? ', descending' : ', ascending') : '')
                          }
                          title={sort === id ? 'Reverse order' : 'Sort by ' + label.toLowerCase()}
                          onClick={() => sortBy(id)}
                        >
                          {id !== 'name' && sort === id && (desc ? <ArrowDown /> : <ArrowUp />)}
                          {label}
                          {id === 'name' && sort === id && (desc ? <ArrowDown /> : <ArrowUp />)}
                        </button>
                      ),
                  )}
                  <span className="fmColumnActions" />
                </div>
              )}
              {all.length > 0 && (
                <label htmlFor={selectAllId} className={'fmSelectAll' + (grid ? '' : ' fmNarrowOnly')}>
                  Select all
                </label>
              )}
            </>
          )}
        </div>
      )}
      {error || (!current.data && !remote.results) ? (
        <ErrorBox error={error} retry={() => (remote.results ? runSearch(part) : void current.refetch())} />
      ) : entries.length ? (
        <Rows rows={rows} resetKey={resetKey} grid={grid} label="Files">
          {({ original: f }, i) => {
            const chosen = selection.has(f.path),
              Icon = fileIcon(f)
            const checked = selected.length > 0 && canChange
            const locked = protectedPath(f.path)
            return (
              <div
                key={f.path}
                className={
                  'fileRow' +
                  (!grid && (visible('size') || visible('modified')) ? ' hasMeta' : '') +
                  (chosen ? ' fmSelected' : '') +
                  (clipboard?.job === 'move' && clipboard.items.some((item) => item.path === f.path)
                    ? ' fmCut'
                    : '') +
                  (dropTarget === f.path ? ' fmOver' : '')
                }
                draggable={!locked}
                onDragStart={(e) => {
                  drag.current = chosen && checked ? selected : [f]
                  e.dataTransfer.effectAllowed = 'copyMove'
                  e.dataTransfer.setData('application/x-dsui-items', String(drag.current.length))
                }}
                onDragEnd={() => {
                  drag.current = []
                  highlight(undefined)
                }}
                onDragOver={(e) => f.folder && dragOver(e, f.path)}
                onDrop={(e) => f.folder && drop(e, f.path)}
                onClick={(e) => {
                  if (!locked) selectionFor(i, e)
                }}
                onContextMenu={(e) => menuFor(e, f, i)}
                onDoubleClick={(e) => {
                  if (!e.shiftKey && !e.ctrlKey && !e.metaKey) activate(f)
                }}
              >
                {locked && all.length > 0 && <span className="fmCheck" aria-hidden />}
                {!locked && (
                  <input
                    className="fmCheck"
                    type="checkbox"
                    checked={chosen}
                    aria-label={'Select ' + f.name}
                    onChange={() => {}}
                    onClick={(e) => {
                      e.stopPropagation()
                      selectionFor(i, e, true)
                    }}
                  />
                )}
                <button
                  data-entry={i}
                  aria-label={f.name}
                  title={f.path}
                  onClick={(e) => {
                    e.stopPropagation()
                    if (
                      locked ||
                      e.detail === 0 ||
                      (!e.ctrlKey &&
                        !e.shiftKey &&
                        !e.metaKey &&
                        window.matchMedia('(pointer: coarse)').matches &&
                        !selected.length)
                    )
                      activate(f)
                    else selectionFor(i, e)
                  }}
                >
                  <Icon className={f.folder ? 'folderIcon' : ''} />
                  <span>
                    <b>{f.name === '#recycle' ? 'Recycle bin' : f.name}</b>
                    {remote.results && <small>{parent(f.path)}</small>}
                  </span>
                </button>
                {!grid && (visible('size') || visible('modified')) && (
                  <span className="fileMetadata">
                    {visible('size') && <small>{f.folder ? 'Folder' : bytes(f.size)}</small>}
                    {visible('modified') && (
                      <small>{f.modified ? new Date(f.modified).toLocaleDateString() : ''}</small>
                    )}
                  </span>
                )}
                <div
                  className="inline"
                  onClick={(e) => e.stopPropagation()}
                  onDoubleClick={(e) => e.stopPropagation()}
                >
                  {!parent(f.path) ? (
                    <button
                      className={'icon ' + (pinned(f) ? 'pinned' : '')}
                      aria-label={pinned(f) ? 'Unpin' : 'Pin'}
                      onClick={() => pin(f)}
                    >
                      <Pin />
                    </button>
                  ) : (
                    <>
                      {!f.folder && (
                        <button
                          className="icon"
                          aria-label={'Download ' + f.name}
                          onClick={() => download(f)}
                        >
                          <Download />
                        </button>
                      )}
                      <button
                        className="icon"
                        aria-label={'More actions for ' + f.name}
                        onClick={(e) => menuFor(e, f, i)}
                      >
                        <Ellipsis />
                      </button>
                    </>
                  )}
                </div>
              </div>
            )
          }}
        </Rows>
      ) : (
        <div className="empty fmEmpty">
          <b>
            {remote.results?.working
              ? 'Searching…'
              : search
                ? 'No matching items'
                : inBin(part)
                  ? 'The recycle bin is empty'
                  : 'This folder is empty'}
          </b>
          {!search && !remote.results && part && !inBin(part) && (
            <small>Drop files here or choose Upload.</small>
          )}
        </div>
      )}
      {!!menu && (
        <div
          className="fmMenu"
          ref={pop}
          aria-label="File actions"
          onKeyDown={(e) => {
            if (e.key === 'Escape') showMenu(undefined)
            if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
              e.preventDefault()
              e.stopPropagation()
              const options = Array.from(e.currentTarget.querySelectorAll('button'))
              const i = options.indexOf(document.activeElement as HTMLButtonElement)
              options[(i + (e.key === 'ArrowUp' ? -1 : 1) + options.length) % options.length].focus()
            }
          }}
        >
          <strong>
            {one ? (one.name === '#recycle' ? 'Recycle bin' : one.name) : picked.length + ' selected'}
          </strong>
          {menuGroups.map((group, i) => (
            <div key={i} className="fmMenuGroup">
              {group}
            </div>
          ))}
        </div>
      )}
      {edit && <NameDialog entry={edit} close={() => openEdit(undefined)} renamed={reset} />}
      {details && (
        <Dialog title="Properties" close={() => inspect(undefined)}>
          <dl className="fmDetails">
            <dt>Name</dt>
            <dd>{details.name === '#recycle' ? 'Recycle bin' : details.name}</dd>
            <dt>Location</dt>
            <dd>{parent(details.path) || '/'}</dd>
            <dt>{details.folder ? 'Type' : 'Size'}</dt>
            <dd>{details.folder ? 'Folder' : bytes(details.size)}</dd>
            <dt>Modified</dt>
            <dd>{details.modified ? new Date(details.modified).toLocaleString() : '—'}</dd>
          </dl>
          <footer>
            <button className="btn" onClick={() => inspect(undefined)}>
              Close
            </button>
            {details.folder ? (
              <button className="btn primary" onClick={() => goTo(details.path)}>
                <FolderOpen />
                Open
              </button>
            ) : (
              <button className="btn primary" onClick={() => download(details)}>
                <Download />
                Download
              </button>
            )}
          </footer>
        </Dialog>
      )}
      {links && <ShareDialog entry={links} close={() => share(undefined)} />}
      {batch && (
        <TransferDialog
          request={batch}
          close={() => review(undefined)}
          started={() => {
            if (clipboard?.job === 'move' && clipboard.items === batch.items) copy(undefined)
            reset()
          }}
        />
      )}
    </article>
  )
}

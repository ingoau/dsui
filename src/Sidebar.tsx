import { appDestination, appPinKey } from './appRuntime'
import { Menu } from '@base-ui/react/menu'
import { Popover } from '@base-ui/react/popover'
import { NotificationList, useNotifications } from './Jobs'
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactElement,
  type ReactNode,
} from 'react'
import {
  ArrowDown,
  ArrowUp,
  ArrowLeft,
  ArrowDownUp,
  Bell,
  Check,
  ChevronDown,
  ChevronUp,
  ChevronsUpDown,
  Eye,
  EyeOff,
  FolderClosed,
  FolderPlus,
  GripVertical,
  Keyboard,
  LogOut,
  Settings,
  Server,
  PanelLeft,
  Pin,
  PinOff,
  Plus,
  RotateCcw,
  Search,
  Settings2,
  SlidersHorizontal,
  Trash2,
  UserRound,
  X,
  ListChecks,
} from 'lucide-react'
import { Dialog, useApp } from './ui'
import './sidebarEdit.css'
import { adminPage, destination, destinations, groups, isAdmin, linkLabel, pinnedId } from './navigation'
import { dismissTransfer, useTransfers } from './fileTransfers'
import { shortcut, go } from './format'
import { FileTree } from './FileTree'

export function Brand() {
  return (
    <div className="brand">
      <img src="/dsui.svg" alt="" />
      DSUI
    </div>
  )
}
function useLayout() {
  const { prefs, setPrefs, data, session } = useApp()
  const canonical = (id: string) => appPinKey(id, session, data)
  const layout = prefs.groups.map((g) => ({ ...g, items: [...new Set(g.items.map(canonical))] }))
  const pinned = new Set([...prefs.pins.map(pinnedId), ...layout[1].items])
  layout[1].items = [...prefs.pinOrder.map(canonical).filter((x) => pinned.delete(x)), ...pinned]
  function save() {
    const pins = layout[1].items.filter((x) => x.startsWith('files//')).map((x) => x.slice(7))
    const next = layout.map((g, i) =>
      i !== 1 ? g : { ...g, items: g.items.filter((x) => !x.startsWith('files//')) },
    )
    setPrefs({ groups: next, pins, pinOrder: layout[1].items })
  }
  return { layout, save, canonical }
}
export function PinLink({
  id: key,
  label,
  className = 'icon',
}: {
  id: string
  label: string
  /** Page headers pass `btn square` so the pin matches the refresh button beside it. */
  className?: string
}) {
  const { layout, save, canonical } = useLayout()
  const { notice } = useApp()
  const id = canonical(key)
  const pinned = layout[1].items.includes(id)
  const action = (pinned ? 'Unpin ' : 'Pin ') + label
  return (
    <button
      type="button"
      className={className}
      title={action}
      aria-pressed={pinned}
      aria-label={action}
      onClick={() => {
        const group = layout[1]
        if (pinned) group.items = group.items.filter((x) => x !== id)
        else group.items.push(id)
        save()
        notice(pinned ? 'Removed from pinned' : 'Pinned to sidebar')
      }}
    >
      <Pin fill={pinned ? 'currentColor' : 'none'} />
    </button>
  )
}

export type SidebarEditorMode = 'sidebar' | 'addpin'
type Layout = ReturnType<typeof useLayout>['layout']
const MAIN = 0,
  PINS = 1,
  MANAGEMENT = 2
const sectionName = (g: Layout[number], gi: number) => g.name || (gi === MAIN ? 'Main links' : 'Section')
const kind = (id: string) =>
  id.startsWith('files/')
    ? 'Folder'
    : id.startsWith('apps/')
      ? 'App'
      : id.startsWith('packages/')
        ? 'Package'
        : id.startsWith('control/')
          ? 'Setting'
          : id.includes('/')
            ? 'Tool'
            : 'Page'
const rowKey = (gi: number, id: string) => gi + ':' + id

/** Inline sidebar customisation, rendered in place of the navigation links. */
function SidebarEdit({ mode, done }: { mode: SidebarEditorMode; done: () => void }) {
  const { layout, save } = useLayout()
  const { prefs, setPrefs, session, data } = useApp()
  const hideManagement = prefs.hideManagement
  const admin = isAdmin(session)
  const list = destinations(data, session)
  const [adding, setAdding] = useState(mode === 'addpin' ? PINS : -1)
  const [shown, setShown] = useState(mode)
  if (shown !== mode) {
    setShown(mode)
    if (mode === 'addpin') setAdding(PINS)
  }
  const [q, setQ] = useState('')
  const [name, setName] = useState('')
  const [drag, setDrag] = useState<{ gi: number; id: string } | null>(null)
  const [over, setOver] = useState('')
  const [resetting, setResetting] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const focusNext = useRef('')
  const refocus = (selector: string) => (focusNext.current = selector)
  useEffect(() => {
    if (mode === 'sidebar') root.current?.querySelector<HTMLElement>('.sbHead h2')?.focus()
  }, [])
  useEffect(() => {
    if (!focusNext.current) return
    let el = root.current?.querySelector<HTMLElement>(focusNext.current)
    if (el?.matches(':disabled')) el = el.closest('li')?.querySelector<HTMLElement>('[data-act="remove"]')
    el?.focus()
    focusNext.current = ''
  })
  const target = (gi: number, id: string, act: string) =>
    `[data-row="${CSS.escape(rowKey(gi, id))}"] [data-act="${act}"]`

  const move = (gi: number, from: number, to: number) => {
    const g = layout[gi]
    if (gi === MANAGEMENT || to < 0 || to >= g.items.length) return
    const [id] = g.items.splice(from, 1)
    g.items.splice(to, 0, id)
    save()
    return id
  }
  const transfer = (from: number, id: string, to: number, index: number) => {
    if (from === MANAGEMENT || to === MANAGEMENT) return
    if (from === to) {
      const old = layout[to].items.indexOf(id)
      if (old >= 0 && old !== index) move(to, old, index > old ? index - 1 : index)
      return
    }
    if (layout[to].items.includes(id)) return
    layout[from].items = layout[from].items.filter((x) => x !== id)
    layout[to].items.splice(index, 0, id)
    save()
  }
  const remove = (gi: number, i: number) => {
    const g = layout[gi]
    const next = g.items[i + 1] ?? g.items[i - 1]
    g.items.splice(i, 1)
    save()
    refocus(next ? target(gi, next, 'remove') : `[data-add="${gi}"]`)
  }
  const add = (gi: number, id: string) => {
    if (layout[gi].items.includes(id)) return
    layout[gi].items.push(id)
    save()
  }
  const moveSection = (gi: number, to: number) => {
    if (gi <= MANAGEMENT || to <= MANAGEMENT || to >= layout.length) return
    const [g] = layout.splice(gi, 1)
    layout.splice(to, 0, g)
    save()
    setAdding(-1)
    refocus(`[data-section="${to}"] [data-act="${to < gi ? 'up' : 'down'}"]`)
  }
  const fixed = [
    ...groups[MANAGEMENT].items,
    ...layout[MANAGEMENT].items.filter((x) => !groups[MANAGEMENT].items.includes(x)),
  ]
  const toggleManaged = (id: string) => {
    const g = layout[MANAGEMENT]
    g.items = g.items.includes(id)
      ? g.items.filter((x) => x !== id)
      : fixed.filter((x) => x === id || g.items.includes(x))
    save()
  }
  const closePicker = () => {
    const gi = adding
    setAdding(-1)
    setQ('')
    refocus(`[data-add="${gi}"]`)
  }

  const picker = (gi: number) => {
    const g = layout[gi]
    const needle = q.trim().toLowerCase()
    const results = list.filter(
      ([id, label]) => id !== 'overview' && (label + ' ' + id).toLowerCase().includes(needle),
    )
    const step = (e: ReactKeyboardEvent<HTMLElement>) => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
      e.preventDefault()
      const items = [...root.current!.querySelectorAll<HTMLElement>('.sbResults button:not(:disabled)')]
      const at = items.indexOf(document.activeElement as HTMLElement)
      const next =
        e.key === 'ArrowDown'
          ? items[at + 1]
          : at <= 0
            ? root.current!.querySelector<HTMLElement>('.sbFind input')
            : items[at - 1]
      next?.focus()
    }
    return (
      <div className="sbPick" onKeyDown={step}>
        <label className="sbFind">
          <Search aria-hidden="true" />
          <input
            autoFocus
            aria-label={'Add to ' + sectionName(g, gi)}
            placeholder="Find a page, app or folder"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return
              e.preventDefault()
              const first = results.find(([id]) => !g.items.includes(id))
              if (first) {
                add(gi, first[0])
                setQ('')
              }
            }}
          />
          <button
            type="button"
            className="sbIcon"
            aria-label="Close picker"
            title="Close"
            onClick={closePicker}
          >
            <X />
          </button>
        </label>
        <div className="sbResults" role="group" aria-label="Destinations">
          {results.length ? (
            results.map(([id, label, Icon]) => {
              const added = g.items.includes(id)
              return (
                <button type="button" key={id} disabled={added} onClick={() => add(gi, id)}>
                  <Icon aria-hidden="true" />
                  <span>{label}</span>
                  <small>{added ? 'Added' : kind(id)}</small>
                </button>
              )
            })
          ) : (
            <p className="sbEmpty">No matches</p>
          )}
        </div>
      </div>
    )
  }

  const section = (g: Layout[number], gi: number) => {
    const label = sectionName(g, gi)
    const custom = gi > MANAGEMENT
    return (
      <section
        key={gi + ':' + g.name}
        className="sbSection"
        data-section={gi}
        aria-label={label}
        onDragOver={(e) => {
          if (drag && drag.gi !== MANAGEMENT) {
            e.preventDefault()
            if (!g.items.length) setOver('end:' + gi)
          }
        }}
        onDrop={(e) => {
          if (!drag) return
          e.preventDefault()
          transfer(drag.gi, drag.id, gi, g.items.length)
          setDrag(null)
          setOver('')
        }}
      >
        <header className="sbSectionHead">
          {custom ? (
            <input
              className="sbName"
              aria-label={'Rename ' + label + ' section'}
              defaultValue={g.name}
              maxLength={32}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur()
                if (e.key === 'Escape') {
                  e.stopPropagation()
                  e.currentTarget.value = g.name
                  e.currentTarget.blur()
                }
              }}
              onBlur={(e) => {
                const next = e.currentTarget.value.trim()
                if (next && next !== g.name) {
                  layout[gi].name = next
                  save()
                } else e.currentTarget.value = g.name
              }}
            />
          ) : (
            <h3>{label}</h3>
          )}
          {custom && (
            <>
              <button
                type="button"
                className="sbIcon"
                data-act="up"
                disabled={gi === MANAGEMENT + 1}
                aria-label={'Move ' + label + ' section up'}
                title="Move section up"
                onClick={() => moveSection(gi, gi - 1)}
              >
                <ChevronUp />
              </button>
              <button
                type="button"
                className="sbIcon"
                data-act="down"
                disabled={gi === layout.length - 1}
                aria-label={'Move ' + label + ' section down'}
                title="Move section down"
                onClick={() => moveSection(gi, gi + 1)}
              >
                <ChevronDown />
              </button>
              <button
                type="button"
                className="sbIcon danger"
                aria-label={'Delete ' + label + ' section'}
                title="Delete section"
                onClick={() => {
                  layout.splice(gi, 1)
                  save()
                  setAdding(-1)
                  refocus('.sbNew input')
                }}
              >
                <Trash2 />
              </button>
            </>
          )}
          <button
            type="button"
            className="sbIcon"
            data-add={gi}
            aria-label={'Add to ' + label}
            aria-expanded={adding === gi}
            title={'Add to ' + label}
            onClick={() => {
              setQ('')
              setAdding(adding === gi ? -1 : gi)
            }}
          >
            <Plus />
          </button>
        </header>
        {adding === gi && picker(gi)}
        <ul className={over === 'end:' + gi ? 'sbList sbOver' : 'sbList'}>
          {g.items.map((id, i) => {
            if (adminPage(id) && !admin) return null
            const [, text, I] = linkLabel(id, list)
            const key = rowKey(gi, id)
            return (
              <li
                key={id}
                data-row={key}
                className={[over === key && 'sbOver', drag?.id === id && drag.gi === gi && 'sbDragging']
                  .filter(Boolean)
                  .join(' ')}
                draggable
                onDragStart={(e) => {
                  setDrag({ gi, id })
                  e.dataTransfer.effectAllowed = 'move'
                  e.dataTransfer.setData('text/plain', text)
                }}
                onDragEnd={() => {
                  setDrag(null)
                  setOver('')
                }}
                onDragOver={(e) => {
                  if (!drag || drag.gi === MANAGEMENT) return
                  e.preventDefault()
                  e.stopPropagation()
                  setOver(key)
                }}
                onDrop={(e) => {
                  if (!drag) return
                  e.preventDefault()
                  e.stopPropagation()
                  transfer(drag.gi, drag.id, gi, i)
                  setDrag(null)
                  setOver('')
                }}
                onKeyDown={(e) => {
                  if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return
                  e.preventDefault()
                  const to = i + (e.key === 'ArrowUp' ? -1 : 1)
                  if (move(gi, i, to)) refocus(target(gi, id, (e.target as HTMLElement).dataset.act || 'up'))
                }}
              >
                <GripVertical className="sbGrip" aria-hidden="true" />
                <I aria-hidden="true" />
                <span title={text}>{text}</span>
                <button
                  type="button"
                  className="sbIcon"
                  data-act="up"
                  disabled={!i}
                  aria-label={'Move ' + text + ' up'}
                  title="Move up (Alt+↑)"
                  onClick={() => move(gi, i, i - 1) && refocus(target(gi, id, 'up'))}
                >
                  <ArrowUp />
                </button>
                <button
                  type="button"
                  className="sbIcon"
                  data-act="down"
                  disabled={i === g.items.length - 1}
                  aria-label={'Move ' + text + ' down'}
                  title="Move down (Alt+↓)"
                  onClick={() => move(gi, i, i + 1) && refocus(target(gi, id, 'down'))}
                >
                  <ArrowDown />
                </button>
                <button
                  type="button"
                  className="sbIcon"
                  data-act="remove"
                  aria-label={(gi === PINS ? 'Unpin ' : 'Remove ') + text}
                  title={gi === PINS ? 'Unpin' : 'Remove'}
                  onClick={() => remove(gi, i)}
                >
                  {gi === PINS ? <PinOff /> : <X />}
                </button>
              </li>
            )
          })}
          {!g.items.length && adding !== gi && (
            <li className="sbPlaceholder">
              {gi === PINS ? 'Nothing pinned yet' : 'Empty — add links or drag them here'}
            </li>
          )}
        </ul>
      </section>
    )
  }

  const management = layout[MANAGEMENT]
  return (
    <div
      ref={root}
      className="sbEdit"
      role="region"
      aria-labelledby="sbEditTitle"
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.defaultPrevented) return
        e.preventDefault()
        e.stopPropagation()
        if (adding >= 0) closePicker()
        else if (resetting) setResetting(false)
        else done()
      }}
    >
      <div className="sbHead">
        <h2 id="sbEditTitle" tabIndex={-1}>
          <SlidersHorizontal aria-hidden="true" />
          Customize sidebar
        </h2>
        <button type="button" className="sbDone" onClick={done}>
          <Check aria-hidden="true" />
          Done
        </button>
      </div>
      <p className="sbHint">Drag to reorder. On a focused link, Alt+↑ and Alt+↓ move it.</p>
      <div className="sbBody">
        {layout.map((g, gi) => (gi === MANAGEMENT ? null : section(g, gi)))}
        {admin && (
          <section
            className={hideManagement ? 'sbSection sbFixed sbHidden' : 'sbSection sbFixed'}
            aria-label="Management"
            data-section={MANAGEMENT}
          >
            <header className="sbSectionHead">
              <h3>
                {management.name || 'Management'}
                <small className="sbTag">Fixed</small>
              </h3>
              <button
                type="button"
                role="switch"
                className="sbSwitch"
                aria-checked={!hideManagement}
                aria-label="Show Management section"
                title={hideManagement ? 'Show section' : 'Hide section'}
                onClick={() => setPrefs({ hideManagement: !hideManagement })}
              >
                <i aria-hidden="true" />
              </button>
            </header>
            <ul className="sbList">
              {fixed.map((id) => {
                const [, text, I] = linkLabel(id, list)
                const visible = management.items.includes(id)
                return (
                  <li key={id} data-row={rowKey(MANAGEMENT, id)} className={visible ? '' : 'sbOff'}>
                    <I aria-hidden="true" />
                    <span title={text}>{text}</span>
                    <button
                      type="button"
                      className="sbIcon sbEye"
                      aria-pressed={visible}
                      aria-label={(visible ? 'Hide ' : 'Show ') + text}
                      title={visible ? 'Hide' : 'Show'}
                      onClick={() => {
                        toggleManaged(id)
                        refocus(`[data-row="${CSS.escape(rowKey(MANAGEMENT, id))}"] button`)
                      }}
                    >
                      {visible ? <Eye /> : <EyeOff />}
                    </button>
                  </li>
                )
              })}
            </ul>
          </section>
        )}
        <form
          className="sbNew"
          onSubmit={(e) => {
            e.preventDefault()
            const next = name.trim()
            if (!next) return
            layout.push({ name: next, items: [] })
            save()
            setName('')
            setQ('')
            setAdding(layout.length - 1)
          }}
        >
          <input
            aria-label="New section"
            value={name}
            maxLength={32}
            onChange={(e) => setName(e.target.value)}
            placeholder="New section"
          />
          <button
            type="submit"
            className="sbIcon"
            aria-label="Add section"
            title="Add section"
            disabled={!name.trim()}
          >
            <FolderPlus />
          </button>
        </form>
      </div>
      <div className="sbFoot">
        {resetting ? (
          <>
            <span>Reset to defaults?</span>
            <button type="button" className="sbText" autoFocus onClick={() => setResetting(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="sbText danger"
              onClick={() => {
                setPrefs({ groups, pinOrder: [], pins: ['Media', 'Backups'], hideManagement: false })
                setResetting(false)
                setAdding(-1)
                refocus('.sbHead h2')
              }}
            >
              Reset
            </button>
          </>
        ) : (
          <button type="button" className="sbText" onClick={() => setResetting(true)}>
            <RotateCcw aria-hidden="true" />
            Reset sidebar
          </button>
        )}
      </div>
    </div>
  )
}

export function Transfers({ close }: { close: () => void }) {
  return (
    <Dialog title="Transfers" close={close}>
      <TransferList />
    </Dialog>
  )
}
function TransferList() {
  const items = useTransfers()
  return (
    <>
      {!items.length ? (
        <p>No transfers yet. Uploads and downloads you start in Files appear here until you reload.</p>
      ) : (
        items.map((t) => (
          <div key={t.id} className="setting">
            <div>
              <b>{t.label}</b>
              <p>
                {t.error ||
                  (t.status === 'running'
                    ? Math.round(t.progress) + '% transferred'
                    : t.status === 'done'
                      ? 'Completed'
                      : t.status === 'cancelled'
                        ? 'Cancelled'
                        : 'Failed')}
              </p>
              {t.status === 'running' && <progress max={100} value={t.progress} />}
            </div>
            {t.status === 'running' ? (
              t.cancel && (
                <button className="btn" onClick={t.cancel}>
                  Cancel
                </button>
              )
            ) : (
              <button aria-label="Dismiss transfer" className="icon" onClick={() => dismissTransfer(t.id)}>
                <X />
              </button>
            )}
          </div>
        ))
      )}
    </>
  )
}
// Desktop shows the footer's transfers and notifications next to their buttons; the
// popup state stays in the shell so command palette actions can open them too.
function FootPopover({
  id,
  title,
  trigger,
  opened,
  children,
}: {
  id: string
  title: string
  trigger: ReactElement
  opened?: () => void
  children: ReactNode
}) {
  const { shell, popup, modal } = useApp()
  const panel = useRef<HTMLDivElement>(null)
  const anchor = useRef<HTMLButtonElement>(null)
  // Open clear of the sidebar edge rather than over it, whether it is full width or a rail.
  const offset = () => {
    const button = anchor.current?.getBoundingClientRect()
    const edge = anchor.current?.closest('aside')?.getBoundingClientRect().right
    return button && edge ? Math.max(8, edge - button.right + 8) : 10
  }
  return (
    <Popover.Root
      open={popup === id}
      onOpenChange={(open) => {
        if (open) opened?.()
        modal(open ? id : '')
      }}
    >
      <Popover.Trigger ref={anchor} render={trigger} />
      <Popover.Portal container={shell}>
        <Popover.Positioner
          className="positioner"
          side="right"
          align="end"
          sideOffset={offset}
          collisionPadding={8}
        >
          {/* The panel itself takes focus, so opening it by mouse shows no focus ring. */}
          <Popover.Popup ref={panel} className="footPopover" initialFocus={panel}>
            <section className="dialogBody">
              <header>
                <Popover.Title>{title}</Popover.Title>
                <Popover.Close className="icon" aria-label="Close">
                  <X />
                </Popover.Close>
              </header>
              {children}
            </section>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}
export function Sidebar({
  logout,
  mobile,
  close,
  lastSeen,
  seen,
  control,
}: {
  mobile: boolean
  close: () => void
  lastSeen: number
  logout: () => void
  seen: () => void
  control?: ReactNode
}) {
  const app = useApp()
  const { prefs, setPrefs, page, part, session, modal, data, errors, sidebarEditor: editing } = app
  const hideManagement = prefs.hideManagement
  const { layout, save } = useLayout()
  const list = destinations(data, session)
  const [drag, start] = useState('')
  const [tree, setTree] = useState(true)
  const [prev, remember] = useState(page)
  if (prev !== page) {
    remember(page)
    setTree(true)
  }
  const transfers = useTransfers().filter((t) => t.status === 'running')
  const open = (dialog: string) => {
    close()
    modal(dialog)
  }
  const admin = isAdmin(session)
  const unread = useNotifications().latest > lastSeen
  const transferLabel = (
    <>
      <ArrowDownUp />
      <span>Transfers</span>
      {!!transfers.length && <strong>{transfers.length}</strong>}
    </>
  )
  const notificationLabel = (
    <>
      <Bell />
      <span>Notifications</span>
      {unread && <i />}
    </>
  )
  const user = session.mode === 'demo' ? 'Alex Morgan' : session.user
  // Sharing links is part of Files, so it keeps the folder tree in the sidebar.
  const fileArea = page === 'files' || page === 'sharing'
  const files = fileArea && tree && (mobile || !prefs.rail)
  const navItem = (id: string, gi: number) => {
    if (!admin && adminPage(id)) return null
    if (
      gi === 1 &&
      session.mode === 'live' &&
      data.packages &&
      ((id === 'monitor/docker' &&
        !data.packages.some((p) => ['Docker', 'ContainerManager'].includes(p.id))) ||
        (id === 'protection' && !data.packages.some((p) => p.id === 'HyperBackup')))
    )
      return null
    if (
      id.startsWith('files//') &&
      data.shares &&
      !data.shares.some((s) => id.slice(7).split('/')[0] === s.name)
    )
      return null
    const [, label, I] = linkLabel(id, list)
    const route = appDestination(id, session, data)
    return (
      <a
        key={id}
        href={destination(route)}
        title={label}
        aria-label={label}
        aria-current={
          page + (part ? '/' + part : '') === route ||
          (page === route && !!part && !layout.flatMap((x) => x.items).includes(page + '/' + part))
            ? 'page'
            : undefined
        }
        onClick={() => {
          if (route === 'files') setTree(true)
          close()
        }}
        draggable={gi >= 0 && gi !== MANAGEMENT}
        onDragStart={(e) => {
          start(id)
          e.dataTransfer.setData('text/plain', label)
        }}
        onDragEnd={() => start('')}
        onDragOver={(e) => {
          if (drag && gi >= 0 && gi !== MANAGEMENT) e.preventDefault()
        }}
        onDrop={(e) => {
          if (!drag || gi < 0 || gi === MANAGEMENT || drag === id) return
          e.preventDefault()
          const group = layout[gi]
          const old = group.items.indexOf(drag)
          if (old === -1) return
          const target = group.items.indexOf(id)
          group.items.splice(old, 1)
          group.items.splice(target, 0, drag)
          save()
        }}
      >
        <I />
        <span>{label}</span>
      </a>
    )
  }
  return (
    <aside className={control ? '' : 'dsNav'}>
      {control || (
        <>
          <div className="brandRow">
            <Brand />
            <button
              className="icon"
              aria-label={mobile ? 'Close navigation' : 'Toggle sidebar'}
              onClick={() => (mobile ? close() : setPrefs({ rail: !prefs.rail }))}
            >
              {mobile ? <X /> : <PanelLeft />}
            </button>
          </div>
          {!editing && (
            <button className="dsSearch" aria-label="Search" title="Search" onClick={() => open('search')}>
              <Search />
              <span>Search</span>
              <kbd>{shortcut} K</kbd>
            </button>
          )}
          {editing ? (
            <SidebarEdit mode={editing} done={() => modal('')} />
          ) : (
            <nav aria-label="Main navigation">
              {files ? (
                <>
                  <button className="returnLink" onClick={() => setTree(false)}>
                    <ArrowLeft />
                    Main menu
                  </button>
                  <FileTree />
                </>
              ) : (
                <>
                  {navItem('overview', -1)}
                  {layout.map((group, i) =>
                    i === MANAGEMENT && (!admin || hideManagement || !group.items.length) ? null : (
                      <div key={i}>
                        {group.name && (
                          <small>
                            {group.name}
                            {i === 1 && (
                              <button
                                title="Add a pin"
                                aria-label="Add a pin"
                                onClick={() => modal('addpin')}
                              >
                                <Plus />
                              </button>
                            )}
                          </small>
                        )}
                        {group.items.map((id) => navItem(id, i))}
                      </div>
                    ),
                  )}
                  {fileArea && (
                    <button className="returnLink" onClick={() => setTree(true)}>
                      <FolderClosed />
                      Folder tree
                    </button>
                  )}
                </>
              )}
            </nav>
          )}
          <div className="asideFoot" hidden={!!editing}>
            {mobile ? (
              <button title="Transfers" onClick={() => open('transfers')}>
                {transferLabel}
              </button>
            ) : (
              <FootPopover
                id="transfers"
                title="Transfers"
                trigger={<button title="Transfers">{transferLabel}</button>}
              >
                <TransferList />
              </FootPopover>
            )}
            {admin && (
              <a href="#jobs" title="Background tasks" onClick={close}>
                <ListChecks />
                <span>Background tasks</span>
              </a>
            )}
            {mobile ? (
              <button
                title="Notifications"
                onClick={() => {
                  seen()
                  open('notifications')
                }}
              >
                {notificationLabel}
              </button>
            ) : (
              <FootPopover
                id="notifications"
                title="Notifications"
                opened={seen}
                trigger={<button title="Notifications">{notificationLabel}</button>}
              >
                <NotificationList close={() => modal('')} />
              </FootPopover>
            )}
            <div className="dsProfile">
              <Menu.Root modal={false}>
                <Menu.Trigger title={user} aria-label={'Account menu for ' + user}>
                  <UserRound className="avatar" aria-hidden="true" />
                  <span>
                    {user}
                    <small>
                      {session.mode === 'demo' ? 'Demo · ' : ''}
                      {errors.system ? 'Unavailable' : data.system?.name || 'DiskStation'}
                    </small>
                  </span>
                  <ChevronsUpDown />
                </Menu.Trigger>
                <Menu.Portal container={app.shell}>
                  <Menu.Positioner
                    className="positioner"
                    side="top"
                    align="start"
                    sideOffset={6}
                    collisionPadding={8}
                  >
                    <Menu.Popup aria-label="Account" className="options accountMenu">
                      <div className="accountIdentity">
                        <strong>{user}</strong>
                        <small>
                          {session.mode === 'demo'
                            ? 'Demo · Changes last until reload'
                            : data.system?.name || 'DiskStation'}
                        </small>
                      </div>
                      <Menu.Separator className="accountDivider" />
                      <Menu.Item
                        className="option"
                        onClick={() => {
                          close()
                          go('system')
                        }}
                      >
                        <Server />
                        System information
                      </Menu.Item>
                      <Menu.Item
                        className="option"
                        onClick={() => {
                          close()
                          go('preferences')
                        }}
                      >
                        <Settings />
                        Preferences
                      </Menu.Item>
                      <Menu.Item className="option" onClick={() => open('keys')}>
                        <Keyboard />
                        Keyboard shortcuts <kbd>?</kbd>
                      </Menu.Item>
                      {session.url ? (
                        <>
                          <Menu.Separator className="accountDivider" />
                          <Menu.Item
                            className="option"
                            onClick={() => {
                              close()
                              logout()
                            }}
                          >
                            <LogOut />
                            {session.mode === 'live' ? 'Sign out' : 'Connect to NAS'}
                          </Menu.Item>
                        </>
                      ) : null}
                    </Menu.Popup>
                  </Menu.Positioner>
                </Menu.Portal>
              </Menu.Root>
              <button
                className="icon"
                title={editing ? 'Finish customizing' : 'Customize sidebar'}
                aria-label="Customize sidebar"
                aria-pressed={!!editing}
                onClick={() => modal(editing ? '' : 'sidebar')}
              >
                <Settings2 />
              </button>
            </div>
          </div>
        </>
      )}
    </aside>
  )
}

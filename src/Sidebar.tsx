import { appDestination, appPinKey } from './appRuntime'
import { useNotifications } from './Jobs'
import { useState, type ReactNode } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ArrowLeft,
  ArrowDownUp,
  Bell,
  ChevronsUpDown,
  FolderClosed,
  GripVertical,
  PanelLeft,
  Pin,
  PinOff,
  Plus,
  Search,
  Settings2,
  UserRound,
  X,
  ListChecks,
} from 'lucide-react'
import { Dialog, useApp } from './ui'
import { adminPage, destination, destinations, groups, isAdmin, linkLabel, pinnedId } from './navigation'
import { dismissTransfer, useTransfers } from './fileTransfers'
import { shortcut } from './format'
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
export function PinLink({ id: key, label }: { id: string; label: string }) {
  const { layout, save, canonical } = useLayout()
  const { notice } = useApp()
  const id = canonical(key)
  const pinned = layout[1].items.includes(id)
  const action = (pinned ? 'Unpin ' : 'Pin ') + label
  return (
    <button
      type="button"
      className="icon"
      title={action}
      aria-label={action}
      onClick={() => {
        const group = layout[1]
        if (pinned) group.items = group.items.filter((x) => x !== id)
        else group.items.push(id)
        save()
        notice(pinned ? 'Removed from pinned' : 'Pinned to sidebar')
      }}
    >
      {pinned ? <PinOff /> : <Pin />}
    </button>
  )
}

export function SidebarEditor({ close, add = false }: { close: () => void; add?: boolean }) {
  const { layout, save } = useLayout()
  const { setPrefs, session, data } = useApp()
  const list = destinations(data, session)
  const [section, choose] = useState(add ? 1 : -1),
    [q, set] = useState(''),
    [name, rename] = useState('')
  const [moving, drag] = useState('')
  const group = layout[section]
  const move = (g: (typeof layout)[number], i: number, j: number) => {
    const [id] = g.items.splice(i, 1)
    g.items.splice(j, 0, id)
    save()
  }
  return (
    <Dialog title={group ? 'Add to ' + (group.name || 'navigation') : 'Customize sidebar'} close={close}>
      {group ? (
        <>
          <div className="searchField">
            <Search />
            <input placeholder="Find a page, app or folder" value={q} onChange={(e) => set(e.target.value)} />
          </div>
          <div className="results">
            {list
              .filter(
                ([id, label]) =>
                  id !== 'overview' && (label + ' ' + id).toLowerCase().includes(q.toLowerCase()),
              )
              .map(([id, label, Icon]) => (
                <button
                  key={id}
                  disabled={group.items.includes(id)}
                  onClick={() => {
                    group.items.push(id)
                    save()
                    choose(-1)
                    set('')
                  }}
                >
                  <Icon />
                  {label}
                  <small>{group.items.includes(id) ? 'Added' : id.split('/')[0]}</small>
                </button>
              ))}
          </div>
          <footer>
            <button className="btn" onClick={() => choose(-1)}>
              Back
            </button>
          </footer>
        </>
      ) : (
        <>
          {layout.map((g, gi) =>
            gi === 2 && !isAdmin(session) ? null : (
              <section key={gi}>
                <div className="toolRow">
                  <h3>{g.name || 'Navigation'}</h3>
                  {gi >= 3 && (
                    <button
                      aria-label={'Remove ' + g.name}
                      className="icon"
                      onClick={() => {
                        layout.splice(gi, 1)
                        save()
                      }}
                    >
                      <X />
                    </button>
                  )}
                  <button className="textLink" onClick={() => choose(gi)}>
                    <Plus />
                    Add
                  </button>
                </div>
                {g.items.map((id, i) => {
                  const [, label, I] = linkLabel(id, list)
                  if (adminPage(id) && !isAdmin(session)) return null
                  return (
                    <div
                      className="setting layoutLine"
                      draggable
                      key={id}
                      onDragStart={() => drag(id)}
                      onDragEnd={() => drag('')}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => {
                        const from = g.items.indexOf(moving)
                        if (from >= 0) move(g, from, i)
                      }}
                    >
                      <GripVertical />
                      <I />
                      <b>{label}</b>
                      <button
                        className="icon"
                        disabled={!i}
                        aria-label={'Move ' + label + ' up'}
                        onClick={() => move(g, i, i - 1)}
                      >
                        <ArrowUp />
                      </button>
                      <button
                        className="icon"
                        disabled={i === g.items.length - 1}
                        aria-label={'Move ' + label + ' down'}
                        onClick={() => move(g, i, i + 1)}
                      >
                        <ArrowDown />
                      </button>
                      <button
                        className="icon"
                        aria-label={'Hide ' + label}
                        onClick={() => {
                          g.items.splice(i, 1)
                          save()
                        }}
                      >
                        <X />
                      </button>
                    </div>
                  )
                })}
              </section>
            ),
          )}
          <form
            className="inline"
            onSubmit={(e) => {
              e.preventDefault()
              if (name.trim()) {
                layout.push({ name: name.trim(), items: [] })
                save()
                rename('')
              }
            }}
          >
            <input
              aria-label="New section"
              value={name}
              maxLength={32}
              onChange={(e) => rename(e.target.value)}
              placeholder="New section"
            />
            <button className="btn" disabled={!name.trim()}>
              Add section
            </button>
          </form>
          <footer>
            <button
              className="btn"
              onClick={() => setPrefs({ groups, pinOrder: [], pins: ['Media', 'Backups'] })}
            >
              Reset sidebar
            </button>
            <button className="btn primary" onClick={close}>
              Done
            </button>
          </footer>
        </>
      )}
    </Dialog>
  )
}

export function Transfers({ close }: { close: () => void }) {
  const items = useTransfers()
  return (
    <Dialog title="Transfers" close={close}>
      {!items.length ? (
        <p>No transfers this session.</p>
      ) : (
        items.map((t) => (
          <div key={t.id} className="setting">
            <div>
              <b>{t.label}</b>
              <p>{t.error || t.status}</p>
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
    </Dialog>
  )
}
export function Sidebar({
  mobile,
  close,
  lastSeen,
  seen,
  control,
}: {
  mobile: boolean
  close: () => void
  lastSeen: number
  seen: () => void
  control?: ReactNode
}) {
  const { prefs, setPrefs, page, part, session, modal, data, errors } = useApp()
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
  const user = session.mode === 'demo' ? 'Alex Morgan' : session.user
  const files = page === 'files' && tree && (mobile || !prefs.rail)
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
        draggable={gi >= 0}
        onDragStart={(e) => {
          start(id)
          e.dataTransfer.setData('text/plain', label)
        }}
        onDragEnd={() => start('')}
        onDragOver={(e) => {
          if (drag && gi >= 0) e.preventDefault()
        }}
        onDrop={(e) => {
          if (!drag || gi < 0 || drag === id) return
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
          <button className="dsSearch" aria-label="Search" title="Search" onClick={() => open('search')}>
            <Search />
            <span>Search</span>
            <kbd>{shortcut} K</kbd>
          </button>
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
                  i === 2 && !admin ? null : (
                    <div key={i}>
                      {group.name && (
                        <small>
                          {group.name}
                          {i === 1 && (
                            <button title="Add a pin" aria-label="Add a pin" onClick={() => open('addpin')}>
                              <Plus />
                            </button>
                          )}
                        </small>
                      )}
                      {group.items.map((id) => navItem(id, i))}
                    </div>
                  ),
                )}
                {page === 'files' && (
                  <button className="returnLink" onClick={() => setTree(true)}>
                    <FolderClosed />
                    Folder tree
                  </button>
                )}
              </>
            )}
          </nav>
          <div className="asideFoot">
            <button title="Transfers" onClick={() => open('transfers')}>
              <ArrowDownUp />
              <span>Transfers</span>
              {!!transfers.length && <strong>{transfers.length}</strong>}
            </button>
            {admin && (
              <a href="#jobs" title="Background tasks" onClick={close}>
                <ListChecks />
                <span>Background tasks</span>
              </a>
            )}
            <button
              title="Notifications"
              onClick={() => {
                seen()
                open('notifications')
              }}
            >
              <Bell />
              <span>Notifications</span>
              {unread && <i />}
            </button>
            <div className="dsProfile">
              <button title={user} onClick={() => open('account')}>
                <UserRound className="avatar" aria-hidden="true" />
                <span>
                  {user}
                  <small>
                    {session.mode === 'demo' ? 'Demo · ' : ''}
                    {errors.system ? 'Unavailable' : data.system?.name || 'DiskStation'}
                  </small>
                </span>
                <ChevronsUpDown />
              </button>
              <button
                className="icon"
                title="Customize sidebar"
                aria-label="Customize sidebar"
                onClick={() => open('sidebar')}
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

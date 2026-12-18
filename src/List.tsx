import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Menu } from '@base-ui/react/menu'
import {
  columnFilteringFeature,
  columnVisibilityFeature,
  createFilteredRowModel,
  createSortedRowModel,
  filterFn_includesString,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_basic,
  tableFeatures,
  useTable,
  type ColumnDef,
} from '@tanstack/react-table'
import { useVirtualizer } from '@tanstack/react-virtual'
import { ArrowDown, ArrowUp, Check, Columns3 } from 'lucide-react'
import { Choice, useApp, type ListPreference } from './ui'
import { nice } from './format'

const features = tableFeatures({
  columnFilteringFeature,
  columnVisibilityFeature,
  rowSortingFeature,
  filteredRowModel: createFilteredRowModel(),
  sortedRowModel: createSortedRowModel(),
})

// The first field identifies the row and is always visible.
const fields = {
  files: ['name', 'size', 'modified'],
  logs: ['message', 'time', 'user', 'level'],
  users: ['name', 'description', 'email', 'status'],
  groups: ['name', 'description'],
  shares: ['name', 'description', 'volume', 'used'],
  packages: ['name', 'version', 'status'],
}
export type ListKind = keyof typeof fields
const empty: never[] = []

function columnsFor<T extends Record<string, unknown>>(kind: ListKind): ColumnDef<typeof features, T>[] {
  const columns: ColumnDef<typeof features, T>[] = fields[kind].map((id) => ({
    id,
    accessorFn: (row) =>
      id === 'status' && kind === 'users' ? (row.disabled ? 'Disabled' : 'Active') : (row[id] ?? ''),
    sortFn: ['size', 'modified', 'time', 'used'].includes(id) ? sortFn_basic : sortFn_alphanumeric,
  }))
  if (kind === 'files')
    columns.push({ id: 'folder', accessorFn: (row) => Number(row.folder), sortFn: sortFn_basic })
  columns.push({
    id: 'search',
    accessorFn: (row) => (kind === 'files' ? row.name : Object.values(row).join(' ')),
    filterFn: filterFn_includesString,
  })
  return columns
}

export function useList<T extends Record<string, unknown>>(
  kind: ListKind,
  data: T[] | undefined,
  filter: string,
) {
  const { prefs, setPrefs, shell, part } = useApp()
  const files = kind === 'files'
  const defaults = useMemo<ListPreference>(
    () => ({
      sort: files ? 'name' : kind === 'logs' ? 'time' : '',
      desc: kind === 'logs',
      hidden: kind === 'logs' ? ['level'] : [],
      grid: false,
    }),
    [kind, files],
  )
  const view = prefs.views[kind] ?? defaults
  function update(patch: Partial<ListPreference>) {
    setPrefs({ views: { ...prefs.views, [kind]: { ...view, ...patch } } })
  }
  const columns = useMemo(() => columnsFor<T>(kind), [kind])
  const { sort, desc, hidden, grid } = view
  const state = useMemo(
    () => ({
      columnFilters: filter ? [{ id: 'search', value: filter }] : [],
      columnVisibility: Object.fromEntries(hidden.map((id) => [id, false])),
      sorting: [...(files ? [{ id: 'folder', desc: true }] : []), ...(sort ? [{ id: sort, desc }] : [])],
    }),
    [filter, hidden, sort, desc, files],
  )
  const table = useTable({ features, columns, data: data ?? empty, state })
  function visible(id: string) {
    return !!table.getColumn(id)?.getIsVisible()
  }
  const options: [string, string][] = fields[kind].map((id) => [id, nice(id)])
  if (!files) options.unshift(['', 'Default order'])
  const controls = (
    <div className="inline listControls">
      <Choice
        label={'Sort ' + (kind === 'logs' ? 'activity' : kind)}
        value={sort}
        options={options}
        change={(value) => update({ sort: value })}
      />
      <button
        className="icon"
        aria-label="Reverse order"
        disabled={!sort}
        title={desc ? 'Descending' : 'Ascending'}
        onClick={() => update({ desc: !desc })}
      >
        {desc ? <ArrowDown /> : <ArrowUp />}
      </button>
      {!grid && (
        <Menu.Root>
          <Menu.Trigger className="icon" aria-label="Visible columns" title="Visible columns">
            <Columns3 />
          </Menu.Trigger>
          <Menu.Portal container={shell}>
            <Menu.Positioner className="positioner" align="end" sideOffset={4}>
              <Menu.Popup className="options" aria-label="Visible columns">
                {fields[kind].slice(1).map((id) => (
                  <Menu.CheckboxItem
                    key={id}
                    className="option"
                    checked={visible(id)}
                    closeOnClick={false}
                    onCheckedChange={(checked) =>
                      update({ hidden: checked ? hidden.filter((x) => x !== id) : [...hidden, id] })
                    }
                  >
                    {nice(id)}
                    <Menu.CheckboxItemIndicator>
                      <Check />
                    </Menu.CheckboxItemIndicator>
                  </Menu.CheckboxItem>
                ))}
                <Menu.Item className="option" onClick={() => update(defaults)}>
                  Reset view
                </Menu.Item>
              </Menu.Popup>
            </Menu.Positioner>
          </Menu.Portal>
        </Menu.Root>
      )}
    </div>
  )
  const resetKey = JSON.stringify([kind, part, filter, sort, desc])
  return { rows: table.getRowModel().rows, visible, grid, sort, desc, update, controls, resetKey }
}

type RowsProps<T> = {
  rows: readonly T[]
  label: string
  resetKey: string
  grid?: boolean
  children: (row: T, index: number) => ReactNode
}

export function Rows<T>(props: RowsProps<T>) {
  if (props.rows.length <= 80) {
    return (
      <div key={props.resetKey} className={props.grid ? 'listRows tiles' : 'listRows'}>
        {props.rows.map(props.children)}
      </div>
    )
  }
  return <VirtualRows {...props} />
}

function VirtualRows<T>({ rows, label, grid, children, resetKey }: RowsProps<T>) {
  const viewport = useRef<HTMLDivElement>(null)
  const [columns, setColumns] = useState(1)
  useLayoutEffect(() => {
    if (!grid) return
    const element = viewport.current!
    // Match the minimum tile width and gap in .tiles, including the last partial row.
    const resize = () => setColumns(Math.max(1, Math.floor((element.clientWidth + 12) / 167)))
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(element)
    return () => observer.disconnect()
  }, [grid])
  const width = grid ? columns : 1
  const virtual = useVirtualizer({
    count: Math.ceil(rows.length / width),
    getScrollElement: () => viewport.current,
    estimateSize: () => (grid ? 155 : 54),
    overscan: 6,
  })
  useLayoutEffect(() => {
    viewport.current!.scrollTop = 0
    virtual.measure()
  }, [resetKey, width, grid, virtual])
  return (
    <div className="viewport" ref={viewport} role="region" aria-label={label} tabIndex={0}>
      <div style={{ height: virtual.getTotalSize(), position: 'relative' }}>
        {virtual.getVirtualItems().map((item) => {
          const start = item.index * width
          return (
            <div
              key={item.key}
              data-index={item.index}
              ref={virtual.measureElement}
              className={grid ? 'virtualRow tiles' : 'virtualRow'}
              style={{ transform: 'translateY(' + item.start + 'px)' }}
            >
              {grid
                ? rows.slice(start, start + width).map((row, i) => children(row, start + i))
                : children(rows[start], start)}
            </div>
          )
        })}
      </div>
    </div>
  )
}

import type { Entry } from '../server/model.ts'

// randomUUID requires HTTPS. LAN deployments may still run over HTTP.
export function transferId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(
    bytes,
    (value, i) => ([4, 6, 8, 10].includes(i) ? '-' : '') + value.toString(16).padStart(2, '0'),
  ).join('')
}

export type Job = 'copy' | 'move' | 'delete' | 'upload'
export type Resolution = 'overwrite' | 'skip' | 'both'
export type Source = Entry & { file?: File }
export const parent = (path: string) => path.slice(0, path.lastIndexOf('/'))
export const inBin = (path: string) => /^\/[^/]+\/#recycle(?:\/|$)/i.test(path)
export const protectedPath = (path: string) => !parent(path) || /^\/[^/]+\/#recycle$/i.test(path)
export function uniqueName(name: string, folder: boolean, names: Set<string>) {
  const dot = folder ? -1 : name.lastIndexOf('.')
  const prefix = dot > 0 ? name.slice(0, dot) : name,
    suffix = dot > 0 ? name.slice(dot) : ''
  for (let i = 2; ; i++) {
    const next = prefix + ' (' + i + ')' + suffix
    if (!names.has(next)) return next
  }
}

export function chooseRange<T extends Pick<Entry, 'path'>>(
  rows: T[],
  selected: Set<string>,
  anchor: number,
  index: number,
  shift: boolean,
  multi: boolean,
) {
  const next = new Set(multi ? selected : [])
  if (shift && anchor >= 0 && anchor < rows.length) {
    for (let i = Math.min(index, anchor); i <= Math.max(index, anchor); i++) next.add(rows[i].path)
  } else if (multi && next.has(rows[index].path)) next.delete(rows[index].path)
  else next.add(rows[index].path)
  return next
}

export type PlanItem = { entry: Source; name: string; overwrite: boolean }
export type Conflict = { entry: Source; allowOverwrite: boolean }
export function plan(
  job: Job,
  entries: Source[],
  target: string,
  existing: Entry[],
  decisions: Map<string, Resolution>,
) {
  const occupied = new Map(existing.map((e) => [e.name, e.folder]))
  const names = new Set(occupied.keys())
  const scheduled = new Set<string>()
  const folders = new Set(entries.filter((entry) => entry.folder).map((entry) => entry.path))
  const queue: PlanItem[] = [],
    conflicts: Conflict[] = []
  let skipped = 0
  for (const entry of entries) {
    if (job !== 'upload' && protectedPath(entry.path)) throw Error('Select items inside a shared folder.')
    if (job !== 'upload' && folders.size) {
      let ancestor = parent(entry.path)
      while (ancestor && !folders.has(ancestor)) ancestor = parent(ancestor)
      if (ancestor) throw Error('The selection includes a folder and its contents. Select the folder only.')
    }
    const same = job !== 'upload' && parent(entry.path) === target
    if (job === 'delete') {
      queue.push({ entry, name: entry.name, overwrite: false })
      continue
    }
    if (job === 'move' && same) throw Error('Choose a different destination.')
    if (target === entry.path || target.startsWith(entry.path + '/'))
      throw Error('A folder cannot contain itself.')
    let name = entry.name,
      overwrite = false
    if (names.has(name)) {
      const choice = decisions.get(entry.path)
      const allowOverwrite = !same && !scheduled.has(name) && occupied.get(name) === entry.folder
      if (choice === 'skip') {
        skipped++
        continue
      }
      if (choice === 'overwrite' && allowOverwrite) overwrite = true
      else if (choice === 'both') name = uniqueName(name, entry.folder, names)
      else {
        conflicts.push({ entry, allowOverwrite })
        continue
      }
    }
    names.add(name)
    scheduled.add(name)
    queue.push({ entry, name, overwrite })
  }
  return { queue, conflicts, skipped }
}

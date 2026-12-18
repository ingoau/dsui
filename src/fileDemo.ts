import type { Entry } from '../server/model.ts'
import { inBin, parent, protectedPath, transferId, uniqueName } from './filePlan.ts'

export function createFileDemo(
  get: () => Entry[],
  set: (items: Entry[]) => void,
  contents: Map<string, Blob>,
) {
  const tasks = new Map<string, Entry[]>()
  const links = new Map<string, { id: string; path: string; url: string; expires: string; status: string }>()
  const ops = new Set([
    'fileUpload',
    'fileTransfer',
    'fileSearch',
    'fileSearchPage',
    'fileSearchEnd',
    'fileLinks',
    'fileShare',
    'fileRequest',
    'fileUnshare',
    'fileDiscardStage',
  ])
  return {
    has: (op: string) => ops.has(op),
    async request(op: string, b: any) {
      let files = get()
      const find = (path: string) => files.find((f) => f.path === path)
      const remove = (path: string) => {
        contents.delete(path)
        files = files.filter((f) => f.path !== path)
      }
      switch (op) {
        case 'fileSearch': {
          const id = transferId()
          const pattern = b.query
            .split('')
            .map((char: string) =>
              char === '*' ? '.*' : char === '?' ? '.' : char.replace(/[.*+?^$(){\x7d|[\]\\]/g, '\\$&'),
            )
            .join('')
          const matches = new RegExp(pattern, 'i')
          tasks.set(
            id,
            files.filter((f) => f.path.startsWith(b.path + '/') && parent(f.path) && matches.test(f.name)),
          )
          return { taskid: id }
        }
        case 'fileSearchPage': {
          const results = tasks.get(b.taskid) || []
          return { files: results.slice(b.offset, b.offset + 250), finished: true, total: results.length }
        }
        case 'fileSearchEnd':
          tasks.delete(b.taskid)
          return {}
        case 'fileRequest':
        case 'fileShare': {
          const id = transferId()
          const created = {
            id,
            path: b.path,
            url: 'https://demo.invalid/sharing/' + id,
            expires: b.expires,
            status: 'valid',
            request: op === 'fileRequest',
          }
          links.set(id, created)
          return created
        }
        case 'fileLinks':
          return [...links.values()]
        case 'fileUnshare':
          links.delete(b.id)
          return {}
        case 'fileUpload': {
          const p = b.target + '/' + b.name
          if (find(p) && (!b.overwrite || find(p)?.folder)) throw Error('That name is in use.')
          remove(p)
          files.push({ path: p, name: b.name, folder: false, size: b.file.size, modified: Date.now() })
          contents.set(p, b.file)
          break
        }
        case 'fileDiscardStage':
          if (!files.some((f) => parent(f.path) === b.path)) remove(b.path)
          break
        case 'fileTransfer': {
          const entry = find(b.path)
          if (!entry || protectedPath(b.path)) throw Error('Cannot modify this item.')
          const tree = files.filter((f) => f.path === b.path || f.path.startsWith(b.path + '/'))
          let dest = b.target + '/' + entry.name
          if (b.action === 'delete') {
            if (inBin(b.path)) {
              tree.forEach((f) => remove(f.path))
              break
            }
            const root = '/' + b.path.split('/')[1]
            const bin = root + '/#recycle'
            const folder = bin + b.path.slice(root.length, b.path.lastIndexOf('/'))
            let dir = root
            for (const name of folder.slice(root.length + 1).split('/')) {
              dir += '/' + name
              if (!find(dir)) files.push({ name, path: dir, folder: true, modified: Date.now(), size: 0 })
            }
            dest = folder + '/' + entry.name
            if (find(dest))
              dest =
                folder +
                '/' +
                uniqueName(
                  entry.name,
                  entry.folder,
                  new Set(files.filter((f) => parent(f.path) === folder).map((f) => f.name)),
                )
          }
          if (dest === entry.path || dest.startsWith(entry.path + '/') || !find(parent(dest))?.folder)
            throw Error('Choose a different destination.')
          const additions = tree.map((f) => {
            const p = dest + f.path.slice(b.path.length)
            if (find(p) && (!b.overwrite || find(p)?.folder !== f.folder)) throw Error('That name is in use.')
            return { from: f.path, file: { ...f, path: p, name: p.slice(p.lastIndexOf('/') + 1) } }
          })
          for (const { from, file } of additions) {
            remove(file.path)
            files.push(file)
            const data = contents.get(from)
            if (data) contents.set(file.path, data)
          }
          if (b.action !== 'copy') tree.forEach((f) => remove(f.path))
          break
        }
      }
      set(files)
      return { finished: true }
    },
  }
}

import { useEffect, useRef, useState } from 'react'
import { resources, type Session, type Data, type Resource, type Entry } from '../server/model.ts'
import { panels } from '../server/settings.ts'
import { demo, demoFiles } from './demo.ts'
import { api } from './format.ts'

export function useStore(session: Session, interval: number) {
  const local = session.mode === 'demo'
  const [data, setData] = useState<Partial<Data>>(() => (local ? structuredClone(demo) : {}))
  const [errors, setErrors] = useState<Partial<Record<Resource, string>>>({})
  const [version, update] = useState(0)
  const [last, setLast] = useState(Date.now())
  const [loading, setLoading] = useState(!local)
  const files = useRef<Entry[]>([...demoFiles])
  const contents = useRef(new Map<string, Blob>())
  const memberships = useRef(new Map<string, Set<string>>())
  const settings = useRef(new Map(panels.map((p) => [p.id, p.sample])))
  const inflight = useRef(new Set<Resource>())
  const recent = useRef(new Map<string, { time: number; value: any }>())
  async function read(key: Resource) {
    if (local || inflight.current.has(key)) return
    inflight.current.add(key)
    try {
      const response = await api(key)
      setData((prev) => {
        if (key !== 'metrics') return { ...prev, [key]: response }
        const metric = response[0],
          old = prev.metrics ?? []
        const prior = old.at(-1)
        const list = prior && metric.time - prior.time < 4000 ? old.slice(0, -1) : old
        return { ...prev, metrics: [...list.filter((m) => m.time > metric.time - 86400000), metric] }
      })
      setErrors((e) => ({ ...e, [key]: undefined }))
      setLast(Date.now())
    } catch (e) {
      setErrors((o) => ({ ...o, [key]: (e as Error).message }))
    } finally {
      inflight.current.delete(key)
    }
  }
  async function refresh(key?: Resource) {
    if (key) return read(key)
    recent.current.clear()
    setLoading(true)
    update((v) => v + 1)
    if (!local) {
      const queue = [...resources]
      await Promise.all(
        Array.from({ length: 3 }, async () => {
          while (queue.length) await read(queue.shift()!)
        }),
      )
    } else setLast(Date.now())
    setLoading(false)
  }
  useEffect(() => {
    if (!local) void refresh()
  }, [])
  useEffect(() => {
    if (local) return
    const timer = setInterval(() => {
      if (!document.hidden) void read('metrics')
    }, interval * 1000)
    const slow = setInterval(() => {
      if (!document.hidden) void refresh()
    }, 120000)
    return () => {
      clearInterval(timer)
      clearInterval(slow)
    }
  }, [interval])
  async function run(op: string, b: any = {}) {
    if (!local) {
      if (op === 'download') {
        const response = await fetch('/api/download', {
          method: 'POST',
          headers: { 'X-Harbor': '1', 'Content-Type': 'application/json' },
          body: JSON.stringify(b),
        })
        if (!response.ok) throw Error((await response.json()).error)
        return response.blob()
      }
      const cacheKey = op === 'panel' ? 'panel:' + b.id : op === 'files' ? 'files:' + b.path : ''
      const stored = recent.current.get(cacheKey)
      if (stored && !b.reload && Date.now() - stored.time < 15000) return stored.value
      const value = await api(op, b)
      if (cacheKey) {
        if (recent.current.size >= 24) recent.current.delete(recent.current.keys().next().value!)
        recent.current.set(cacheKey, { time: Date.now(), value })
      }
      if (!['files', 'panel', 'members', 'permission', 'snapshots', 'fileTask', 'fileStatus'].includes(op))
        void refresh()
      return value
    }
    if (op === 'panel') return settings.current.get(b.id)
    if (op === 'save') {
      const next = { ...settings.current.get(b.id), ...b.changes }
      settings.current.set(b.id, next)
      if (b.id === 'lan')
        setData((d) => ({ ...d, system: { ...d.system!, name: next.server_name as string } }))
      return next
    }
    if (op === 'files')
      return files.current.filter((f) => f.path.slice(0, f.path.lastIndexOf('/')) === b.path)
    if (op === 'download')
      return contents.current.get(b.path) ?? new Blob(['Welcome to Harbor — NAS demo file.\n'])
    if (op === 'members' || op === 'membership') {
      const group = b.group || b.name
      const members =
        memberships.current.get(group) ??
        new Set(data.users!.filter((_, i) => group === 'users' || i === 0).map((u) => u.name))
      if (op === 'membership') {
        if (b.member) members.add(b.user)
        else members.delete(b.user)
        memberships.current.set(group, members)
      }
      return { users: [...members].map((name) => ({ name })) }
    }
    if (op === 'permission')
      return {
        items: (b.groups ? data.groups! : data.users!).map((u, i) => ({
          name: u.name,
          is_admin: i === 0,
          is_writable: i === 0,
          is_readonly: i > 0 && i < 3,
          is_deny: i >= 3,
        })),
      }
    if (op === 'snapshots') return { snapshots: [] }
    if (op === 'fileTask') {
      const tree = files.current.filter((f) => f.path === b.path || f.path.startsWith(b.path + '/'))
      const dest = b.target + b.path.slice(b.path.lastIndexOf('/'))
      if (b.action !== 'delete') {
        if (files.current.some((f) => f.path === dest))
          throw Error('That name already exists in this folder.')
        for (const entry of tree) {
          const path = dest + entry.path.slice(b.path.length)
          files.current.push({ ...entry, path })
          if (contents.current.has(entry.path))
            contents.current.set(path, contents.current.get(entry.path)!)
        }
      }
      if (b.action !== 'copy') {
        files.current = files.current.filter((f) => !tree.includes(f))
        tree.forEach((f) => contents.current.delete(f.path))
      }
      update((v) => v + 1)
      return { finished: true }
    }
    if (op === 'upload') {
      const form = b as FormData,
        file = form.get('file') as File
      b = { name: file.name, path: form.get('path'), file }
    }
    if (['rename', 'mkdir', 'upload', 'createShare'].includes(op)) {
      const parent = op === 'rename' ? b.path.substring(0, b.path.lastIndexOf('/')) : b.path || ''
      const path = parent + '/' + b.name
      if (!b.name.trim() || b.name.includes('/') || files.current.some((f) => f.path === path))
        throw Error('Choose a unique name without slashes.')
      if (op === 'rename') {
        files.current = files.current.map((f) => {
          if (f.path !== b.path && !f.path.startsWith(b.path + '/')) return f
          const replacement = path + f.path.slice(b.path.length)
          if (contents.current.has(f.path)) {
            contents.current.set(replacement, contents.current.get(f.path)!)
            contents.current.delete(f.path)
          }
          return { ...f, path: replacement, name: b.path === f.path ? b.name : f.name }
        })
      } else {
        if (b.file) contents.current.set(path, b.file)
        files.current.push({
          path,
          name: b.name,
          folder: !b.file,
          size: b.file?.size || 0,
          modified: Date.now(),
        })
      }
    }
    if (
      ['createUser', 'createGroup'].includes(op) &&
      data[op === 'createUser' ? 'users' : 'groups']!.some((u) => u.name === b.name)
    )
      throw Error('Name already exists.')
    setData((d) => {
      const next = { ...d }
      if (op === 'createShare') next.shares = [...d.shares!, { ...b, used: 0 }]
      if (op === 'createUser')
        next.users = [...d.users!, { name: b.name, email: b.email, description: b.description }]
      if (op === 'createGroup') next.groups = [...d.groups!, { name: b.name, description: b.description }]
      if (op === 'account')
        next.users = d.users!.map((u) => (u.name === b.name ? { ...u, disabled: b.disabled } : u))
      if (op === 'package')
        next.packages = d.packages!.map((p) =>
          p.id === b.id ? { ...p, status: b.action === 'start' ? 'Running' : 'Stopped' } : p,
        )
      return next
    })
    update((v) => v + 1)
  }
  return { data, errors, run, version, refresh, last, loading }
}

import { useEffect, useRef, useState } from 'react'
import { useApp } from './ui'
import type { Entry } from '../server/model.ts'

// File Station searches run asynchronously. Clean their temporary index on
// replacement or unmount, including when a search is cancelled while starting.
type Results = { files: Entry[]; working: boolean; total: number; error?: string }
export function useFileSearch() {
  const { read } = useApp()
  const [results, set] = useState<Results>()
  const cancel = useRef<AbortController | null>(null)
  function clear() {
    cancel.current?.abort()
    set(undefined)
  }
  async function search(query: string, path: string) {
    cancel.current?.abort()
    const controller = new AbortController()
    cancel.current = controller
    const signal = controller.signal
    set({ working: true, files: [], total: 0 })
    let taskid = '',
      finished = false
    try {
      const task = await read('fileSearch', { query, path })
      taskid = task.taskid
      let files: Entry[] = []
      for (;;) {
        signal.throwIfAborted()
        const page = await read('fileSearchPage', { taskid, offset: files.length }, signal)
        finished = page.finished
        signal.throwIfAborted()
        if (!finished) {
          set({ files: page.files, working: true, total: page.total })
          await new Promise((resolve) => setTimeout(resolve, 550))
          continue
        }
        files = files.concat(page.files)
        const more = page.files.length > 0 && files.length < page.total
        set({ files, working: more, total: page.total })
        if (!more) break
      }
    } catch (e) {
      if (!signal.aborted) set({ files: [], working: false, total: 0, error: (e as Error).message })
    } finally {
      if (taskid) await read('fileSearchEnd', { taskid, stop: !finished }).catch(() => {})
    }
  }
  useEffect(() => () => cancel.current?.abort(), [])
  return { results, clear, search }
}

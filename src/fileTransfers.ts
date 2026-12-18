import { useSyncExternalStore } from 'react'
import { transferId } from './filePlan.ts'
import { nativeDownload } from './nativeDownload.ts'
import type { Entry } from '../server/model.ts'
import type { Job, PlanItem } from './filePlan.ts'

type Transfer = {
  id: string
  label: string
  progress: number
  status: 'running' | 'failed' | 'done' | 'cancelled'
  error?: string
  cancel?: () => void
}
type Context = { signal: AbortSignal; progress: (value: number) => void }
type Request = (op: string, body: unknown, signal?: AbortSignal) => Promise<any>
export function batchVerb(job: Job, queue: PlanItem[]) {
  if (job === 'move') {
    const copies = queue.filter((item) => item.name !== item.entry.name).length
    if (copies) return copies === queue.length ? 'Copy' : 'Move and copy'
  }
  return { copy: 'Copy', move: 'Move', delete: 'Delete', upload: 'Upload' }[job]
}
let transfers: Transfer[] = []
const listeners = new Set<() => void>()
function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}
const snapshot = () => transfers
function publish(list: Transfer[]) {
  transfers = list
  for (const notify of listeners) notify()
}
export const useTransfers = () => useSyncExternalStore(subscribe, snapshot)
export function clearTransfers() {
  for (const item of transfers) item.cancel?.()
  publish([])
}
export function dismissTransfer(id: string) {
  publish(transfers.filter((t) => t.id !== id || t.status === 'running'))
}

async function track(
  label: string,
  work: (ctx: Context) => Promise<void>,
  notice: (message: string) => void,
) {
  const id = transferId()
  const controller = new AbortController()
  function patch(change: Partial<Transfer>) {
    publish(transfers.map((item) => (item.id === id ? { ...item, ...change } : item)))
  }
  const progress = (value: number) => patch({ progress: Math.max(0, Math.min(99, Math.round(value * 100))) })
  const cancel = () => controller.abort()
  publish([
    { id, label, cancel, progress: 0, status: 'running' },
    ...transfers.filter((t, i) => i < 29 || t.status === 'running'),
  ])
  try {
    await work({ signal: controller.signal, progress })
    if (!transfers.some((t) => t.id === id)) return
    patch({ status: 'done', progress: 100, cancel: undefined })
    notice(label + ' completed')
  } catch (e) {
    if (!transfers.some((t) => t.id === id)) return
    const cancelled = (e as Error).name === 'AbortError'
    const error = cancelled ? 'Cancelled. Completed items were kept.' : (e as Error).message
    patch({ status: cancelled ? 'cancelled' : 'failed', error, cancel: undefined })
    notice(error)
  }
}
function upload(file: File, name: string, target: string, overwrite: boolean, { signal, progress }: Context) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted()
    const request = new XMLHttpRequest()
    request.open('POST', '/api/fileUpload')
    request.setRequestHeader('X-DSUI', '1')
    request.setRequestHeader('X-File-Path', encodeURIComponent(target))
    request.setRequestHeader('X-File-Name', encodeURIComponent(name))
    if (overwrite) request.setRequestHeader('X-File-Overwrite', 'true')
    request.responseType = 'json'
    const abort = () => request.abort()
    signal.addEventListener('abort', abort, { once: true })
    request.onloadend = () => signal.removeEventListener('abort', abort)
    request.upload.onprogress = (e) => {
      if (e.lengthComputable) progress(e.loaded / e.total)
    }
    request.onabort = () => reject(signal.reason)
    request.onerror = () => reject(Error('Upload interrupted. Check the connection.'))
    request.onload = () => {
      if (request.status === 401) window.dispatchEvent(new Event('expired'))
      if (request.status !== 200 || !request.response?.ok)
        reject(Error(request.response?.error || 'Upload failed.'))
      else resolve()
    }
    request.send(file)
  })
}

export function transferBatch(
  job: Job,
  queue: PlanItem[],
  target: string,
  demo: boolean,
  read: Request,
  notice: (message: string) => void,
  refresh: () => void,
) {
  const verb = batchVerb(job, queue)
  const label = verb + ' ' + (queue.length === 1 ? queue[0].name : queue.length + ' items')
  return track(
    label,
    async ({ signal, progress }) => {
      async function transfer(
        action: Job,
        path: string,
        dest: string,
        overwrite: boolean,
        step: (p: number) => void,
      ) {
        signal.throwIfAborted()
        const task = await read('fileTransfer', {
          action,
          path,
          target: dest,
          ...(overwrite ? { overwrite: true } : {}),
        })
        if (task.finished) return
        const params = { action, taskid: task.taskid }
        for (;;) {
          if (signal.aborted) {
            await read('fileCancel', params)
            signal.throwIfAborted()
          }
          const result = await read('fileProgress', params)
          if (result.finished) return
          step(result.progress)
          await new Promise((r) => setTimeout(r, 700))
        }
      }
      try {
        for (const [i, item] of queue.entries()) {
          const { entry, name, overwrite } = item
          signal.throwIfAborted()
          const step = (p: number) => progress((i + p) / queue.length)
          if (job === 'upload') {
            if (demo) await read('fileUpload', { file: entry.file, target, name, overwrite })
            else await upload(entry.file!, name, target, overwrite, { signal, progress: step })
          } else if (name === entry.name) await transfer(job, entry.path, target, overwrite, step)
          else {
            // DSM cannot rename while moving. Copy conflicts to the destination's
            // staging folder so a cancelled rename never strands the only copy.
            const stageName = 'DSUI-transfer-' + transferId()
            const stage = target + '/' + stageName
            await read('mkdir', { path: target, name: stageName })
            try {
              await transfer('copy', entry.path, stage, false, (p) => step(p * 0.95))
              signal.throwIfAborted()
              await read('rename', { path: stage + '/' + entry.name, name })
              await transfer('move', stage + '/' + name, target, false, (p) => step(0.95 + p * 0.05))
              await read('fileDiscardStage', { path: stage })
            } catch (e) {
              throw Error(
                (e as Error).message + ' The source was kept. Check ' + stage + ' for unfinished items.',
              )
            }
          }
          step(1)
        }
      } finally {
        refresh()
      }
    },
    notice,
  )
}

type Picker = (options: {
  suggestedName: string
}) => Promise<{ createWritable: () => Promise<WritableStream<Uint8Array>> }>
export async function downloadFile(
  entry: Entry,
  demo: boolean,
  run: Request,
  notice: (message: string) => void,
) {
  const picker = (window as Window & { showSaveFilePicker?: Picker }).showSaveFilePicker
  if (!demo && !picker) {
    try {
      const { ticket } = await run('fileDownloadTicket', { path: entry.path })
      nativeDownload('fileDownload', ticket)
      notice('Check your browser downloads for ' + entry.name)
    } catch (e) {
      notice((e as Error).message)
    }
    return
  }
  return track(
    'Download ' + entry.name,
    async ({ signal, progress }) => {
      if (!demo && picker) {
        const file = await picker.call(window, { suggestedName: entry.name })
        const response = await fetch('/api/download', {
          method: 'POST',
          headers: { 'X-DSUI': '1', 'Content-Type': 'application/json' },
          body: JSON.stringify({ path: entry.path }),
          signal,
        })
        if (!response.ok || !response.body) {
          if (response.status === 401) window.dispatchEvent(new Event('expired'))
          throw Error((await response.json()).error || 'Download failed.')
        }
        let read = 0
        const data = response.body.pipeThrough(
          new TransformStream<Uint8Array, Uint8Array>({
            transform(chunk, controller) {
              read += chunk.byteLength
              if (entry.size > 0) progress(read / entry.size)
              controller.enqueue(chunk)
            },
          }),
        )
        const stream = await file.createWritable()
        await data.pipeTo(stream, { signal })
        return
      }
      const blob = await run('download', { path: entry.path })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = entry.name
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 60000)
    },
    notice,
  )
}

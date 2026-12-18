import type { IncomingMessage } from 'node:http'
import { HttpError } from './dsm.ts'

// A browser download cannot carry the custom authorization headers of a fetch.
// Issue a one-use handle in response to that fetch instead. Keep file paths and
// reusable public share credentials out of URLs, browser history and proxy logs.
export class DownloadTickets<T> {
  private pending = new Map<string, { value: T; expires: number }>()

  issue(value: T) {
    const now = Date.now()
    for (const [key, record] of this.pending) {
      if (record.expires <= now) this.pending.delete(key)
    }
    if (this.pending.size >= 256) throw new HttpError(429, 'Too many pending downloads. Try again shortly.')
    const ticket = crypto.randomUUID()
    this.pending.set(ticket, { value, expires: now + 60_000 })
    return { ticket }
  }

  take(ticket: string, req: IncomingMessage, origin: string): T {
    // Navigations often omit Origin. Enforce the configured host and reject
    // cross-site requests in browsers that send fetch metadata.
    const site = req.headers['sec-fetch-site']
    if (
      req.method !== 'GET' ||
      req.headers.host !== new URL(origin).host ||
      (site !== undefined && site !== 'same-origin') ||
      (req.headers.origin !== undefined && req.headers.origin !== origin)
    )
      throw new HttpError(403, 'Invalid download origin.')
    const record = this.pending.get(ticket)
    this.pending.delete(ticket)
    if (!record || record.expires <= Date.now())
      throw new HttpError(404, 'This download has expired. Start it again.')
    return record.value
  }
}

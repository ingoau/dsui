export function bytes(n: number, digits = 1) {
  if (!Number.isFinite(n) || n < 0) return '—'
  const i = Math.max(0, Math.min(5, Math.floor(Math.log10(n || 1) / 3)))
  return Number((n / 1000 ** i).toFixed(digits)) + ' ' + ['B', 'KB', 'MB', 'GB', 'TB', 'PB'][i]
}
export function ago(t: number) {
  const mins = Math.floor((Date.now() - t) / 60000)
  return !t
    ? '—'
    : mins < 1
      ? 'Just now'
      : mins < 60
        ? mins + ' min ago'
        : mins < 1440
          ? Math.floor(mins / 60) + ' hr ago'
          : new Date(t).toLocaleDateString()
}
export function health(s: string) {
  return /^(healthy|ok|normal|good|initialized|running|connected|active|enable|enabled|online|success|successful|succeeded|completed|passed|up to date|uptodate)$/i.test(
    s,
  )
}
export function go(page: string, part = '') {
  location.hash = page + (part ? '/' + encodeURIComponent(part) : '')
}
export function route() {
  const [page, value = ''] = location.hash.slice(1).split('/')
  try {
    return { page: page || 'overview', part: decodeURIComponent(value) }
  } catch {
    return { page: 'overview', part: '' }
  }
}
export const shortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'
export const nice = (name: string) => name.replaceAll('_', ' ').replace(/^./, (s) => s.toUpperCase())
export async function api<T = any>(path: string, body: unknown = {}, signal?: AbortSignal): Promise<T> {
  const file = body instanceof FormData
  const response = await fetch('/api/' + path, {
    method: 'POST',
    signal,
    headers: { 'X-DSUI': '1', ...(file ? {} : { 'Content-Type': 'application/json' }) },
    body: file ? body : JSON.stringify(body),
  })
  const result = await response.json()
  if (!response.ok) {
    if (response.status === 401 && path !== 'login') window.dispatchEvent(new Event('expired'))
    throw Object.assign(new Error(result.error || 'Request failed'), { code: result.code })
  }
  return result
}

const internal = process.env.DSM_URL?.replace(/\/$/, '') || ''
const external = process.env.DSM_PUBLIC_URL?.replace(/\/$/, '') || ''
if (external && (new URL(external).origin !== external || !/^https?:\/\//.test(external)))
  throw Error('Set DSM_PUBLIC_URL to the browser-facing DSM origin without a path.')

export const dsmBrowserOrigin = external || internal

// Only use this for links sent to the browser. Server requests keep using DSM_URL.
export function browserDsmLink(value: string) {
  if (!external || !internal) return value
  const url = new URL(value, internal)
  const target = new URL(external)
  const server = new URL(internal)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return value
  const share = /^\/(?:fb)?sharing\//.test(url.pathname)
  if (!share && url.hostname !== server.hostname && url.hostname !== target.hostname) return value
  // A standalone package may have its own port rather than DSM's management port.
  if (!share && url.port && url.port !== server.port && !['5000', '5001'].includes(url.port))
    target.port = url.port
  target.pathname = url.pathname
  target.search = url.search
  target.hash = url.hash
  return target.href
}

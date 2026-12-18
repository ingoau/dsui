import { HttpError, LoginError } from './dsm.ts'
import { canonicalAccount } from './model.ts'

const attempts = new Map<string, { user: string; time: number }[]>()
const windowMs = 5 * 60_000
// Reserve a slot before contacting DSM. Parallel submissions count toward the
// limit, but a successful sign-in or a normal OTP challenge doesn't count.
export async function signIn<T>(ip: string, account: string, submit: () => Promise<T>) {
  const time = Date.now()
  const user = canonicalAccount(account)
  const recent = attempts.get(ip) ?? []
  while (recent.length && recent[0].time <= time - windowMs) recent.shift()
  if (recent.length >= 8 || recent.filter((item) => item.user === user).length >= 5)
    throw new HttpError(429, 'Too many failed sign-ins. Try again in five minutes.')
  const attempt = { user, time }
  recent.push(attempt)
  attempts.set(ip, recent)
  let failed = false
  try {
    return await submit()
  } catch (err) {
    failed = err instanceof LoginError && err.code !== 403
    throw err
  } finally {
    const i = recent.indexOf(attempt)
    if (!failed && i >= 0) recent.splice(i, 1)
    if (!recent.length) attempts.delete(ip)
  }
}
setInterval(() => {
  for (const [key, rows] of attempts) if (rows.at(-1)!.time <= Date.now() - windowMs) attempts.delete(key)
}, windowMs).unref()

export class Activity {
  last = Date.now()
  private streams = 0
  expired() {
    return !this.streams && Date.now() - this.last >= 30 * 60_000
  }
  async transfer<T>(run: () => Promise<T>) {
    this.streams++
    try {
      return await run()
    } finally {
      this.streams--
      this.last = Date.now()
    }
  }
}

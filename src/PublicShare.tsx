import { useEffect, useState } from 'react'
import { ArrowUpRight, Download, Files, Link2Off, Upload } from 'lucide-react'
import { nativeDownload } from './nativeDownload'
import './publicShare.css'

type Guest = { request: boolean; portal: string; expires: string; direct: boolean }
function guestCall(op: 'publicShare' | 'publicShareTicket', token: string, signal: AbortSignal) {
  return fetch('/api/' + op, {
    method: 'POST',
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    headers: { 'X-DSUI': '1', 'X-DSUI-Share': token },
    signal,
  })
}

export function PublicShare() {
  const token = location.hash.slice('#public/'.length)
  const [guest, setGuest] = useState<Guest>()
  const [error, warn] = useState('')
  const [message, status] = useState('')
  const [loading, busy] = useState(false)
  const [controller] = useState(() => new AbortController())
  useEffect(() => {
    const request = new AbortController()
    guestCall('publicShare', token, request.signal)
      .then(async (response) => {
        if (!response.ok) throw Error()
        const item = (await response.json()) as Guest
        if (!/^https?:\/\//i.test(item.portal)) throw Error()
        setGuest(item)
      })
      .catch(() => {
        if (!request.signal.aborted) warn('This link is unavailable. Ask the sender for a new link.')
      })
    return () => {
      request.abort()
      controller.abort()
    }
  }, [token, controller])
  async function download() {
    busy(true)
    warn('')
    status('Starting download…')
    try {
      const response = await guestCall('publicShareTicket', token, controller.signal)
      if (!response.ok) throw Error()
      const { ticket } = await response.json()
      nativeDownload('publicShareDownload', ticket)
      status('Check your browser downloads for progress. If the download fails, open File Station.')
    } catch {
      if (!controller.signal.aborted) {
        status('')
        warn('This download needs File Station. The link may require a password or may have expired.')
      }
    } finally {
      busy(false)
    }
  }
  return (
    <main className="visitor">
      <section>
        <div className="visitorBrand">
          <img src="/dsui.svg" width={24} height={24} alt="" />
          DSUI
        </div>
        {guest ? (
          <>
            <h1>
              {guest.request ? <Upload /> : <Files />}
              {guest.request ? 'File request' : 'Shared files'}
            </h1>
            <p>
              {guest.request
                ? 'Send files to the requester without signing in. The upload opens in File Station.'
                : guest.direct
                  ? 'Download the shared item or open it in File Station.'
                  : 'Open this link in File Station to continue.'}
            </p>
            {guest.expires && guest.expires !== '0' && <small>Expires {guest.expires}</small>}
            <div className="visitorActions">
              {guest.direct && (
                <button onClick={download} disabled={loading}>
                  <Download />
                  {loading ? 'Downloading…' : 'Download'}
                </button>
              )}
              <a rel="noreferrer noopener" href={guest.portal}>
                {guest.request ? 'Upload in File Station' : 'Open File Station'}
                <ArrowUpRight />
              </a>
            </div>
          </>
        ) : error ? (
          <h1>
            <Link2Off />
            Link unavailable
          </h1>
        ) : (
          <p>Opening link…</p>
        )}
        {message && <p role="status">{message}</p>}
        {error && <p role="alert">{error}</p>}
      </section>
    </main>
  )
}

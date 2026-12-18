import { useRef, useState } from 'react'
import { Copy } from 'lucide-react'
import { nice } from './format'
import { useApp } from './ui'
import './sharing.css'

export type SharingLink = {
  id: string
  path: string
  url: string
  expires: string
  status: string
  publicURL?: string
  temporary?: boolean
  request?: boolean
}

export function sharingURL(link: SharingLink) {
  return link.publicURL ? new URL(link.publicURL, location.href).href : link.url
}

export function access(link: SharingLink) {
  return link.request ? 'Upload request' : 'View and download'
}

export function status(link: SharingLink) {
  return link.status === 'valid' ? 'Active' : nice(link.status)
}

export function expiry(link: SharingLink) {
  return link.expires && link.expires !== '0' ? link.expires : 'Never'
}

export function CopyLink({ link, manual }: { link: SharingLink; manual: () => void }) {
  const { notice } = useApp()
  return (
    <button
      className="icon"
      type="button"
      title="Copy link"
      aria-label="Copy link"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(sharingURL(link))
          notice('Link copied')
        } catch {
          manual()
        }
      }}
    >
      <Copy />
    </button>
  )
}

export function LinkDetails({ link, manual = false }: { link: SharingLink; manual?: boolean }) {
  const input = useRef<HTMLInputElement>(null)
  const [showHint, hint] = useState(manual)
  return (
    <div className="sharingDetails">
      <b>{link.path}</b>
      <small>
        {access(link)} · {status(link)} · {expiry(link) === 'Never' ? 'No expiry' : 'Expires ' + expiry(link)}
      </small>
      <div className="inline">
        <input
          ref={input}
          aria-label="Sharing link"
          readOnly
          value={sharingURL(link)}
          onFocus={(e) => {
            e.target.select()
            // Selecting scrolls to the end of the URL; keep its start (the host) in view.
            e.target.scrollLeft = 0
          }}
        />
        <CopyLink
          link={link}
          manual={() => {
            input.current?.select()
            hint(true)
          }}
        />
      </div>
      {showHint && <small role="status">Copy the selected link manually.</small>}
      {link.temporary && (
        <small>
          This DSUI URL expires when the server restarts. The original File Station link stays valid until its
          expiry date.
        </small>
      )}
      {link.publicURL && (
        <details>
          <summary>Original File Station link</summary>
          <input
            aria-label="Original File Station link"
            readOnly
            value={link.url}
            onFocus={(e) => e.target.select()}
          />
        </details>
      )}
    </div>
  )
}

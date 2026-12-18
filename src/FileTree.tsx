import { useState } from 'react'
import { ChevronRight, Folder, FolderOpen, HardDrive, Link2, Trash2 } from 'lucide-react'
import { useDirectory } from './store'
import { useApp, Skeleton } from './ui'
import { go } from './format'
import type { Entry } from '../server/model.ts'
import './files.css'

function TreeNode({ item, depth }: { item: Entry; depth: number }) {
  const { part } = useApp()
  const active = part === item.path
  const [expanded, set] = useState<boolean>()
  const open = expanded ?? part.startsWith(item.path + '/')
  const { data, error, isLoading, refetch } = useDirectory(item.path, open)
  const children = data?.filter((f) => f.folder)
  const [limit, more] = useState(50)
  const Icon = item.name === '#recycle' ? Trash2 : active || open ? FolderOpen : Folder
  return (
    <div className="fmTreeNode">
      <div
        className={'fmTreeLine' + (active ? ' active' : '')}
        data-fm-folder={item.path}
        style={{ paddingInlineStart: Math.min(depth, 4) * 11 }}
      >
        <button
          type="button"
          aria-expanded={open}
          aria-label={(open ? 'Collapse ' : 'Expand ') + item.path}
          onClick={() => set(!open)}
        >
          <ChevronRight />
        </button>
        <a
          href={'#files/' + encodeURIComponent(item.path)}
          aria-current={active ? 'page' : undefined}
          title={item.path}
          onClick={() => window.dispatchEvent(new Event('dsui:leave-search'))}
        >
          <Icon />
          <span>{item.name === '#recycle' ? 'Recycle bin' : item.name}</span>
        </a>
      </div>
      {open && (
        <>
          {error ? (
            <button className="fmTreeHint" onClick={() => void refetch()}>
              Retry
            </button>
          ) : isLoading ? (
            <div className="fmTreeHint">
              <Skeleton variant="line" />
            </div>
          ) : !children?.length ? (
            <small className="fmTreeHint">No subfolders</small>
          ) : null}
          {children?.slice(0, limit).map((f) => (
            <TreeNode key={f.path} item={f} depth={depth + 1} />
          ))}
          {children && children.length > limit && (
            <button className="fmTreeHint" onClick={() => more(limit + 50)}>
              Show more
            </button>
          )}
        </>
      )}
    </div>
  )
}

export function FileTree() {
  const { page, part, session, data: resources } = useApp()
  // On the root screen Files owns the request. A second active observer
  // mounted before the lazy screen would silently retry a failed listing.
  // Sharing links keeps this tree, and there nothing else lists the shares.
  const sharing = page === 'sharing'
  const { data } = useDirectory('', sharing || (!!part && !part.startsWith('?q=')))
  return (
    <div className="fmTree" aria-label="File navigation">
      <div className={'fmTreeLine' + (!part && !sharing ? ' active' : '')}>
        <a href="#files" onClick={() => window.dispatchEvent(new Event('dsui:leave-search'))}>
          <HardDrive />
          All shares
        </a>
      </div>
      {(session.mode === 'demo' || session.apis?.includes('SYNO.FileStation.Sharing')) && (
        <div className={'fmTreeLine' + (sharing ? ' active' : '')}>
          <button onClick={() => go('sharing')} aria-current={sharing ? 'page' : undefined}>
            <Link2 />
            Sharing links
          </button>
        </div>
      )}
      <div className="fmTreeLabel">Shared folders</div>
      {data?.map((f) => (
        <TreeNode key={f.path} item={f} depth={0} />
      ))}
      {part.startsWith('/') &&
        resources.shares?.find((s) => s.name === part.split('/')[1])?.bin !== false && (
          <div className="fmTreeLine">
            <button onClick={() => go('files', '/' + part.split('/')[1] + '/#recycle')}>
              <Trash2 />
              Recycle bin
            </button>
          </div>
        )}
    </div>
  )
}

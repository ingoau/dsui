import { packageKey } from './appRuntime'
import {
  LayoutGrid,
  FolderClosed,
  Link2,
  HardDrive,
  Activity,
  ScrollText,
  Users,
  FolderCog,
  Network,
  ShieldCheck,
  PanelsTopLeft,
  Package,
  Settings,
  Server,
  History,
  Boxes,
  Container,
  Timer,
  ListTree,
  DatabaseBackup,
  Camera,
  RefreshCw,
  ChartLine,
  type LucideIcon,
} from 'lucide-react'
import type { Data, Session } from '../server/model.ts'
import { panels } from '../server/settings.ts'

export type Destination = [string, string, LucideIcon, string?]
export const nav: Destination[] = [
  ['overview', 'Overview', LayoutGrid, 'o'],
  ['files', 'Files', FolderClosed, 'f'],
  ['sharing', 'Sharing links', Link2],
  ['storage', 'Storage', HardDrive, 's'],
  ['resources', 'Resources', Activity, 'r'],
  ['activity', 'Activity', ScrollText, 'a'],
  ['apps', 'Applications', Boxes],
  ['packages', 'Packages', Package],
  ['users', 'Users & groups', Users, 'u'],
  ['control', 'Control panel', PanelsTopLeft, 'c'],
  ['shares', 'Shared folders', FolderCog],
  ['network', 'Network', Network, 'n'],
  ['security', 'Security', ShieldCheck],
  ['jobs', 'Background tasks', ListTree],
  ['monitor', 'Operations', ListTree],
  ['monitor/docker', 'Docker', Container],
  ['monitor/processes', 'Processes', Activity],
  ['monitor/logs', 'Logs', ScrollText],
  ['monitor/scheduler', 'Task scheduler', Timer],
  ['protection', 'Hyper Backup', DatabaseBackup],
  ['protection/snapshots', 'Snapshots', Camera],
  ['protection/sync', 'Cloud Sync', RefreshCw],
  ['history', 'Resource history', ChartLine],
  ['system', 'System information', Server],
  ['preferences', 'Preferences', Settings],
  ['control/powerSchedule', 'Power schedule', History],
  ['control/bonds', 'Link aggregation', Network],
  ['control/ethernet', 'Network interfaces', Network],
]
// Package apps that DSUI shows itself are titled with the app's own name.
export const appPages: Record<string, [title: string, packageId: string]> = {
  'packages/downloads': ['Download Station', 'DownloadStation'],
  'packages/photos': ['Synology Photos', 'SynologyPhotos'],
}
export const adminPage = (id: string) =>
  !['overview', 'apps', 'files', 'sharing', 'resources', 'system', 'preferences', 'history'].includes(
    id.split('/')[0],
  )
export const isAdmin = (session: Session) => session.mode === 'demo' || session.admin === true
export const destination = (key: string) => {
  const [page, ...segments] = key.split('/')
  const part = segments.join('/')
  return '#' + page + (part ? '/' + encodeURIComponent(part) : '')
}
export const sidebarTitle = (panel: { id: string; title: string }) => panel.title

export function destinations(data: Partial<Data>, session: Session): Destination[] {
  const admin = isAdmin(session)
  return [
    ...nav.filter(([id]) => admin || !adminPage(id)),
    ...(session.apps ?? []).map((a) => ['apps/' + a.id, a.title, Boxes] as Destination),
    ...(admin ? panels.map((p) => ['control/' + p.id, sidebarTitle(p), Settings] as Destination) : []),
    ...(admin
      ? (data.packages ?? [])
          .filter((p) => !session.apps?.some((a) => a.id === p.id || a.launch === p.launch))
          .map((p) => [packageKey(p, session), p.name, Boxes] as Destination)
      : []),
    ...(data.shares ?? []).map((s) => ['files//' + s.name, s.name, FolderClosed] as Destination),
  ]
}
export type Group = { name: string; items: string[] }
export const groups: Group[] = [
  { name: '', items: ['files', 'storage', 'resources', 'activity', 'apps'] },
  { name: 'Pinned', items: ['monitor/docker', 'protection'] },
  { name: 'Management', items: ['packages', 'users', 'control'] },
]
export const pinnedId = (path: string) => 'files//' + path
export const linkLabel = (key: string, list: Destination[]): Destination =>
  list.find(([id]) => id === key) ?? [
    key,
    key.split('/').at(-1) || key,
    key.startsWith('files/') ? FolderClosed : Container,
  ]

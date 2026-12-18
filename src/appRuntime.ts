import type { Data, Session } from '../server/model.ts'
type Package = Data['packages'][number]
// Register DSUI hosts by package and DSM namespace. Package classes are data, never scripts on DSUI's origin.
const hosts = new Map<string, string>([
  ['DownloadStation', 'packages/downloads'],
  ['SynologyPhotos', 'packages/photos'],
  ['Docker', 'monitor/docker'],
  ['ContainerManager', 'monitor/docker'],
  ['SYNO.SDS.Docker.Application', 'monitor/docker'],
  ['FileStation', 'files'],
  ['SYNO.SDS.App.FileStation3.Instance', 'files'],
  ['HyperBackup', 'protection'],
  ['SYNO.SDS.Backup.Application', 'protection'],
  ['SnapshotReplication', 'protection/snapshots'],
  ['SYNO.SDS.DisasterRecovery.Application', 'protection/snapshots'],
  ['CloudSync', 'protection/sync'],
  ['SYNO.SDS.DSCloudSync.Instance', 'protection/sync'],
  ['LogCenter', 'monitor/logs'],
  ['SMBService', 'control/smb'],
  ['SynoFinder', 'files'],
])
export function launchTargets(pkg: Package, origin: string) {
  const running = /running|started|active/i.test(pkg.status) && !/not|inactive/i.test(pkg.status)
  const native = running ? hosts.get(pkg.id) || hosts.get(pkg.launch || '') : undefined
  const launch =
    running && origin && pkg.launch && /^SYNO(?:\.[\w$]+)+$/.test(pkg.launch)
      ? origin + '/index.cgi?launchApp=' + encodeURIComponent(pkg.launch)
      : undefined
  const portal =
    running && origin.startsWith('https:') && pkg.portal && /^\/[\w-]+\/$/.test(pkg.portal)
      ? origin + pkg.portal
      : undefined
  return { native, launch, portal }
}

// The package list, details view, native views and DSM launchers all pin the same app.
// Keep this identity stable while stopped so a restart restores direct navigation.
export function packageKey(pkg: Package, session: Session) {
  const entry = session.apps?.find((a) => a.id === pkg.id || a.launch === pkg.launch)
  if (entry) return 'apps/' + entry.id
  return (pkg.portal || pkg.launch || hosts.has(pkg.id) ? 'apps/' : 'packages/') + pkg.id
}
export function appPinKey(key: string, session: Session, data: Partial<Data>) {
  if (!key.startsWith('packages/') && !key.startsWith('apps/')) return key
  const pkg = data.packages?.find(
    (p) => key === 'packages/' + p.id || key === 'apps/' + p.id || key === hosts.get(p.id),
  )
  return pkg ? packageKey(pkg, session) : key
}

// Navigation, pins and command search use the same package/class resolution as the launcher.
// Preserve the original key for editing a pin and for apps with no DSUI view.
export function appDestination(key: string, session: Session, data: Partial<Data>) {
  if (!key.startsWith('apps/')) return key
  const id = key.slice(5)
  const entry = session.apps?.find((a) => a.id === id)
  const admin = session.mode === 'demo' || session.admin === true
  const pkg = admin
    ? data.packages?.find((p) => p.id === id || (entry && p.launch === entry.launch))
    : undefined
  if (entry?.url || (!entry && !pkg)) return key
  const { native } = launchTargets(
    pkg ?? { id, launch: entry?.launch, version: '', name: '', status: 'running' },
    '',
  )
  if (native && (admin || native === 'files')) return native
  return pkg && ((!entry && !pkg.portal) || !/^(running|active|started)$/i.test(pkg.status))
    ? 'packages/' + pkg.id
    : key
}

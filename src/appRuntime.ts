import type { Data } from '../server/model.ts'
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
  const native = hosts.get(pkg.id) || hosts.get(pkg.launch || '')
  const running = /running|started|active/i.test(pkg.status) && !/not|inactive/i.test(pkg.status)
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

import type { AppEntry } from './model.ts'
import { browserDsmLink, dsmBrowserOrigin } from './urls.ts'
const aliases: Record<string, string> = {
  FileBrowser: 'File Station',
  SynoFinder: 'Universal Search',
  ScsiTarget: 'SAN Manager',
  SMBService: 'SMB Service',
}
// Resolve only user-facing entries. Controllers, tray icons, preload helpers and secondary windows aren't launchers.
export function applicationRegistry(base: string, desktop: any): AppEntry[] {
  const apps = new Map<string, AppEntry>()
  const launches = new Set<string>()
  const hosts = new Set([new URL(base).hostname, new URL(dsmBrowserOrigin || base).hostname])
  for (const [path, classes] of Object.entries<any>(desktop?.JSConfig || {})) {
    const pkg = path.match(/^\/?webman\/3rdparty\/([\w.-]+)(?:\/|$)/)?.[1]
    if ((!pkg && path !== '.url') || !classes) continue
    // A package can publish several distinct URL launchers in its .url section.
    for (const [launch, config] of Object.entries<any>(classes['.url'] ?? classes)) {
      if (launches.has(launch)) continue
      if (!config || !['app', 'url'].includes(config.type) || !/^\w+(?:\.[\w$]+)+$/.test(launch)) continue
      if (config.type === 'app' && (!pkg || apps.has(pkg) || !/\.(Application|Instance)$/.test(launch)))
        continue
      const id = pkg && !apps.has(pkg) ? pkg : (pkg || 'url') + ':' + launch
      if (
        /\.(?:TrayApp|AppPrivilege|ContainerDetail|SharingUpload|Spotlight|Widget|Controller|JobTray|Explore)(\.|$)/.test(
          launch,
        ) ||
        config.hide ||
        config.hidden
      )
        continue
      const privilege = desktop.AppPrivilege?.[launch]
      if (
        privilege === false ||
        (!desktop.Session?.is_admin && privilege !== true && (!config.allUsers || config.grantPrivilege))
      )
        continue
      if (!config.title && !config.appWindow && privilege !== true) continue
      let url: string | undefined
      if (config.type === 'url') {
        try {
          if (typeof config.url !== 'string' || !config.url) continue
          const root = base + '/webman/'
          const target = new URL(
            config.url,
            !pkg || config.url.startsWith('3rdparty/') ? root : root + '3rdparty/' + pkg + '/',
          )
          if (
            !['http:', 'https:'].includes(target.protocol) ||
            !hosts.has(target.hostname) ||
            target.username ||
            target.password
          )
            continue
          if ([...target.searchParams.keys()].some((k) => /sid|token|passw/i.test(k))) continue
          if (target.pathname.startsWith('/webapi/')) continue
          url = browserDsmLink(target.href)
          if (!url.startsWith('https:')) continue
        } catch {
          continue
        }
      }
      const title =
        typeof config.title === 'string' && config.title && !config.title.includes(':')
          ? config.title.slice(0, 96)
          : aliases[id] || id.replace(/([a-z])([A-Z])/g, '$1 $2')
      apps.set(id, { id, title, launch, url, standalone: config.allowStandalone === true })
      launches.add(launch)
    }
  }
  return [...apps.values()]
}

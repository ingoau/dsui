import type { AppEntry } from './model.ts'
const aliases: Record<string, string> = {
  FileBrowser: 'File Station',
  SynoFinder: 'Universal Search',
  ScsiTarget: 'SAN Manager',
  SMBService: 'SMB Service',
}
// Resolve only user-facing entries. Controllers, tray icons, preload helpers and secondary windows aren't launchers.
export function applicationRegistry(base: string, desktop: any): AppEntry[] {
  const apps = new Map<string, AppEntry>()
  for (const [path, classes] of Object.entries<any>(desktop?.JSConfig || {})) {
    const id = path.match(/^\/?webman\/3rdparty\/([\w.-]+)\//)?.[1]
    if (!id || apps.has(id) || !classes) continue
    for (const [launch, config] of Object.entries<any>(classes)) {
      if (!config || !['app', 'url'].includes(config.type) || !/^\w+(?:\.[\w$]+)+$/.test(launch)) continue
      if (config.type === 'app' && !/\.(Application|Instance)$/.test(launch)) continue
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
          const target = new URL(config.url, base + '/webman/3rdparty/' + id + '/')
          if (
            target.protocol !== 'https:' ||
            target.hostname !== new URL(base).hostname ||
            target.username ||
            target.password
          )
            continue
          if ([...target.searchParams.keys()].some((k) => /sid|token|passw/i.test(k))) continue
          url = target.href
        } catch {
          continue
        }
      }
      const title =
        typeof config.title === 'string' && config.title && !config.title.includes(':')
          ? config.title.slice(0, 96)
          : aliases[id] || id.replace(/([a-z])([A-Z])/g, '$1 $2')
      apps.set(id, { id, title, launch, url, standalone: config.allowStandalone === true })
      break
    }
  }
  return [...apps.values()]
}

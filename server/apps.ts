import { DSM, HttpError, normalize, reads } from './dsm.ts'
import { setTimeout as delay } from 'node:timers/promises'
import { applicationRegistry } from './desktop.ts'
import { packageFingerprint, type Data } from './model.ts'
import { dsmBrowserOrigin } from './urls.ts'

type Installed = Data['packages'][number]
export type Offer = {
  id: string
  name: string
  version: string
  description: string
  size: number
  dependencies: string[]
  quick: boolean
  previous: string
}

// Installation and service startup are asynchronous. Re-discover only once DSM's
// actual inventory changes, including changes made outside this session.
const inventories = new WeakMap<DSM, string>()
async function refreshApplications(c: DSM, packages: Installed[]) {
  const current = packageFingerprint(packages)
  const previous = inventories.get(c)
  if (previous !== undefined && previous !== current) {
    const [info, desktop] = await Promise.all([
      c.call('SYNO.API.Info', 'query', { query: 'all' }),
      c.call('SYNO.Core.Desktop.Initdata', 'get'),
    ])
    const apps = applicationRegistry(c.base, desktop)
    c.info = info
    c.apps = apps
  }
  inventories.set(c, current)
}

export async function installedPackages(c: DSM): Promise<Installed[]> {
  const [packages, portal] = await Promise.all([
    c.call(...reads.packages).catch((err) => {
      // Some DSM releases don't implement the optional application metadata fields.
      if (!/code 120\b/.test(err.message)) throw err
      return c.call(
        'SYNO.Core.Package',
        'list',
        { additional: ['status', 'startable'], ignore_hidden: false },
        2,
      )
    }),
    c.call('SYNO.Core.AppPortal', 'list').catch(() => null),
  ])
  const entries = normalize('packages', packages) as Installed[]
  await refreshApplications(c, entries)
  for (const p of entries) {
    const app = c.apps?.find((a) => a.id === p.id || a.launch === p.launch)
    if (app) p.launch = app.launch
    const route =
      Array.isArray(portal?.portal) && portal.portal.find((r: any) => p.launch && r.id === p.launch)
    // Only allow DSM's own HTTPS Login Portal aliases. No arbitrary embed destinations.
    if (
      route?.enable_alias === true &&
      /^\/?[\w-]{1,100}$/.test(route.alias) &&
      (dsmBrowserOrigin || c.base).startsWith('https:')
    )
      p.portal = '/' + route.alias.replace(/^\//, '') + '/'
  }
  return entries
}

const installer = 'SYNO.Core.Package.Installation'
async function offers(c: DSM) {
  const [market, installed] = await Promise.all([
    c.call('SYNO.Core.Package.Server', 'list', { blforcereload: false, blloadothers: false }, 2),
    installedPackages(c),
  ])
  if (!Array.isArray(market?.packages)) throw new HttpError(502, 'Package Center returned no catalog.')
  const local = new Map(installed.map((p) => [p.id, p]))
  const rows: { offer: Offer; raw: any }[] = []
  for (const raw of market.packages) {
    const prev = local.get(raw.id)
    if (
      !/^[\w.-]+$/.test(raw.id) ||
      raw.source !== 'syno' ||
      raw.beta ||
      !raw.version ||
      (prev && (!prev.update || prev.version === raw.version))
    )
      continue
    const dependencies = Object.keys(raw.deppkgs || {})
    const quick =
      !!(prev ? raw.qupgrade : raw.qinst) &&
      !raw.price &&
      ![raw.conflictpkgs, raw.replacepkgs, raw.replaceforcepkgs, raw.breakpkgs].some((set) =>
        Object.keys(set || {}).some((id) => local.has(id)),
      ) &&
      dependencies.every((id) => local.has(id))
    rows.push({
      raw,
      offer: {
        id: raw.id,
        name: raw.dname || raw.id,
        version: raw.version,
        previous: prev?.version || '',
        size: Number(raw.size),
        description: String(raw.desc || '')
          .replace(/<[^>]+>/g, ' ')
          .slice(0, 500),
        dependencies,
        quick,
      },
    })
  }
  return rows
}
export async function catalog(c: DSM) {
  return (await offers(c)).map(({ offer }) => offer)
}

function checkTask(task: any) {
  if (task?.progress < 0 || task?.error || task?.code)
    throw new HttpError(409, 'DSM declined the installation. See Package Center for details.')
}

async function confirmInstallation(c: DSM, offer: Offer) {
  const task_id = '@SYNOPKG_DOWNLOAD_' + offer.id
  // Poll the read-only task, never the install/upgrade request. A successful
  // submission can have an empty body even when DSM never starts the download.
  for (const wait of [0, 500, 1000]) {
    if (wait) await delay(wait)
    const task = await c.call(installer, 'status', { task_id }, 1).catch((error) => {
      if (error instanceof HttpError && error.status === 401) throw error
      return null
    })
    checkTask(task)
    if (!task || task.finished) break
    if (task.finished === false && Number.isFinite(task.progress) && task.progress > 0)
      return { accepted: true, status: 'started', progress: task.progress }
  }
  // A download task can finish without installing anything. Only the exact
  // requested version in DSM's inventory confirms a completed install/update.
  const packages = await installedPackages(c)
  if (packages.some((p) => p.id === offer.id && p.version === offer.version))
    return { accepted: true, status: 'installed' }
  throw new HttpError(
    409,
    'DSM did not confirm the ' +
      (offer.previous ? 'update' : 'installation') +
      '. Check progress in Package Center before trying again.',
  )
}

export async function installPackage(c: DSM, b: any) {
  // Refresh availability, dependencies and the target version after the confirmation dialog.
  const choice = (await offers(c)).find(
    ({ offer }) => offer.id === b.id && offer.version === b.version && offer.previous === b.previous,
  )
  if (!choice || !choice.offer.quick)
    throw new HttpError(
      409,
      'Package eligibility changed or a guided installation is required. Review in Package Center.',
    )
  const { raw, offer } = choice
  const upgrading = !!offer.previous
  const params = Object.fromEntries(
    [
      'id',
      'size',
      'depsers',
      'deppkgs',
      'conflictpkgs',
      'breakpkgs',
      'replacepkgs',
      'install_type',
      'install_on_cold_storage',
    ]
      .filter((k) => raw[k] != null)
      .map((k) => [k, raw[k]]),
  )
  const check = await c.call(
    installer,
    'check',
    { ...params, ver: offer.version, blupgrade: upgrading, blCheckDep: true },
    2,
  )
  const volumes = check.volume_list || []
  const volume = check.volume_path || (volumes.length === 1 ? volumes[0].mount_point : '')
  if (
    check.is_occupied ||
    check.codesign_error ||
    (!volume && raw.install_type !== 'system') ||
    check.code ||
    check.reboot ||
    check.need_reboot
  )
    throw new HttpError(409, 'Review prerequisites, volume or warnings in Package Center.')
  const result = await c.call(
    installer,
    upgrading ? 'upgrade' : 'install',
    {
      name: offer.id,
      blqinst: true,
      volume_path: volume,
      is_syno: true,
      beta: false,
      ...(!upgrading ? { installrunpackage: false } : {}),
    },
    1,
  )
  checkTask(result)
  return confirmInstallation(c, offer)
}

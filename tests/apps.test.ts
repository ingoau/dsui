import test from 'node:test'
import assert from 'node:assert/strict'
import { DSM, HttpError, launchName } from '../server/dsm.ts'
import { installPackage, installedPackages } from '../server/apps.ts'
import { operation } from '../server/operations.ts'

test('an observed package startup refreshes discovery and launchers without another login', async () => {
  const client = new DSM('https://nas.example')
  client.admin = true
  const api = 'SYNO.DownloadStation.Task'
  const launch = 'SYNO.SDS.DownloadStation.Application'
  const pkg = { id: 'DownloadStation', version: '1', status: 'stopped' }
  const list = [pkg, { id: 'FileStation', version: '1', status: 'running' }]
  const discovery: string[] = []
  client.call = async (name, method) => {
    if (name === 'SYNO.Core.Package') return { packages: list }
    if (name === 'SYNO.Core.AppPortal') return { portal: [] }
    if (name === 'SYNO.API.Info') {
      discovery.push(method)
      return { [api]: { path: 'entry.cgi', minVersion: 1, maxVersion: 1 } }
    }
    if (name === 'SYNO.Core.Desktop.Initdata') {
      discovery.push(method)
      return {
        Session: { is_admin: true },
        JSConfig: {
          'webman/3rdparty/DownloadStation/config': {
            [launch]: { type: 'app', title: 'Download Station' },
          },
        },
      }
    }
    if (name === api && method === 'list') return { tasks: [], total: 0 }
    throw Error('Unexpected DSM call ' + name)
  }
  await installedPackages(client)
  list.reverse()
  await installedPackages(client)
  assert.deepEqual(discovery, [])
  await assert.rejects(operation(client, 'extraApps', { action: 'downloads' }), /unavailable/)
  pkg.status = 'running'
  const started = await installedPackages(client)
  assert.equal(started.find((p) => p.id === pkg.id)?.launch, launch)
  assert.equal(client.apps[0].launch, launch)
  assert.deepEqual(await operation(client, 'extraApps', { action: 'downloads' }), {
    tasks: [],
    total: 0,
    next: false,
  })
  await installedPackages(client)
  assert.deepEqual(discovery, ['query', 'get'])
})

test('resolve launch classes without trusting widgets or script URLs', () => {
  assert.equal(
    launchName('SYNO.Demo.Controller.View SYNO.Demo.Application SYNO.Demo.Help.Instance'),
    'SYNO.Demo.Application',
  )
  assert.equal(
    launchName('SYNO.Demo.TrayApp SYNO.Demo.Dialog.Instance javascript:evil.Application'),
    undefined,
  )
})
test('role gates management requests before any NAS call', async () => {
  const client = new DSM('https://nas.example')
  for (const op of [
    'users',
    'save',
    'monitor/taskAction',
    'admin',
    'package',
    'installPackage',
    'protection',
  ])
    await assert.rejects(operation(client, op, {}), /Administrator/)
})
test('catalog guards against stale versions, missing dependencies and caller-supplied download URLs', async () => {
  const client = new DSM('https://nas.example')
  const offer = {
    id: 'Demo',
    version: '2',
    source: 'syno',
    qinst: true,
    deppkgs: {} as Record<string, string>,
  }
  let installs = 0
  client.call = async (api, method, params, version) => {
    if (api.endsWith('AppPortal'))
      return { portal: [{ id: 'SYNO.Demo.Instance', alias: '//other', enable_alias: true }] }
    if (api.endsWith('Server')) return { packages: [offer] }
    if (method === 'list')
      return { packages: [{ id: 'Tool', additional: { dsm_apps: 'SYNO.Demo.Instance' } }] }
    if (method === 'check') return { volume_path: '/volume1' }
    if (method === 'status') {
      assert.equal(api, 'SYNO.Core.Package.Installation')
      assert.equal(version, 1)
      assert.deepEqual(params, { task_id: '@SYNOPKG_DOWNLOAD_Demo' })
      return { finished: false, progress: 17 }
    }
    assert.equal(method, 'install')
    assert.deepEqual(params, {
      name: 'Demo',
      blqinst: true,
      volume_path: '/volume1',
      is_syno: true,
      beta: false,
      installrunpackage: false,
    })
    installs++
    return { progress: 0 }
  }
  assert.equal((await installedPackages(client))[0].portal, undefined)
  const request = { id: 'Demo', previous: '', version: '2', url: 'https://untrusted.example' }
  await assert.rejects(installPackage(client, { ...request, version: '1' }), /eligibility/)
  offer.deppkgs.Missing = '1'
  await assert.rejects(installPackage(client, request), /eligibility/)
  delete offer.deppkgs.Missing
  assert.deepEqual(await installPackage(client, request), { accepted: true, status: 'started', progress: 17 })
  assert.equal(installs, 1)
})

function installationFixture({
  previous = '',
  quick = true,
  reboot = false,
  task = {},
  installed = previous,
}: {
  previous?: string
  quick?: boolean
  reboot?: boolean
  task?: object
  installed?: string
}) {
  const client = new DSM('https://nas.example')
  const writes: string[] = []
  const request = { id: 'Demo', previous, version: '2' }
  client.call = async (api, method) => {
    if (api === 'SYNO.Core.Package.Server')
      return { packages: [{ id: 'Demo', source: 'syno', version: '2', qinst: quick, qupgrade: quick }] }
    if (api === 'SYNO.Core.Package') {
      const version = writes.length ? installed : previous
      return {
        packages: version
          ? [{ id: 'Demo', version, additional: { available_operation: { upgrade: true } } }]
          : [],
      }
    }
    if (api === 'SYNO.Core.AppPortal' || api === 'SYNO.API.Info' || api === 'SYNO.Core.Desktop.Initdata')
      return {}
    assert.equal(api, 'SYNO.Core.Package.Installation')
    if (method === 'check') return { volume_path: '/volume1', need_reboot: reboot }
    if (method === 'status') {
      if (task instanceof Error) throw task
      return task
    }
    writes.push(method)
    return {}
  }
  return { writes, run: () => installPackage(client, request) }
}

test('zero progress cannot confirm an empty installation response and polling never repeats the write', async () => {
  const { writes, run } = installationFixture({ task: { finished: false, progress: 0 } })
  await assert.rejects(run(), /did not confirm the installation.*Package Center/)
  assert.deepEqual(writes, ['install'])
})

test('a finished download without the requested version is not an installation or update', async () => {
  for (const previous of ['', '1']) {
    const { writes, run } = installationFixture({ previous, task: { finished: true, progress: 100 } })
    await assert.rejects(run(), /did not confirm.*Package Center/)
    assert.deepEqual(writes, [previous ? 'upgrade' : 'install'])
  }
})

test('an exact inventory match confirms a fast update even when the download task is gone', async () => {
  const { writes, run } = installationFixture({
    previous: '1',
    installed: '2',
    task: new HttpError(400, 'Task unavailable'),
  })
  assert.deepEqual(await run(), { accepted: true, status: 'installed' })
  assert.deepEqual(writes, ['upgrade'])
})

test('task errors override positive progress and expired sessions stay expired', async () => {
  const failed = installationFixture({ task: { finished: false, progress: 80, error: { code: 1 } } })
  await assert.rejects(failed.run(), /declined.*Package Center/)
  const expired = installationFixture({ task: new HttpError(401, 'Session ended') })
  await assert.rejects(expired.run(), { status: 401 })
})

test('guided installations and reboot requirements stop before any package write', async () => {
  for (const options of [{ quick: false }, { reboot: true, previous: '1' }]) {
    const { writes, run } = installationFixture(options)
    await assert.rejects(run(), /Package Center/)
    assert.deepEqual(writes, [])
  }
})

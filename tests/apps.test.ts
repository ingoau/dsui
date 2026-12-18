import test from 'node:test'
import assert from 'node:assert/strict'
import { DSM, launchName } from '../server/dsm.ts'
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
  client.call = async (api, method, params) => {
    if (api.endsWith('AppPortal'))
      return { portal: [{ id: 'SYNO.Demo.Instance', alias: '//other', enable_alias: true }] }
    if (api.endsWith('Server')) return { packages: [offer] }
    if (method === 'list')
      return { packages: [{ id: 'Tool', additional: { dsm_apps: 'SYNO.Demo.Instance' } }] }
    if (method === 'check') return { volume_path: '/volume1' }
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
  await installPackage(client, request)
  assert.equal(installs, 1)
})

import { appDestination } from '../src/appRuntime.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applicationRegistry } from '../server/desktop.ts'

test('DSM metadata registers app windows and NAS portals, rejecting non-app classes and remote origins', () => {
  const desktop = {
    Session: { is_admin: false },
    AppPrivilege: { 'SYNO.Restricted.Application': false },
    JSConfig: {
      'webman/3rdparty/CloudSync/script.js': {
        'SYNO.SDS.CloudSync.TrayApp': { type: 'app', title: 'Tray', allUsers: true },
        'SYNO.SDS.DSCloudSync.Instance': {
          type: 'app',
          title: 'Cloud Sync',
          allUsers: true,
          allowStandalone: false,
        },
      },
      'webman/3rdparty/Tools/config': {
        'company.Tool': { type: 'url', title: 'Tool', url: 'index.html', allUsers: true },
      },
      'webman/3rdparty/Restricted/script.js': {
        'SYNO.Restricted.Application': { type: 'app', title: 'Private', allUsers: true },
      },
      'webman/3rdparty/Admin/script.js': {
        'SYNO.Admin.Application': { type: 'app', title: 'Admin', allUsers: false },
      },
      'webman/3rdparty/External/config': {
        'company.Other': { type: 'url', title: 'Other', allUsers: true, url: 'https://other.test/' },
      },
    },
  }
  const registry = applicationRegistry('https://nas.test', desktop)
  assert.deepEqual(
    registry.map((p) => p.id),
    ['CloudSync', 'Tools'],
  )
  assert.equal(registry[1].url, 'https://nas.test/webman/3rdparty/Tools/index.html')
  assert.equal(applicationRegistry('https://nas.test', { ...desktop, Session: { is_admin: true } }).length, 3)
})

test('URL bundles preserve every visible launcher and resolve DSM webman and package relative paths', () => {
  const apps = applicationRegistry('https://nas.test', {
    Session: { is_admin: true },
    JSConfig: {
      'webman/3rdparty/Tools/config': {
        '.url': {
          'tool.Report': { type: 'url', title: 'Report', url: '3rdparty/Tools/report.html' },
          'tool.Editor': { type: 'url', title: 'Edit', url: 'edit.html' },
          'tool.Api': { type: 'url', title: 'Not a portal', url: '/webapi/entry.cgi' },
          'tool.Unsafe': { type: 'url', title: 'Token', url: '?SynoToken=bad' },
        },
      },
      '.url': {
        'tool.Report': { type: 'url', title: 'Report', url: '3rdparty/Tools/report.html' },
        'tool.Standalone': { type: 'url', title: 'Web app', url: 'https://nas.test:8443/' },
      },
    },
  })
  assert.equal(new Set(apps.map((a) => a.id)).size, 3)
  assert.deepEqual(
    apps.map((a) => a.url),
    [
      'https://nas.test/webman/3rdparty/Tools/report.html',
      'https://nas.test/webman/3rdparty/Tools/edit.html',
      'https://nas.test:8443/',
    ],
  )
})
test('direct launches respect DSM privileges, stopped packages and missing apps', () => {
  const session = {
    mode: 'live' as const,
    user: 'test',
    url: 'https://nas.test',
    admin: false,
    apps: [
      {
        id: 'FileBrowser',
        launch: 'SYNO.SDS.App.FileStation3.Instance',
        title: 'File Station',
        standalone: false,
      },
      { id: 'Docker', launch: 'SYNO.SDS.Docker.Application', title: 'Docker', standalone: false },
    ],
  }
  assert.equal(appDestination('apps/FileBrowser', session, {}), 'files')
  assert.equal(appDestination('apps/Docker', session, {}), 'apps/Docker')
  session.admin = true
  assert.equal(appDestination('apps/Docker', session, {}), 'monitor/docker')
  assert.equal(
    appDestination('apps/Docker', session, {
      packages: [{ id: 'Docker', name: 'Docker', status: 'stopped', version: '1' }],
    }),
    'packages/Docker',
  )
  assert.equal(appDestination('apps/SynologyPhotos', session, {}), 'apps/SynologyPhotos')
})

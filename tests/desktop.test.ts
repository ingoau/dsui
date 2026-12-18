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

import test from 'node:test'
import assert from 'node:assert/strict'
import { historySeries } from '../server/history.ts'
import { launchTargets } from '../src/appRuntime.ts'
test('history uses the sample interval and accumulates CPU counters', () => {
  assert.deepEqual(
    historySeries(
      { data_size: 2, time: 300, interval: 60, cpu: { system_load: [7, 9], user_load: [11, 3] } },
      'cpu',
      ['system_load', 'user_load'],
    ),
    [
      { time: 240000, value: 18 },
      { time: 300000, value: 12 },
    ],
  )
})
test('runtime accepts local aliases and launch names, with no portal for a stopped package', () => {
  const p = {
    name: 'Backup',
    version: '1',
    status: 'running',
    id: 'HyperBackup',
    portal: '/backup/',
    launch: 'SYNO.SDS.Backup.Application',
  }
  assert.deepEqual(launchTargets(p, 'https://nas.test'), {
    native: 'protection',
    launch: 'https://nas.test/index.cgi?launchApp=SYNO.SDS.Backup.Application',
    portal: 'https://nas.test/backup/',
  })
  assert.equal(launchTargets({ ...p, portal: '//other.host/' }, 'https://nas.test').portal, undefined)
  assert.equal(launchTargets({ ...p, status: 'stopped' }, 'https://nas.test').portal, undefined)
})

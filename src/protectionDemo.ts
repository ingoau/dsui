import type { Data } from '../server/model.ts'
import type { ProtectionStorage, SharePlan, SnapshotInfo } from '../server/protection.ts'

// Each instance lives for one demo login. No requests or NAS state are shared.
export function createProtectionDemo(data: Data) {
  const now = Date.now()
  const past = (hours: number) => new Date(now - hours * 3600000).toISOString()
  const drives = data.storage.drives.map((drive, i) => ({
    ...drive,
    id: 'slot' + (i + 1),
    bad: 0,
    pool: 'pool_1',
    testable: true,
    testing: false,
    revision: 'demo' + i,
    eligible: false,
  }))
  const overview: ProtectionStorage = {
    drives,
    pools: data.storage.pools.map((p) => ({
      ...p,
      id: 'pool_1',
      size: data.storage.volumes[0].total,
      used: data.storage.volumes[0].used,
      busy: false,
      last: Math.floor(now / 1000) - 15 * 86400,
      next: Math.floor(now / 1000) + 15 * 86400,
      scheduled: true,
      scrubbing: 'idle',
      progress: null,
      members: drives.map((d) => d.id),
      minimum: drives[0]?.size ?? null,
      repairAction: '',
      volumes: data.storage.volumes,
      canScrub: true,
      canRepair: false,
      canReplace: true,
      candidates: [],
      revision: 'demo',
    })),
  }
  const tasks = [
    {
      id: 1,
      name: 'Offsite archive',
      type: 'Folders and packages',
      last: past(6),
      result: 'Success',
      encrypted: true,
    },
  ]
  const versions = [6, 30, 54].map((hours, i) => ({ id: String(3 - i), name: past(hours), locked: i === 2 }))
  const plan = (): SharePlan => ({
    id: 1,
    enabled: true,
    schedule: { date: '', type: 0, hour: 1, minute: 30, days: '0,1,2,3,4,5,6', repeat: 0 },
  })
  const schedules = new Map(data.shares.map((s) => [s.name, plan()]))
  let testEnabled = true
  const copies = new Map<string, SnapshotInfo[]>(
    data.shares.map((s) => [
      s.name,
      [7, 31, 55].map((h) => ({
        time: past(h),
        description: 'Daily snapshot',
        scheduled: true,
        locked: false,
        immutable: false,
      })),
    ]),
  )
  const cloud = [
    { id: 1, name: 'Team drive', status: 'uptodate', pending: 0 },
    { id: 2, name: 'Project archive', status: 'paused', pending: 3 },
  ]
  let checked = past(75)
  return (b: Record<string, any>) => {
    const drive = drives.find((d) => d.id === b.id)
    const connection = cloud.find((c) => c.id === b.id)
    switch (b.action) {
      case 'storage':
        return structuredClone(overview)
      case 'tests':
        return [
          {
            id: '1',
            name: 'Weekly quick test',
            enabled: testEnabled,
            runnable: true,
            next: past(-29),
            type: 'Quick',
            schedule: null,
          },
        ]
      case 'toggleTest':
        testEnabled = b.enabled
        return { submitted: true }
      case 'runTest':
        for (const d of drives) d.testing = true
        return { submitted: true }
      case 'testLog':
        return {
          testing: !!drive?.testing,
          remaining: drive?.testing ? 80 : null,
          quick: 2,
          extended: 316,
          result: 'completed',
        }
      case 'test':
        if (!drive) throw Error('Unknown drive.')
        drive.testing = b.kind !== 'stop'
        return { submitted: true }
      case 'scrub':
        overview.pools[0].scrubbing =
          b.kind === 'pause' ? 'paused' : b.kind === 'cancel' ? 'idle' : 'manual_running'
        overview.pools[0].progress = b.kind === 'cancel' ? null : 12
        return { submitted: true }
      case 'tasks':
        return { restoring: false, tasks: structuredClone(tasks) }
      case 'status':
        return {
          last: tasks[0].last,
          success: tasks[0].last,
          next: past(-18),
          result: tasks[0].result,
          check: checked,
          error: '',
        }
      case 'run':
        tasks[0].last = new Date().toISOString()
        versions.unshift({ id: String(versions.length + 1), name: tasks[0].last, locked: false })
        return { submitted: true }
      case 'verify':
        checked = new Date().toISOString()
        return { submitted: true }
      case 'versions':
        return structuredClone(versions)
      case 'explore':
        return b.folder
          ? [{ name: 'Readme.txt', path: b.folder + '/Readme.txt', folder: false, size: 42 }]
          : data.shares.map((s) => ({ name: s.name, path: s.name, folder: true, size: null }))
      case 'destinations':
        return data.shares.map((s) => s.name)
      case 'restore':
        return { submitted: true, id: 'demo' }
      case 'snapshots':
        return structuredClone(copies.get(b.share) ?? [])
      case 'editSnapshot':
      case 'deleteSnapshot': {
        const list = copies.get(b.share) ?? []
        const index = list.findIndex((s) => s.time === b.time)
        if (index < 0) throw Error('Unknown snapshot.')
        if (b.action === 'deleteSnapshot') list.splice(index, 1)
        else list[index] = { ...list[index], description: b.note, locked: b.locked }
        return { submitted: true }
      }
      case 'rollback':
      case 'capture': {
        const history = copies.get(b.share) ?? []
        history.unshift({
          time: new Date().toISOString(),
          description: b.action === 'rollback' ? 'Safety copy before restore' : b.note,
          scheduled: false,
          locked: b.action === 'rollback',
          immutable: false,
        })
        copies.set(b.share, history)
        return { submitted: true }
      }
      case 'schedule':
        return schedules.get(b.share) ?? plan()
      case 'saveSchedule': {
        const [hour, minute] = b.time.split(':').map(Number)
        const next = {
          id: 1,
          enabled: b.enabled,
          schedule: { ...plan().schedule!, hour, minute, days: b.days },
        }
        schedules.set(b.share, next)
        return next
      }
      case 'connections':
        return structuredClone(cloud)
      case 'syncTasks':
        return [
          {
            id: '1',
            local: b.id === 1 ? '/Documents' : '/Projects',
            remote: '/Archive',
            direction: 'ONLY_UPLOAD',
            status: connection?.status,
            error: 0,
          },
        ]
      case 'resume':
      case 'pause':
        if (!connection) throw Error('Unknown connection.')
        connection.status = b.action === 'pause' ? 'paused' : 'uptodate'
        if (b.action === 'resume') connection.pending = 0
        return { submitted: true }
      default:
        throw Error('This operation is unavailable in the demo.')
    }
  }
}

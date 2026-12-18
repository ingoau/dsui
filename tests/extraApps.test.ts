import assert from 'node:assert/strict'
import test from 'node:test'
import type { DSM } from '../server/dsm.ts'
import { extraApps, type Queue } from '../server/extraApps.ts'

const task = 'SYNO.DownloadStation.Task'
const tasks2 = 'SYNO.DownloadStation2.Task'
const album = 'SYNO.Foto.Browse.Album'
const item = 'SYNO.Foto.Browse.Item'
const thumbnail = 'SYNO.Foto.Thumbnail'
function setup(apis: string[], resolve: (api: string, method: string, params: any) => unknown) {
  const calls: { api: string; method: string; params: any; binary: boolean }[] = []
  const client = {
    info: Object.fromEntries(apis.map((api) => [api, {}])),
    admin: true,
    call: async (api: string, method: string, params: any, _version: number, _file: File, binary = false) => {
      calls.push({ api, method, params, binary })
      return resolve(api, method, params)
    },
  } as unknown as DSM
  return {
    calls,
    client,
    request: async (action: string, b: Record<string, unknown> = {}) => extraApps(client, { ...b, action }),
  }
}

test('Extra apps reject unknown actions, unadvertised services and non-admin sessions', async () => {
  const { client, request, calls } = setup([], () => ({}))
  await assert.rejects(request('invoke'), /Unknown/)
  await assert.rejects(request('downloads'), /unavailable/)
  await assert.rejects(request('photos', { album: 1 }), /unavailable/)
  client.admin = false
  await assert.rejects(request('albums'), /Administrator/)
  assert.equal(calls.length, 0)
})

test('Download Station projects transfer data and validates per-task responses and identities', async () => {
  const row = {
    id: 'dbid_001',
    title: 'https://files.test/movie.mp4?auth=private',
    username: 'private',
    size: 300,
    status: 'downloading',
    additional: { detail: { uri: 'private' }, transfer: { size_downloaded: 80, speed_download: 4 } },
  }
  let failure = true
  const { request, calls } = setup([task], (_api, method) =>
    method === 'list' || method === 'getinfo'
      ? { tasks: [row], total: 1 }
      : [{ id: row.id, error: failure ? 403 : 0 }],
  )
  const data = (await request('downloads')) as Queue
  assert.equal(data.tasks[0].title, 'movie.mp4')
  assert.equal(data.tasks[0].done, 80)
  assert.equal(data.tasks[0].down, 4)
  assert.equal(JSON.stringify(data).includes('private'), false)
  const params = { id: row.id, revision: data.tasks[0].revision, command: 'pause' }
  await assert.rejects(request('changeDownload', { ...params, id: row.id + ',other' }))
  await assert.rejects(request('changeDownload', { ...params, command: 'delete' }))
  await assert.rejects(request('changeDownload', { ...params, command: 'resume' }))
  row.status = 'paused'
  await assert.rejects(request('changeDownload', params), /changed/)
  assert.deepEqual(
    calls.map((c) => c.method),
    ['list', 'getinfo', 'getinfo'],
  )
  row.status = 'downloading'
  await assert.rejects(request('changeDownload', params), /did not confirm/)
  failure = false
  await request('changeDownload', params)
  assert.deepEqual(calls.at(-1), { api: task, method: 'pause', params: { id: row.id }, binary: false })
  await request('changeDownload', { ...params, command: 'delete', confirm: row.id, force_complete: true })
  assert.deepEqual(calls.at(-1)?.params, { id: row.id, force_complete: false })
})

test('Only one web URL and a verified share can be queued using either API generation', async () => {
  const url = 'https://downloads.test/notes.pdf'
  for (const api of [task, tasks2]) {
    const { request, calls } = setup([api], (name) =>
      name === 'SYNO.FileStation.List' ? { shares: [{ path: '/Work' }] } : {},
    )
    for (const invalid of [
      'file:///foo',
      'https://u:p@foo.test/',
      'https://a.test,https://b.test',
      'x',
      '  ' + url,
    ])
      await assert.rejects(request('addDownload', { url: invalid, target: 'Work' }))
    await assert.rejects(request('addDownload', { url, target: 'Work/../Secret' }))
    await assert.rejects(request('addDownload', { url, target: 'NoAccess' }))
    await request('addDownload', { url, target: 'Work', destination: 'Other' })
    assert.deepEqual(
      calls.filter((c) => c.method === 'create').map((c) => c.params),
      [
        api === task
          ? { uri: url, destination: 'Work' }
          : { url: [url], create_list: true, type: 'url', destination: 'Work' },
      ],
    )
  }
})

test('Album browsing uses explicit item IDs, bounded pages and a metadata allowlist', async () => {
  const { request, calls } = setup([album, item], (api) =>
    api === album
      ? { list: Array.from({ length: 25 }, (_, i) => ({ id: i + 1, name: 'Books', passphrase: 'private' })) }
      : {
          list: [
            {
              id: 4,
              filename: 'Cover.jpg',
              filesize: 456,
              time: 777,
              additional: { resolution: { width: 25, height: 54 }, address: 'private' },
            },
          ],
        },
  )
  const collection = (await request('albums')) as { next: boolean; items: unknown[] }
  assert.equal(collection.items.length, 24)
  assert.equal(collection.next, true)
  assert.equal(JSON.stringify(collection).includes('private'), false)
  await assert.rejects(request('photos', { album: -5 }))
  await assert.rejects(request('photos', { album: 1, offset: -2 }))
  const page = await request('photos', { album: 2, limit: 9000, offset: 24 })
  assert.equal(JSON.stringify(page).includes('private'), false)
  assert.deepEqual(calls.at(-1)?.params, {
    id: 2,
    offset: 24,
    limit: 25,
    sort_by: 'takentime',
    sort_direction: 'desc',
    additional: ['resolution'],
  })
})

test('Photos proxy refuses unsupported content, invalid IDs and oversized previews', async () => {
  let type = 'image/png'
  let content = new Uint8Array([137, 80, 78, 71])
  const { request, calls } = setup(
    [thumbnail],
    () => new Response(content, { headers: { 'Content-Type': type } }),
  )
  const input = { id: 23, size: 'sm' }
  await assert.rejects(request('thumbnail', { ...input, id: '23' }))
  await assert.rejects(request('thumbnail', { ...input, size: 'original' }))
  assert.equal(calls.length, 0)
  assert.deepEqual(await request('thumbnail', input), { src: 'data:image/png;base64,iVBORw==' })
  assert.deepEqual(calls[0], {
    api: thumbnail,
    method: 'get',
    params: { ...input, type: 'unit' },
    binary: true,
  })
  type = 'image/svg+xml'
  await assert.rejects(request('thumbnail', input), /Unsupported/)
  type = 'image/jpeg'
  content = new Uint8Array(2 * 1024 * 1024 + 1)
  await assert.rejects(request('thumbnail', input), /too large/)
})

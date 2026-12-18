import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer, type IncomingMessage } from 'node:http'
import { once } from 'node:events'
import { Readable } from 'node:stream'
import { DSM } from '../server/dsm.ts'
import { fileOperation, streamUpload, takeDownloadTicket } from '../server/files.ts'
import { createDemo } from '../src/demo.ts'
import { plan, chooseRange, type Source } from '../src/filePlan.ts'
import { transferBatch, clearTransfers } from '../src/fileTransfers.ts'

const file: Source = { name: 'log.txt', path: '/A/log.txt', modified: 1, size: 1, folder: false }
test('native file downloads require the issuing session, same site and an unused ticket', async (t) => {
  const client = new DSM('https://nas.test')
  const origin = 'https://dsui.test'
  const req = {
    method: 'GET',
    headers: { host: 'dsui.test', 'sec-fetch-site': 'same-origin' },
  } as IncomingMessage
  const result = await fileOperation(client, 'fileDownloadTicket', { path: file.path })
  assert.ok('ticket' in result)
  const ticket = result.ticket
  assert.equal(typeof ticket, 'string')
  assert.ok(!JSON.stringify(result).includes(file.path))
  assert.throws(() => takeDownloadTicket(new DSM(client.base), ticket, req, origin), /expired/)
  assert.throws(() => takeDownloadTicket(client, ticket, req, 'https://other.test'), /origin/)
  req.headers['sec-fetch-site'] = 'cross-site'
  assert.throws(() => takeDownloadTicket(client, ticket, req, origin), /origin/)
  req.headers['sec-fetch-site'] = 'same-origin'
  assert.equal(takeDownloadTicket(client, ticket, req, origin), file.path)
  assert.throws(() => takeDownloadTicket(client, ticket, req, origin), /expired/)
  await assert.rejects(fileOperation(client, 'fileDownloadTicket', { path: '/A/../B' }), /file name/)
  const later = await fileOperation(client, 'fileDownloadTicket', { path: file.path })
  const now = Date.now()
  t.mock.method(Date, 'now', () => now + 60_000)
  assert.throws(() => takeDownloadTicket(client, later.ticket, req, origin), /expired/)
})
test('sharing list identifies upload requests even when only a DSM link is available', async () => {
  const client = new DSM('https://nas.test')
  client.call = async () => ({
    links: [{ id: 'drop', url: 'https://nas.test/file-request/drop', path: '/A/drop', file_request: true }],
  })
  const [link] = await fileOperation(client, 'fileLinks', {})
  assert.equal(link.request, true)
  assert.equal(link.publicURL, undefined)
})
test('range selections follow the view order and allow toggling a single entry', () => {
  const rows = ['a', 'b', 'c', 'd'].map((path) => ({ path }))
  const one = chooseRange(rows, new Set(), 0, 2, false, false)
  const range = chooseRange(rows, one, 2, 0, true, false)
  assert.deepEqual([...range], ['a', 'b', 'c'])
  assert.deepEqual([...chooseRange(rows, range, 0, 1, false, true)], ['a', 'c'])
})
test('conflicts need a decision, duplicate names are disambiguated and sources cannot overwrite themselves', () => {
  const current = [file, { ...file, name: 'log (2).txt' }]
  const decide = (choice: 'overwrite' | 'skip' | 'both') => new Map([[file.path, choice]])
  assert.equal(plan('copy', [file], '/B', current, new Map()).conflicts.length, 1)
  assert.equal(plan('copy', [file], '/B', current, decide('skip')).queue.length, 0)
  assert.equal(plan('copy', [file], '/B', current, decide('overwrite')).queue[0].overwrite, true)
  assert.equal(plan('copy', [file], '/B', current, decide('both')).queue[0].name, 'log (3).txt')
  assert.equal(plan('copy', [file], '/A', current, decide('overwrite')).conflicts[0].allowOverwrite, false)
  assert.throws(() => plan('move', [file], '/A', current, decide('both')))
})
test('File Station v3 only receives overwrite when explicitly selected, and rejects paths outside a share', async () => {
  const client = new DSM('https://nas.invalid')
  const calls: any[] = []
  client.call = async (...args: any[]) => {
    calls.push(args)
    return { taskid: 'abcd' }
  }
  const request = { action: 'copy', target: '/B', path: '/A/log.txt' }
  await fileOperation(client, 'fileTransfer', request)
  assert.deepEqual(calls[0], [
    'SYNO.FileStation.CopyMove',
    'start',
    { path: [request.path], dest_folder_path: '/B', remove_src: false, accurate_progress: true },
    3,
  ])
  await fileOperation(client, 'fileTransfer', { ...request, overwrite: true })
  assert.equal(calls[1][2].overwrite, true)
  for (const path of ['/Media', '/A/#recycle', '/A/../b', '/A/./b', '/A//b', '/A/file\n']) {
    await assert.rejects(fileOperation(client, 'fileTransfer', { ...request, path }))
  }
  await assert.rejects(fileOperation(client, 'fileTransfer', { ...request, target: '/A/log.txt/sub' }))
  await assert.rejects(fileOperation(client, 'fileTransfer', { ...request, overwrite: 'yes' }))
  assert.equal(calls.length, 2)
})
test('demo share links, search, recycle and restore remain local', async () => {
  const { request } = createDemo()
  const { taskid } = await request('fileSearch', { query: 'Notes', path: '' })
  const { files } = await request('fileSearchPage', { taskid, offset: 0 })
  assert.ok(files.length > 2)
  await request('fileSearchEnd', { taskid })
  const path = '/Media/Movies/Notes.txt'
  const link = await request('fileShare', { path, expires: '2030-01-01' })
  assert.equal((await request('fileLinks'))[0].id, link.id)
  await request('fileUnshare', link)
  assert.equal((await request('fileLinks')).length, 0)
  await request('fileTransfer', { path, action: 'delete' })
  const bin = await request('files', { path: '/Media/#recycle/Movies' })
  assert.equal(bin[0].name, 'Notes.txt')
  await request('fileTransfer', { path: bin[0].path, target: '/Media/Movies', action: 'move' })
  assert.equal((await request('files', { path: '/Media/Movies' }))[0].path, path)
})
test('keep both stages without renaming either original and cleans up the staging folder', async () => {
  const { request } = createDemo()
  const src = '/Media',
    dst = '/Projects'
  const job = plan(
    'copy',
    (await request('files', { path: src })).filter((f: Source) => f.name === 'Readme.txt'),
    dst,
    await request('files', { path: dst }),
    new Map([['/Media/Readme.txt', 'both']]),
  )
  const messages: string[] = []
  await transferBatch(
    'copy',
    job.queue,
    dst,
    true,
    request,
    (v) => messages.push(v),
    () => {},
  )
  assert.match(messages[0], /completed/)
  const entries = await request('files', { path: dst })
  assert.equal(entries.filter((f: Source) => f.name.startsWith('Readme')).length, 2)
  assert.ok(!entries.some((f: Source) => f.name.startsWith('DSUI-transfer-')))
  clearTransfers()
})
test('a move conflict resolved by copying keeps its source even when final placement fails', async () => {
  for (const fail of [true, false]) {
    const { request } = createDemo()
    const source = '/Media/Readme.txt'
    const target = '/Projects'
    const entries = (await request('files', { path: '/Media' })).filter(
      (entry: Source) => entry.path === source,
    )
    const { queue } = plan(
      'move',
      entries,
      target,
      await request('files', { path: target }),
      new Map([[source, 'both']]),
    )
    const notices: string[] = []
    await transferBatch(
      'move',
      queue,
      target,
      true,
      async (op, body: any) => {
        if (fail && op === 'fileTransfer' && body.target === target) throw Error('Destination changed.')
        return request(op, body)
      },
      (notice) => notices.push(notice),
      () => {},
    )
    assert.ok((await request('files', { path: '/Media' })).some((entry: Source) => entry.path === source))
    assert.match(notices[0], fail ? /source was kept/ : /^Copy .* completed$/)
    const after = await request('files', { path: target })
    assert.ok(after.some((entry: Source) => entry.name === 'Readme.txt'))
    assert.equal(
      after.some((entry: Source) => entry.name === 'Readme (2).txt'),
      !fail,
    )
    clearTransfers()
  }
})
test('upload forwards binary bytes and encoded metadata as the final multipart field', async () => {
  const buf = Buffer.from([0, 1, 255, 10, 13])
  let raw = Buffer.alloc(0)
  const server = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    raw = Buffer.concat(chunks)
    res.end('{"success":true}')
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const address = server.address()
    assert.ok(address && typeof address !== 'string')
    const client = new DSM('http://127.0.0.1:' + address.port)
    client.info = {
      'SYNO.FileStation.Upload': { path: 'entry.cgi', minVersion: 2, maxVersion: 3, requestFormat: 'JSON' },
    }
    const req = Readable.from([buf]) as IncomingMessage
    req.headers = {
      'content-length': String(buf.length),
      'x-file-name': encodeURIComponent('one résumé.txt'),
      'x-file-path': encodeURIComponent('/Media/My folder'),
    }
    await streamUpload(client, req)
    assert.match(raw.toString(), /name="path"\r\n\r\n"\/Media\/My folder"/)
    assert.match(raw.toString(), /filename="one résumé.txt"/)
    assert.ok(!raw.includes('overwrite'))
    assert.ok(raw.includes(buf))
  } finally {
    server.close()
  }
})

test('streaming forwards files above the old 64 MiB cap with bounded chunks', async () => {
  const size = 65 * 1024 * 1024
  const block = Buffer.alloc(256 * 1024, 0xab)
  let received = 0
  const server = createServer(async (req, res) => {
    for await (const chunk of req) received += chunk.length
    res.end('{"success":true}')
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const address = server.address()
    assert.ok(address && typeof address !== 'string')
    const client = new DSM('http://127.0.0.1:' + address.port)
    client.info = { 'SYNO.FileStation.Upload': { path: 'entry.cgi', minVersion: 2, maxVersion: 2 } }
    async function* chunks() {
      for (let pos = 0; pos < size; pos += block.length) yield block
    }
    const req = Readable.from(chunks()) as IncomingMessage
    req.headers = { 'content-length': String(size), 'x-file-name': 'movie.mkv', 'x-file-path': '%2FMedia' }
    await streamUpload(client, req)
    assert.ok(received > size && received < size + 2048)
  } finally {
    server.close()
  }
})

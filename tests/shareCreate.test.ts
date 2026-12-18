import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DSM, HttpError } from '../server/dsm.ts'
import { operation } from '../server/operations.ts'

const api = 'SYNO.Core.Share'
const folder = { name: 'Homelab', description: '', volume: '/volume1', bin: true }

function client() {
  const c = new DSM('https://nas.example:5001')
  c.admin = true
  c.info[api] = { path: 'entry.cgi', minVersion: 1, maxVersion: 2, requestFormat: 'JSON' }
  return c
}

test('shared folder creation sends a quoted name, nested settings and verifies the saved folder', async (t) => {
  const c = client()
  const calls: Record<string, unknown>[] = []
  const saved = {
    name: 'Homelab',
    vol_path: '/volume1',
    desc: '',
    hidden: false,
    hide_unreadable: false,
    enable_recycle_bin: true,
    recycle_bin_admin_only: true,
  }
  t.mock.method(globalThis, 'fetch', async (_url: URL, init: RequestInit) => {
    const params: Record<string, unknown> = Object.fromEntries(init.body as URLSearchParams)
    if (typeof params.shareinfo === 'string') params.shareinfo = JSON.parse(params.shareinfo)
    calls.push(params)
    const data = params.method === 'create' ? { name: saved.name } : { shares: [{ name: 'Other' }, saved] }
    return Response.json({ success: true, data })
  })
  assert.deepEqual(await operation(c, 'createShare', folder), { ok: true })
  assert.deepEqual(calls, [
    {
      api,
      method: 'create',
      version: '1',
      name: '"Homelab"',
      shareinfo: { ...saved, name_org: '' },
    },
    {
      api,
      method: 'list',
      version: '1',
      shareType: '"all"',
      additional: '["hidden","recyclebin","advance_setting"]',
    },
  ])
})

test('turning the recycle bin off also clears the administrator-only flag', async () => {
  const c = client()
  const values = {
    ...folder,
    volume: '/volume3',
    description: 'Shared projects',
    hidden: true,
    bin: false,
    binAdminOnly: true,
  }
  const saved = {
    name: folder.name,
    vol_path: values.volume,
    desc: values.description,
    hidden: true,
    hide_unreadable: false,
    enable_recycle_bin: false,
    recycle_bin_admin_only: false,
  }
  c.call = async (_, method, params) => {
    if (method === 'create') {
      assert.deepEqual(params, { name: folder.name, shareinfo: { ...saved, name_org: '' } })
      return { name: folder.name }
    }
    return { shares: [saved] }
  }
  assert.deepEqual(await operation(c, 'createShare', values), { ok: true })
})

test('unreadable files can be hidden independently and recycle access can include non-admins', async () => {
  const c = client()
  const values = { ...folder, hidden: false, hideUnreadable: true, binAdminOnly: false }
  const saved = {
    name: folder.name,
    vol_path: folder.volume,
    desc: '',
    hidden: false,
    hide_unreadable: true,
    enable_recycle_bin: true,
    recycle_bin_admin_only: false,
  }
  c.call = async (_, method, params) => {
    if (method === 'create') {
      assert.deepEqual(params, { name: folder.name, shareinfo: { ...saved, name_org: '' } })
      return { name: folder.name }
    }
    return { shares: [saved] }
  }
  assert.deepEqual(await operation(c, 'createShare', values), { ok: true })
})

test('only an administrator with a valid folder and volume can submit a create request', async () => {
  const c = client()
  const calls: string[] = []
  c.call = async (_, method) => calls.push(method)
  c.admin = false
  await assert.rejects(operation(c, 'createShare', folder), /Administrator privileges/)
  c.admin = true
  for (const bad of [
    { volume: '/volume1/other' },
    { volume: ['/volume1'] },
    { name: '../unsafe' },
    { bin: 'true' },
    { binAdminOnly: 'false' },
    { hidden: 1 },
    { hideUnreadable: null },
  ])
    await assert.rejects(operation(c, 'createShare', { ...folder, ...bad }), { status: 400 })
  assert.deepEqual(calls, [])
})

test('a rejected create is not retried or mistaken for a successful write', async () => {
  const c = client()
  const calls: string[] = []
  c.call = async (_, method) => {
    calls.push(method)
    throw new HttpError(400, 'DSM rejected SYNO.Core.Share · create (code 403).')
  }
  await assert.rejects(operation(c, 'createShare', folder), /code 403/)
  assert.deepEqual(calls, ['create'])
})

test('uncertain or inconsistent readback does not trigger another write', async () => {
  const c = client()
  const saved = {
    name: folder.name,
    vol_path: folder.volume,
    enable_recycle_bin: true,
    recycle_bin_admin_only: true,
  }
  for (const response of [
    { ...saved, name: 'Other' },
    { ...saved, vol_path: '/volume2' },
    { ...saved, recycle_bin_admin_only: false },
    { ...saved, hidden: true },
    { ...saved, hide_unreadable: true },
    new HttpError(400, 'DSM could not return the folder.'),
    new HttpError(401, 'Session ended.'),
  ]) {
    const calls: string[] = []
    c.call = async (_, method) => {
      calls.push(method)
      if (method === 'create') return { name: folder.name }
      if (response instanceof HttpError) throw response
      return { shares: [response] }
    }
    const expired = response instanceof HttpError && response.status === 401
    await assert.rejects(
      operation(c, 'createShare', folder),
      expired ? /Session ended/ : /Check Shared folders/,
    )
    assert.deepEqual(calls, ['create', 'list'])
  }
})

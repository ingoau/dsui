import assert from 'node:assert/strict'
import test from 'node:test'
import { createDemo } from '../src/demo.ts'

test('demo sessions isolate settings, accounts and group membership', async () => {
  const first = createDemo()
  const second = createDemo()
  await first.request('save', { id: 'sftp', changes: { enable: true } })
  assert.equal((await first.request('panel', { id: 'sftp' })).enable, true)
  assert.equal((await second.request('panel', { id: 'sftp' })).enable, false)
  await first.request('createUser', { name: 'test-user' })
  await assert.rejects(first.request('createUser', { name: 'test-user' }), /already exists/)
  assert.equal(
    second.data.users.some((user) => user.name === 'test-user'),
    false,
  )
  await first.request('membership', { group: 'staff', user: 'test-user', member: true })
  const members = await first.request('members', { name: 'staff' })
  assert.ok(members.users.some((user: { name: string }) => user.name === 'test-user'))
})

test('demo file tasks preserve uploaded data across directory changes', async () => {
  const { request } = createDemo()
  const form = new FormData()
  form.set('file', new File(['contents'], 'demo.txt'))
  form.set('path', '/Media')
  await request('upload', form)
  await request('fileTask', { action: 'copy', path: '/Media/demo.txt', target: '/Projects' })
  await request('rename', { path: '/Projects/demo.txt', name: 'renamed.txt' })
  await request('fileTask', { action: 'delete', path: '/Media/demo.txt' })
  const copy = await request('download', { path: '/Projects/renamed.txt' })
  assert.equal(await copy.text(), 'contents')
  const entries = await request('files', { path: '/Media' })
  assert.ok(!entries.some((entry: { name: string }) => entry.name === 'demo.txt'))
})

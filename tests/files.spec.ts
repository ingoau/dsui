import { test, expect, type Page } from '@playwright/test'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { demo } from '../src/demo.ts'

test.use({
  launchOptions: { executablePath: process.env.CHROMIUM_PATH, args: ['--disable-gpu'] },
  serviceWorkers: 'block',
})
test.setTimeout(20_000)
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const row = (page: Page, name: string) => page.locator('.fmPanel').getByRole('button', { name, exact: true })

async function open(page: Page) {
  const origin = 'https://dsui.test'
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    expect(url.origin).toBe(origin)
    if (url.pathname === '/api/session')
      return route.fulfill({ json: { mode: 'demo', admin: true, url: '', user: 'Alex', apis: [] } })
    expect(url.pathname).not.toMatch(/^\/api\//)
    return route.fulfill({ path: 'dist' + (url.pathname === '/' ? '/index.html' : url.pathname) })
  })
  await page.goto(origin + '/#files/%2FMedia')
  await expect(row(page, 'Movies')).toBeVisible()
}

test('multi-select, clipboard and conflict decisions keep both or skip as requested', async ({ page }) => {
  await open(page)
  await row(page, 'Movies').click()
  await row(page, 'Photos').click({ modifiers: ['Shift'] })
  await expect(page.locator('.fmSelected')).toHaveCount(3)
  await row(page, 'Music').click({ modifiers: ['Control'] })
  await expect(page.locator('.fmSelected')).toHaveCount(2)
  await page.keyboard.press('Control+c')
  await button(page, 'Paste 2 (copy)').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel(/Apply to all/).uncheck()
  await button(page, 'Keep both').click()
  await button(page, 'Skip').click()
  await dialog.getByRole('button', { name: 'Copy', exact: true }).click()
  await expect(row(page, 'Movies (2)')).toBeVisible()
  await expect(row(page, 'Photos (2)')).toHaveCount(0)
  await row(page, 'Movies (2)').dblclick()
  await expect(row(page, 'Notes.txt')).toBeVisible()
  await row(page, 'Back').click()
  await expect(row(page, 'Photos')).toBeVisible()
  await row(page, 'Forward').click()
  await expect(row(page, 'Notes.txt')).toBeVisible()
})

test('a move conflict offers a renamed copy without moving the source', async ({ page }) => {
  await open(page)
  await row(page, 'More actions for Readme.txt').click()
  await page.locator('.fmMenu').getByRole('button', { name: 'Move to…', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Projects', exact: true }).click()
  await button(page, 'Move here').click()
  await expect(dialog).toContainText('keeps the original')
  await button(page, 'Copy instead').click()
  await expect(dialog).toContainText('Readme (2).txt')
  await dialog.getByRole('button', { name: 'Copy', exact: true }).click()
  await expect(row(page, 'Readme.txt')).toBeVisible()
  await page.goto('https://dsui.test/#files/%2FProjects')
  await expect(row(page, 'Readme (2).txt')).toBeVisible()
})
test('global search, link management, delete and restore in a local demo session', async ({ page }) => {
  await open(page)
  await page.getByLabel('Filter files').fill('Notes')
  await button(page, 'Search all shares').click()
  await expect(page.locator('.fileRow').filter({ hasText: '/Projects/Design' })).toHaveCount(1)
  await button(page, 'Clear search').click()
  await row(page, 'Readme.txt').click({ button: 'right' })
  await button(page, 'Share link…').click()
  await button(page, 'Create link').click()
  await expect(page.getByLabel('Sharing link', { exact: true })).toHaveValue(/^https:\/\/demo\.invalid/)
  await page.getByRole('link', { name: 'Manage links' }).click()
  await expect(page).toHaveURL(/#sharing$/)
  await button(page, 'Revoke link').click()
  await button(page, 'Revoke').click()
  await expect(page.getByText('No sharing links')).toBeVisible()
  await page.goBack()
  await row(page, 'More actions for Readme.txt').click()
  await button(page, 'Delete…').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
  await expect(row(page, 'Readme.txt')).toHaveCount(0)
  await button(page, 'Open recycle bin').click()
  await row(page, 'More actions for Readme.txt').click()
  await button(page, 'Restore…').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Move', exact: true }).click()
  await expect(row(page, 'Readme.txt')).toHaveCount(0)
  await row(page, 'Up one level').click()
  await expect(row(page, 'Readme.txt')).toBeVisible()
})

test('phone uploads, explicit overwrite, drop targets and compact action bar', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page)
  await page.locator('.fmPanel input[type=file]').setInputFiles([
    { name: 'Readme.txt', mimeType: 'text/plain', buffer: Buffer.from('edited') },
    { name: 'Upload.txt', mimeType: 'text/plain', buffer: Buffer.from('new') },
  ])
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Overwrite' }).click()
  await dialog.getByRole('button', { name: 'Upload', exact: true }).click()
  await expect(row(page, 'Upload.txt')).toBeVisible()
  await row(page, 'Upload.txt').dragTo(row(page, 'Movies'))
  await dialog.getByRole('button', { name: 'Move', exact: true }).click()
  await expect(row(page, 'Upload.txt')).toHaveCount(0)
  await page.getByLabel('Select Movies', { exact: true }).check()
  await page.getByLabel('Select Music', { exact: true }).check()
  await expect(page.locator('.fmSelected')).toHaveCount(2)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('search route and transfer to a sidebar share respect file conflicts', async ({ page }) => {
  await open(page)
  await page.goto('https://dsui.test/#files/' + encodeURIComponent('?q=Notes'))
  await expect(page.locator('.fileRow').filter({ hasText: '/Projects/Design' })).toHaveCount(1)
  await page.goBack()
  await row(page, 'Readme.txt').dragTo(page.locator('.fmTree a[title="/Projects"]'))
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('Readme.txt already exists')).toBeVisible()
  await dialog.getByRole('button', { name: 'Overwrite', exact: true }).click()
  await dialog.getByRole('button', { name: 'Move', exact: true }).click()
  await expect(row(page, 'Readme.txt')).toHaveCount(0)
  await page.locator('.fmTree a[title="/Projects"]').click()
  await expect(row(page, 'Readme (2).txt')).toHaveCount(0)
  await expect(row(page, 'Readme.txt')).toBeVisible()
})

test('folder sharing allows upload-only requests in demo', async ({ page }) => {
  await open(page)
  await row(page, 'More actions for Movies').click()
  await button(page, 'Share link…').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Access').selectOption('request')
  await dialog.getByLabel('Message (optional)').fill('Drop off the footage')
  await button(page, 'Create file request').click()
  await expect(dialog.getByText(/Upload request/)).toBeVisible()
})

// Chromium's download manager bypasses page.route. Only the single native
// attachment request reaches this loopback server, all other traffic is mocked.
async function downloadOrigin(page: Page, path: string, filename: string, calls: string[] = []) {
  const server = createServer((req, res) => {
    if (req.method !== 'GET' || req.url !== path || req.headers['x-dsui-share']) {
      res.writeHead(404).end()
      return
    }
    calls.push(req.url)
    res.setHeader('Content-Disposition', "attachment; filename*=UTF-8''" + filename)
    res.end('sample')
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  page.once('close', () => server.close())
  const address = server.address()
  if (!address || typeof address === 'string') throw Error('Missing test server address')
  return 'http://127.0.0.1:' + address.port
}

test('without a save picker the browser downloads directly and receives the NAS filename', async ({
  page,
}) => {
  await page.addInitScript(() => Object.defineProperty(window, 'showSaveFilePicker', { value: undefined }))
  const origin = await downloadOrigin(page, '/api/fileDownload/file-handle', 'Video.mp4')
  const source = {
    path: '/Media/Video.mp4',
    name: 'Video.mp4',
    size: 5_000_000_000,
    folder: false,
    modified: 0,
  }
  const issued: string[] = []
  await page.route('**/*', (route) => {
    const req = route.request()
    const url = new URL(req.url())
    expect(url.origin).toBe(origin)
    if (!url.pathname.startsWith('/api/'))
      return route.fulfill({ path: 'dist' + (url.pathname === '/' ? '/index.html' : url.pathname) })
    const op = url.pathname.slice(5)
    if (op === 'session')
      return route.fulfill({
        json: { mode: 'live', user: 'member', admin: false, apis: [], url: 'https://nas.test' },
      })
    if (op === 'files') return route.fulfill({ json: req.postDataJSON().path === '/Media' ? [source] : [] })
    if (op === 'fileDownloadTicket') {
      issued.push(req.postDataJSON().path)
      expect(req.method()).toBe('POST')
      expect(req.headers()['x-dsui']).toBe('1')
      return route.fulfill({ json: { ticket: 'file-handle' } })
    }
    if (op === 'fileDownload/file-handle') return route.continue()
    expect(op).not.toBe('download')
    return route.fulfill({ json: demo[op as keyof typeof demo] ?? {} })
  })
  await page.goto(origin + '/#files/%2FMedia')
  const saved = page.waitForEvent('download')
  await row(page, 'Download Video.mp4').click()
  const download = await saved
  expect(download.suggestedFilename()).toBe('Video.mp4')
  expect(await download.failure()).toBeNull()
  expect(issued).toEqual([source.path])
})
test('public links avoid application sessions, guest credentials and background admin calls', async ({
  page,
  context,
}) => {
  const calls: string[] = []
  const origin = await downloadOrigin(page, '/api/publicShareDownload/guest-handle', 'Sample.txt', calls)
  await context.addCookies([{ name: 'dsui', value: 'signed-in', url: origin }])
  await page.route('**/*', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    expect(url.origin).toBe(origin)
    if (!url.pathname.startsWith('/api/'))
      return route.fulfill({ path: 'dist' + (url.pathname === '/' ? '/index.html' : url.pathname) })
    if (url.pathname === '/api/publicShareDownload/guest-handle') return route.continue()
    calls.push(url.pathname)
    expect((await request.allHeaders()).cookie).toBeUndefined()
    const token = request.headers()['x-dsui-share']
    expect(['recipient', 'sender']).toContain(token)
    if (url.pathname === '/api/publicShareTicket') return route.fulfill({ json: { ticket: 'guest-handle' } })
    expect(url.pathname).toBe('/api/publicShare')
    return route.fulfill({
      json: {
        request: token === 'sender',
        portal: 'https://nas.invalid/sharing/ticket',
        expires: '2030-01-01',
        direct: token === 'recipient',
      },
    })
  })
  await page.goto(origin + '/#public/recipient')
  const saved = page.waitForEvent('download')
  await button(page, 'Download').click()
  const download = await saved
  expect(download.suggestedFilename()).toBe('Sample.txt')
  expect(await download.failure()).toBeNull()
  await page.goto(origin + '/#public/sender')
  await expect(page.getByRole('link', { name: 'Upload in File Station' })).toBeVisible()
  await expect(button(page, 'Download')).toHaveCount(0)
  expect(calls).toEqual([
    '/api/publicShare',
    '/api/publicShareTicket',
    '/api/publicShareDownload/guest-handle',
    '/api/publicShare',
  ])
})

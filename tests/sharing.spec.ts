import { expect, test } from '@playwright/test'
import { demo } from '../src/demo.ts'

test.use({
  launchOptions: { executablePath: process.env.CHROMIUM_PATH, args: ['--disable-gpu'] },
  serviceWorkers: 'block',
})

const origin = 'https://dsui.test'
const request = {
  id: 'incoming',
  path: '/Movies/Incoming footage',
  request: true,
  status: 'valid',
  expires: '0',
  url: 'https://nas.test/sharing/incoming',
  publicURL: '/#public/request-token',
  temporary: true,
}
const download = {
  id: 'previous',
  path: '/Projects/' + 'Archived'.repeat(12) + '.zip',
  status: 'expired',
  expires: '2025-02-12',
  url: 'https://nas.test/sharing/previous',
}

test.beforeEach(async ({ page }) => {
  let links = [request, download]
  await page.route('**/*', async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    expect(url.origin).toBe(origin)
    if (!url.pathname.startsWith('/api/'))
      return route.fulfill({ path: 'dist' + (url.pathname === '/' ? '/index.html' : url.pathname) })
    const op = url.pathname.slice(5)
    if (op === 'session')
      return route.fulfill({
        json: {
          mode: 'live',
          user: 'member',
          admin: false,
          apis: ['SYNO.FileStation.Sharing'],
          url: 'https://nas.test',
        },
      })
    if (op === 'fileLinks') return route.fulfill({ json: links })
    if (op === 'files') return route.fulfill({ json: [] })
    if (op === 'fileUnshare') {
      expect(req.postDataJSON()).toEqual({ id: request.id })
      links = links.filter((l) => l.id !== request.id)
      return route.fulfill({ json: {} })
    }
    return route.fulfill({ json: demo[op as keyof typeof demo] ?? {} })
  })
})

test('sharing links can be searched, copied and revoked with confirmation', async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: (text: string) => sessionStorage.setItem('copied', text) },
    }),
  )
  await page.goto(origin + '/#sharing')
  await expect(page.getByRole('heading', { name: 'Sharing links', exact: true })).toBeVisible()
  const table = page.getByRole('table', { name: 'Sharing links' })
  const search = page.getByLabel('Search sharing links')
  await expect(table.getByText('Expired', { exact: true })).toBeVisible()
  await expect(table.getByText(download.expires)).toBeVisible()
  await page.getByLabel('Filter by access').click()
  await page.getByRole('option', { name: 'Upload requests' }).click()
  await expect(table.getByText(download.path)).toHaveCount(0)
  await expect(table.getByText('Upload request', { exact: true })).toBeVisible()
  await expect(table.getByText('Never')).toBeVisible()
  await search.fill('projects')
  await expect(page.getByText('No links match these filters.')).toBeVisible()
  await search.fill('movies')
  await table.getByRole('button', { name: 'Copy link' }).click()
  expect(await page.evaluate(() => sessionStorage.getItem('copied'))).toBe(origin + request.publicURL)
  const revoke = table.getByRole('button', { name: 'Revoke link' })
  await revoke.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText(request.path)
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await revoke.click()
  await dialog.getByRole('button', { name: 'Revoke', exact: true }).click()
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await expect(table.getByText(request.path)).toHaveCount(0)
  await expect(table.getByText(download.path)).toBeVisible()
})

test('mobile details offer manual copying and the original File Station URL', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 750 })
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }))
  await page.goto(origin + '/#sharing')
  const table = page.getByRole('table', { name: 'Sharing links' })
  await expect(table.getByText(download.path)).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await table
    .getByRole('row')
    .filter({ hasText: request.path })
    .getByRole('button', { name: 'Copy link' })
    .click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('Copy the selected link manually')
  await expect(dialog).toContainText('expires when the server restarts')
  await expect(dialog.getByLabel('Sharing link')).toHaveValue(origin + request.publicURL)
  await dialog.getByText('Original File Station link', { exact: true }).click()
  await expect(dialog.getByLabel('Original File Station link')).toHaveValue(request.url)
})

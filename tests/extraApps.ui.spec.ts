import { expect, test, type Page } from '@playwright/test'
import { demo } from '../src/demo.ts'
test.use({
  launchOptions: { executablePath: process.env.CHROMIUM_PATH, args: ['--disable-gpu'] },
  serviceWorkers: 'block',
})
const pixel = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='
async function open(page: Page, part: string, fixture?: (params: Record<string, unknown>) => unknown) {
  await page.route('**/*', (route) => {
    const req = route.request(),
      url = new URL(req.url())
    expect(url.origin).toBe('https://dsui.test')
    if (!url.pathname.startsWith('/api/'))
      return route.fulfill({ path: 'dist' + (url.pathname === '/' ? '/index.html' : url.pathname) })
    if (url.pathname === '/api/session')
      return route.fulfill({
        json: {
          mode: fixture ? 'live' : 'demo',
          admin: true,
          user: 'alex',
          url: fixture ? 'https://mock.invalid' : '',
        },
      })
    if (!fixture) throw Error('Unexpected request in demo mode')
    if (url.pathname === '/api/extraApps') return route.fulfill({ json: fixture(req.postDataJSON()) })
    return route.fulfill({ json: demo[url.pathname.slice(5) as keyof typeof demo] })
  })
  await page.goto('https://dsui.test/#packages' + part)
}
test('Download Station opens from the package catalog and controls only the selected queue item', async ({
  page,
}) => {
  await open(page, '')
  await page
    .locator('.pkgLine')
    .filter({ hasText: 'Download Station' })
    .getByRole('link', { name: 'Open', exact: true })
    .click()
  const app = page.locator('.extraApp')
  const row = app.locator('.queueTask').filter({ hasText: 'Project assets.zip' })
  await row.getByRole('button', { name: 'Resume' }).click()
  await expect(row).toContainText('Downloading')
  await row.getByRole('button', { name: 'Pause' }).click()
  await expect(row).toContainText('Paused')
  await row.getByRole('button', { name: 'Remove Project assets.zip' }).click()
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(row).toBeVisible()
  await row.getByRole('button', { name: 'Remove Project assets.zip' }).click()
  await page.getByRole('button', { name: 'Remove task', exact: true }).click()
  await expect(row).toHaveCount(0)
  await app.getByRole('button', { name: 'Add download' }).click()
  await page.getByLabel('Download URL').fill('https://example.test/release.iso')
  await page.locator('.extraForm').getByLabel('Destination').first().click()
  await page.getByRole('option', { name: 'Media' }).click()
  await page.getByRole('button', { name: 'Add to queue' }).click()
  await expect(app).toContainText('release.iso')
})
test('mobile demo Photos previews stay local and can be cleared', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page, '/photos')
  await page.getByLabel('Choose photos').setInputFiles(
    ['one.png', 'two.png'].map((name) => ({
      name,
      mimeType: 'image/png',
      buffer: Buffer.from(pixel, 'base64'),
    })),
  )
  await page.getByRole('button', { name: 'Preview one.png' }).click()
  await expect(page.getByRole('dialog')).toContainText('one.png')
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('dialog')).toContainText('two.png')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Albums', exact: true }).click()
  await page.getByRole('button', { name: 'Clear preview' }).click()
  await expect(page.locator('.photoAlbum')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})
test('live-mode album and thumbnail requests use the gateway, opening detail requests a larger preview', async ({
  page,
}) => {
  const sizes: unknown[] = []
  await open(page, '/photos', (p) => {
    switch (p.action) {
      case 'albums':
        return { items: [{ id: 78, name: 'Holidays', count: 1 }], next: false }
      case 'photos':
        expect(p.album).toBe(78)
        return {
          items: [{ id: 4, name: 'View.png', time: 12345, size: 68, width: 1, height: 1 }],
          next: false,
        }
      case 'thumbnail':
        sizes.push(p.size)
        expect(p.id).toBe(4)
        return { src: 'data:image/png;base64,' + pixel }
      default:
        throw Error('Unexpected extra app operation')
    }
  })
  await page.getByRole('button', { name: /Holidays/ }).click()
  await expect(page.locator('.photoTile img')).toBeVisible()
  await page.getByRole('button', { name: 'Preview View.png' }).click()
  await expect(page.locator('.photoView img')).toBeVisible()
  expect(sizes).toEqual(['sm', 'm'])
})

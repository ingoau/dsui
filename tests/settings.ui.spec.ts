import { test, expect, type Page } from '@playwright/test'
import { panels } from '../server/settings.ts'

test.use({
  launchOptions: {
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--disable-gpu'],
  },
  serviceWorkers: 'block',
})

const origin = 'https://dsui.test'
const dist = process.env.DSUI_DIST ?? 'dist'

// Live-mode settings pages with mocked panel reads. Nothing leaves the browser.
async function open(page: Page, hash: string, panel: (id: string) => unknown | Promise<unknown>) {
  const reads: string[] = []
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    expect(url.origin).toBe(origin)
    if (!url.pathname.startsWith('/api/'))
      return route.fulfill({
        path: dist + (url.pathname === '/' ? '/index.html' : url.pathname),
      })
    const op = url.pathname.slice(5)
    if (op === 'session')
      return route.fulfill({
        json: {
          mode: 'live',
          user: 'alex',
          admin: true,
          url: 'https://mock.invalid',
          apis: panels.map((p) => p.api),
        },
      })
    if (op === 'panel') {
      const id = route.request().postDataJSON().id
      reads.push(id)
      const json = await panel(id)
      if (json instanceof Error) return route.fulfill({ status: 503, json: { error: json.message } })
      return route.fulfill({ json })
    }
    return route.fulfill({ status: 503, json: { error: 'Not mocked' } })
  })
  await page.goto(origin + '/' + hash)
  await expect(page.getByRole('main')).toBeVisible()
  return reads
}

const main = (page: Page) => page.getByRole('main')

test('an empty read-only list explains itself instead of showing raw counts', async ({ page }) => {
  await open(page, '#control/rsync', () => ({ account_list: [] }))
  await expect(main(page).getByRole('heading', { name: 'rsync accounts', exact: true })).toBeVisible()
  await expect(main(page).getByText('No rsync accounts')).toBeVisible()
  await expect(main(page).getByText('Read only', { exact: true })).toBeVisible()
  await expect(main(page)).not.toContainText('0 items')
  await expect(main(page)).not.toContainText('No entries')
  await expect(main(page)).not.toContainText('Account list')
})

test('read-only records render as rows with a readable summary', async ({ page }) => {
  await open(page, '#control/rsync', () => ({
    account_list: [
      { name: 'backup', comment: 'Nightly offsite' },
      { name: 'media', comment: '' },
    ],
    total: 2,
  }))
  const rows = main(page).getByRole('listitem')
  await expect(rows).toHaveCount(2)
  await expect(rows.first()).toContainText('backup')
  await expect(rows.first()).toContainText('Comment: Nightly offsite')
  await expect(main(page)).not.toContainText('Total')
})

test('nested values become labelled sections, not collapsed field counts', async ({ page }) => {
  await open(page, '#control/tls', () => ({
    profile: 'Modern',
    services: { dsm: 'Modern', smb: 'Intermediate' },
  }))
  await expect(main(page).getByRole('heading', { name: /^Services/ })).toBeVisible()
  await expect(main(page).getByText('DSM', { exact: true })).toBeVisible()
  await expect(main(page)).not.toContainText('2 fields')
})

test('file transfer logs name each protocol properly', async ({ page }) => {
  const sample = panels.find((p) => p.id === 'transferlogs')!.sample
  await open(page, '#control/transferlogs', () => sample)
  for (const name of ['AFP', 'SMB', 'File Station', 'FTP', 'TFTP', 'WebDAV'])
    await expect(page.getByRole('switch', { name, exact: true })).toBeVisible()
  await expect(main(page)).not.toContainText('Cifs')
  await expect(main(page)).not.toContainText('Filestation')
})

test('reloading keeps loaded settings visible and reports a failed reload in place', async ({ page }) => {
  const sample = panels.find((p) => p.id === 'sftp')!.sample
  let release = () => {}
  let calls = 0
  await open(page, '#control/sftp', async () => {
    calls++
    if (calls === 2) await new Promise<void>((done) => (release = done))
    if (calls >= 3) return new Error('DSM timed out')
    return sample
  })
  const toggle = page.getByRole('switch', { name: 'Enable', exact: true })
  await expect(toggle).toBeVisible()
  const reload = page.getByRole('button', { name: 'Reload settings' })
  await reload.click()
  await expect(reload).toBeDisabled()
  await expect(toggle).toBeVisible()
  release()
  await expect(reload).toBeEnabled()
  await reload.click()
  await expect(main(page).getByRole('alert').filter({ hasText: 'Could not reload' })).toContainText(
    'DSM timed out',
  )
  await expect(toggle).toBeVisible()
})

test('unsaved changes are marked and counted before review', async ({ page }) => {
  const sample = panels.find((p) => p.id === 'smb')!.sample
  await open(page, '#control/smb', () => sample)
  await expect(main(page).getByRole('heading', { name: 'Protocol', exact: true })).toBeVisible()
  await page.getByRole('switch', { name: 'SMB3 multichannel' }).click()
  await expect(main(page).locator('.setting[data-changed]')).toHaveCount(1)
  await expect(main(page).getByText('1 unsaved change')).toBeVisible()
  await page.getByRole('button', { name: 'Apply changes' }).click()
  await expect(page.getByRole('dialog')).toContainText('SMB3 multichannel')
  await expect(page.getByRole('dialog')).toContainText('Off → On')
})

test('detail pages put the navigation opener and pin beside the page title on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page, '#control/rsync', () => ({ account_list: [] }))
  const header = main(page).locator('.settingsHead')
  const opener = header.getByRole('button', { name: 'Open navigation' })
  const title = header.getByRole('heading', { level: 1 })
  await expect(opener).toBeVisible()
  await expect(header.getByRole('button', { name: 'Pin rsync accounts' })).toBeVisible()
  const [a, b] = [await opener.boundingBox(), await title.boundingBox()]
  expect(Math.abs(a!.y + a!.height / 2 - (b!.y + b!.height / 2))).toBeLessThan(8)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
})

import { expect, test, type Page } from '@playwright/test'

test.use({
  launchOptions: { executablePath: process.env.CHROMIUM_PATH, args: ['--disable-gpu'] },
  serviceWorkers: 'block',
})

async function demo(page: Page, route: string) {
  await page.route('**/*', (request) => {
    const url = new URL(request.request().url())
    expect(url.origin).toBe('https://dsui.test')
    if (url.pathname === '/api/session')
      return request.fulfill({ json: { mode: 'demo', admin: true, user: 'alex', url: '' } })
    expect(url.pathname).not.toMatch(/^\/api\//)
    return request.fulfill({ path: 'dist' + (url.pathname === '/' ? '/index.html' : url.pathname) })
  })
  await page.goto('https://dsui.test/#' + route)
}

const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).last().click()

async function confirm(page: Page, action: string, name: string) {
  const form = page.locator('.protectForm')
  const submit = form.getByRole('button', { name: action, exact: true })
  await expect(submit).toBeDisabled()
  await form.getByLabel(/to confirm/).fill(name)
  await submit.click()
  await expect(form).toHaveCount(0)
}

// Reversible actions use a plain confirmation without the typed-name step.
async function proceed(page: Page, action: string) {
  const form = page.locator('.protectForm')
  await expect(form.getByLabel(/to confirm/)).toHaveCount(0)
  await form.getByRole('button', { name: action, exact: true }).click()
  await expect(form).toHaveCount(0)
}

test('inspect a drive and start a S.M.A.R.T. test, then start and pause a scrub without typing names', async ({
  page,
}) => {
  await demo(page, 'storage')
  await press(page, 'Drive 1')
  await press(page, 'Quick test')
  await proceed(page, 'Quick test')
  await expect(page.getByRole('button', { name: 'Stop test' })).toBeVisible()
  await page.keyboard.press('Escape')
  await press(page, 'Run scrub')
  await proceed(page, 'Run scrub')
  await press(page, 'Pause scrub')
  await proceed(page, 'Pause scrub')
  await expect(page.locator('.protectPage')).toContainText('Paused')
})

test('browse a version, select a recovery share and verify typed file confirmation', async ({ page }) => {
  await demo(page, 'protection')
  const tabs = page.locator('.protectTabs a')
  await expect(tabs).toHaveCount(3)
  await expect(page.locator('.protectTabs [aria-current]')).toHaveText('Backups')
  expect(
    await tabs.evaluateAll((nodes) => new Set(nodes.map((tab) => tab.getBoundingClientRect().y)).size),
  ).toBe(1)
  await press(page, 'Browse versions')
  await page.locator('.protectScroll').getByRole('button', { name: 'Media' }).click()
  await press(page, 'Restore')
  await page.locator('.protectForm').getByLabel('Destination share').first().click()
  await page.getByRole('option', { name: 'Documents' }).click()
  await confirm(page, 'Restore file', 'Readme.txt')
  await expect(page.locator('.protectScroll')).toContainText('Readme.txt')
})

test('capture a share snapshot, keep a safety copy before a rollback and resume one Cloud Sync connection', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await demo(page, 'protection/snapshots%2FMedia')
  await press(page, 'Take snapshot')
  await page.getByLabel('Description (optional)').fill('Before edits')
  await proceed(page, 'Take snapshot')
  await expect(page.locator('.protectPage')).toContainText('Before edits')
  await press(page, 'Roll back')
  await confirm(page, 'Roll back', 'RESTORE Media')
  await expect(page.locator('.protectPage')).toContainText('Safety copy before restore')
  await page.locator('.protectTabs').getByText('Cloud Sync').click()
  await press(page, 'Resume')
  await confirm(page, 'Resume', 'Project archive')
  await expect(page.locator('.protectPage')).not.toContainText('Paused')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})

test('edit snapshot metadata, adjust a schedule and delete a single unlocked restore point', async ({
  page,
}) => {
  await demo(page, 'protection/snapshots%2FMedia')
  await press(page, 'Edit schedule')
  await page.getByLabel('NAS local time').fill('08:20')
  await proceed(page, 'Save schedule')
  await expect(page.locator('.protectPage')).toContainText('08:20')
  await press(page, 'Edit snapshot')
  await page.getByLabel('Description', { exact: true }).fill('Quarterly')
  await proceed(page, 'Save snapshot')
  await expect(page.locator('.protectPage')).toContainText('Quarterly')
  await press(page, 'Edit snapshot')
  await press(page, 'Delete snapshot…')
  await confirm(page, 'Delete snapshot', 'DELETE Media')
  await expect(page.locator('.protectPage')).not.toContainText('Quarterly')
})

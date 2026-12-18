import { test, expect, type Page } from '@playwright/test'
import { demo, demoFiles } from '../src/demo.ts'
import { panels } from '../server/settings.ts'

test.use({
  launchOptions: { executablePath: process.env.CHROMIUM_PATH, args: ['--disable-gpu'] },
  serviceWorkers: 'block',
})

const origin = 'https://dsui.test'

// Serve the build from disk. Every request, including live-mode DSM reads and writes,
// is intercepted. No running DSUI server, credentials or NAS are needed.
async function open(page: Page, hash = '', mock?: (op: string, body: any) => unknown) {
  const calls: string[] = []
  await page.route('**/*', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    expect(url.origin).toBe(origin)
    if (!url.pathname.startsWith('/api/')) {
      const file = url.pathname === '/' ? '/index.html' : url.pathname
      return route.fulfill({ path: 'dist' + file })
    }
    const op = url.pathname.slice(5)
    calls.push(op)
    expect(request.headers()['x-dsui']).toBe('1')
    if (op === 'session')
      return route.fulfill({
        json: {
          mode: mock ? 'live' : 'demo',
          user: 'alex',
          admin: true,
          url: mock ? 'https://mock.invalid' : '',
          apis: panels.map((panel) => panel.api),
        },
      })
    if (!mock) throw Error('Demo unexpectedly requested ' + op)
    const json = mock(op, request.postDataJSON()) ?? demo[op as keyof typeof demo]
    if (json === undefined) throw Error('Unexpected operation ' + op)
    if (json instanceof Error) return route.fulfill({ status: 503, json: { error: json.message } })
    return route.fulfill({ json })
  })
  await page.goto(origin + '/' + hash)
  await expect(page.getByRole('main')).toBeVisible()
  return calls
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true })

test('palette starts at search, wraps, filters and restores shortcuts after a select closes', async ({
  page,
}) => {
  await open(page)
  await page.getByRole('combobox', { name: 'Time range' }).click()
  await page.getByRole('option', { name: 'Last 5 min' }).click()
  await page.keyboard.press('Control+k')
  const dialog = page.getByRole('dialog', { name: 'Command palette' })
  const input = dialog.getByRole('combobox')
  await expect(input).toBeFocused()
  await expect(dialog.locator('header')).toHaveCount(0)
  await page.keyboard.press('ArrowUp')
  await expect(dialog.getByRole('option').last()).toHaveAttribute('aria-selected', 'true')
  await input.fill('no such setting')
  await expect(dialog.getByText(/^No pages, settings or folders match/)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await page.keyboard.press('/')
  await expect(input).toBeFocused()
  await input.fill('smb workgroup')
  await page.keyboard.press('Enter')
  await expect(heading(page, 'SMB sharing')).toBeVisible()
  await page.keyboard.press('g')
  await page.keyboard.press('f')
  await expect(page.getByRole('article', { name: 'Files' })).toBeVisible()
})

test('settings links preserve history, selection, return destination and mobile drawer focus', async ({
  page,
}) => {
  await open(page, '#users/groups')
  await page.getByRole('link', { name: 'Control panel' }).click()
  const nav = page.getByRole('navigation', { name: 'Control panel' })
  await expect(nav).toHaveCount(0)
  await page.getByRole('searchbox', { name: 'Search settings' }).fill('workgroup')
  await page.getByRole('main').getByRole('link', { name: 'SMB sharing', exact: true }).click()
  await expect(heading(page, 'SMB sharing')).toBeVisible()
  await nav.getByRole('link', { name: 'SFTP access', exact: true }).click()
  await expect(heading(page, 'SFTP access')).toBeVisible()
  await page.goBack()
  await expect(nav.locator('[aria-current]')).toHaveText('SMB sharing')
  await page.goForward()
  await expect(nav.locator('[aria-current]')).toHaveText('SFTP access')
  await page.setViewportSize({ width: 390, height: 844 })
  const trigger = button(page, 'Open navigation')
  await trigger.click()
  await expect(nav).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  await trigger.click()
  await page.getByRole('link', { name: 'Main navigation' }).click()
  await expect(page).toHaveURL(origin + '/#users/groups')
  await expect(page.getByRole('tab', { name: 'Groups' })).toHaveAttribute('aria-selected', 'true')
  await button(page, 'Open command palette').click()
  await expect(page.locator('[cmdk-input]')).toBeFocused()
  await expect
    .poll(async () => (await page.locator('[cmdk-item]').first().boundingBox())?.height)
    .toBeGreaterThanOrEqual(44)
})

test('settings reuse reads and send only reviewed changes with previous values', async ({ page }) => {
  const writes: unknown[] = []
  const calls = await open(page, '#control/sftp', (op, body) => {
    if (op === 'panel') return panels.find((p) => p.id === body.id)?.sample
    if (op === 'save') {
      writes.push(body)
      return { enable: true, portnum: 22 }
    }
  })
  const toggle = page.getByRole('switch', { name: 'Enable', exact: true })
  await expect(toggle).not.toBeChecked()
  await page.locator('nav a[href="#control/smb"]').click()
  await expect(page.getByRole('switch', { name: 'Enable SMB file service' })).toBeVisible()
  await page.goBack()
  await toggle.click()
  expect(calls.filter((op) => op === 'panel')).toHaveLength(2)
  await button(page, 'Apply changes').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('This will change your NAS.')).toBeVisible()
  await button(page, 'Cancel').click()
  expect(writes).toEqual([])
  await button(page, 'Apply changes').click()
  await dialog.getByRole('button', { name: 'Apply changes' }).click()
  await expect(dialog).toHaveCount(0)
  expect(writes).toEqual([{ id: 'sftp', changes: { enable: true }, previous: { enable: false } }])
  await expect(toggle).toBeChecked()
})

test('demo file operations and nested confirmations stay local', async ({ page }) => {
  const calls = await open(page, '#files/%2FMedia')
  await button(page, 'New folder').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name').fill('Example')
  await button(page, 'Create').click()
  await button(page, 'More actions for Example').click()
  await button(page, 'Delete…').click()
  await expect(dialog.getByText(/recycle bin/)).toBeVisible()
  await button(page, 'Cancel').click()
  await expect(button(page, 'Example')).toBeVisible()
  await button(page, 'Main menu').click()
  await page.locator('nav a[href="#users"]').click()
  await page.getByRole('tab', { name: 'Groups' }).click()
  await button(page, 'Members').first().click()
  await dialog
    .getByRole('button', { name: /Add|Remove/ })
    .first()
    .click()
  await expect(page.getByRole('dialog', { includeHidden: true })).toHaveCount(2)
  await button(page, 'Cancel').click()
  await expect(dialog).toHaveCount(1)
  expect(calls).toEqual(['session'])
})

test('long directories and logs render a window of sorted and filtered rows', async ({ page }) => {
  const files = Array.from({ length: 2000 }, (_, i) => ({
    ...demoFiles[0],
    path: '/Media/' + i,
    folder: false,
    name: 'Sample ' + i,
    size: 2000 - i,
  }))
  const logs = Array.from({ length: 1500 }, (_, i) => ({
    time: Date.now() - i * 1000,
    message: 'Event ' + i,
    level: 'info',
    user: 'demo',
  }))
  await open(page, '#files/%2FMedia', (op) => (op === 'files' ? files : op === 'logs' ? logs : undefined))
  const viewport = page.locator('.viewport')
  const end = () =>
    viewport.evaluate((el) => {
      el.scrollTop = el.scrollHeight
    })
  await expect(button(page, 'Sample 0')).toBeVisible()
  expect(await page.locator('.fileRow').count()).toBeLessThan(80)
  await button(page, 'Visible columns').click()
  await page.getByRole('menuitemcheckbox', { name: 'Modified' }).click()
  await page.keyboard.press('Escape')
  await expect(page.locator('.fileRow').first().locator('small')).toHaveCount(1)
  await page.getByRole('combobox', { name: 'Sort files' }).click()
  await page.getByRole('option', { name: 'Size' }).click()
  await expect(button(page, 'Sample 1999')).toBeVisible()
  await button(page, 'Reverse order').click()
  await expect(button(page, 'Sample 0')).toBeVisible()
  await end()
  await expect(button(page, 'Sample 1999')).toBeVisible()
  await button(page, 'Change view').click()
  await expect(page.locator('.tiles').first()).toBeVisible()
  await end()
  await expect(button(page, 'Sample 1999')).toBeVisible()
  await button(page, 'Main menu').click()
  await page.locator('nav a[href="#activity"]').click()
  await expect(page.getByText('Event 0', { exact: true })).toBeVisible()
  expect(await page.locator('.activityRow').count()).toBeLessThan(80)
  await end()
  await expect(page.getByText('Event 1499')).toBeVisible()
  await page.getByLabel('Filter', { exact: true }).fill('event 1324')
  await expect(page.locator('.activityRow')).toHaveCount(1)
  await expect(page.getByText('Event 1324')).toBeVisible()
})

test('share creation submits the selected volume and recycle bin value', async ({ page }) => {
  const writes: unknown[] = []
  await open(page, '#shares', (op, body) => {
    if (op === 'storage')
      return {
        ...demo.storage,
        volumes: [
          demo.storage.volumes[0],
          { ...demo.storage.volumes[0], name: 'Second volume', path: '/volume3' },
        ],
      }
    if (op === 'createShare') {
      writes.push(body)
      return { ok: true }
    }
  })
  await button(page, 'Create folder').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name').fill('Shared')
  await dialog.getByRole('combobox', { name: 'Volume' }).click()
  await page.getByRole('option', { name: 'Second volume' }).click()
  await dialog.getByRole('switch', { name: 'Hide in network browsing' }).click()
  await dialog.getByRole('switch', { name: 'Recycle bin', exact: true }).click()
  await dialog.getByRole('button', { name: 'Create shared folder' }).click()
  await expect(dialog).toHaveCount(0)
  expect(writes).toEqual([
    {
      name: 'Shared',
      description: '',
      volume: '/volume3',
      bin: false,
      binAdminOnly: false,
      hidden: true,
      hideUnreadable: false,
    },
  ])
})

test('failed directory reads wait for an explicit retry and support manual refresh', async ({ page }) => {
  let reads = 0
  const calls = await open(page, '#files', (op) => {
    if (op === 'files') return ++reads === 1 ? Error('Demo unavailable') : [demoFiles[0]]
  })
  await expect(page.getByRole('alert')).toContainText('Demo unavailable')
  expect(reads).toBe(1)
  await button(page, 'Retry').click()
  await expect(button(page, demoFiles[0].name)).toBeVisible()
  await button(page, 'Refresh').click()
  await expect.poll(() => reads).toBe(3)
  expect(calls.filter((op) => op === 'files')).toHaveLength(3)
})

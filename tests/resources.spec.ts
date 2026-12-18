import { test, expect, type Page } from '@playwright/test'
import { demo } from '../src/demo.ts'

test.use({
  launchOptions: { executablePath: process.env.CHROMIUM_PATH, args: ['--disable-gpu'] },
  serviceWorkers: 'block',
})
test.setTimeout(18000)

async function start(page: Page, member = false) {
  const requests: string[] = []
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url())
    expect(url.origin).toBe('https://dsui.test')
    if (url.pathname === '/api/session')
      return route.fulfill({
        json: {
          mode: member ? 'live' : 'demo',
          user: 'sample',
          admin: !member,
          apps: [],
          apis: [],
          url: member ? 'https://fixture.test' : '',
        },
      })
    if (url.pathname.startsWith('/api/')) {
      const op = url.pathname.slice(5)
      requests.push(op)
      if (!member) throw Error('Unexpected network call ' + op)
      if (op === 'metrics') return route.fulfill({ json: [{ ...demo.metrics.at(-1), disk: null }] })
      return route.fulfill({ json: demo[op as keyof typeof demo] || {} })
    }
    return route.fulfill({ path: 'dist' + (url.pathname === '/' ? '/index.html' : url.pathname) })
  })
  await page.goto('https://dsui.test/#resources')
  return requests
}

test('Resource charts share one time cursor, range and pause control', async ({ page }) => {
  await start(page)
  const charts = page.getByRole('slider', { name: /Inspect/ })
  await expect(charts).toHaveCount(5)
  const cpu = page.getByRole('slider', { name: 'Inspect CPU' })
  await cpu.focus()
  await cpu.press('Home')
  await cpu.press('ArrowRight')
  await expect(page.getByRole('slider', { name: 'Inspect Upload' })).toHaveAttribute('aria-valuenow', '1')
  await page.getByRole('button', { name: 'Pause charts' }).click()
  await page.getByRole('combobox', { name: 'Time range' }).click()
  await page.getByRole('option', { name: 'Last 5 min' }).click()
  await expect(cpu).toHaveAttribute('aria-valuemax', '5')
  await page.getByRole('button', { name: 'Resume charts' }).click()
  await expect(page.getByRole('button', { name: 'Pause charts' })).toBeVisible()
})

test('Top processes, interfaces and clients fit a mobile screen and link to management', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await start(page)
  const processes = page.getByRole('region', { name: 'Top processes' })
  const first = processes.locator('tbody tr').first()
  await expect(first).toContainText('synoscgi')
  await processes.getByRole('button', { name: 'Memory' }).click()
  await expect(first).toContainText('systemd')
  const network = page.getByRole('region', { name: 'Network and connected clients' })
  await expect(network).toContainText('LAN 1')
  await expect(network).toContainText('192.168.1.24')
  await expect(network.getByRole('link', { name: 'Network' })).toHaveAttribute('href', '#network')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await processes.getByRole('link', { name: 'All processes' }).click()
  await expect(page).toHaveURL(/#monitor\/processes$/)
})

test('Member view uses only available readings and never requests privileged details', async ({ page }) => {
  const calls = await start(page, true)
  const view = page.locator('.resourceMonitor')
  await expect(view).toContainText('42.8 MB/s')
  await expect(view).toContainText('Collecting samples')
  await expect(view).toContainText('No data reported')
  await expect(view).not.toContainText(/NaN|Top processes|Connected clients/)
  await expect(view.getByRole('slider')).toHaveCount(0)
  expect(calls.filter((call) => /monitor|connections|interfaces/.test(call))).toEqual([])
})

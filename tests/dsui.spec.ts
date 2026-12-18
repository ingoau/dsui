import { test, expect, type Page } from '@playwright/test'
import { demo } from '../src/demo.ts'
test.use({
  launchOptions: { executablePath: process.env.CHROMIUM_PATH, args: ['--disable-gpu'] },
  serviceWorkers: 'block',
})
test.setTimeout(18000)
async function start(page: Page, hash = 'overview', member = false) {
  const calls: string[] = []
  await page.route('**/*', (route) => {
    const u = new URL(route.request().url())
    expect(u.origin).toBe('https://dsui.test')
    if (u.pathname === '/api/session')
      return route.fulfill({
        json: {
          mode: member ? 'live' : 'demo',
          user: 'sample',
          admin: !member,
          url: member ? 'https://fixture.test' : '',
          apis: [],
          apps: member
            ? [{ id: 'FileBrowser', launch: 'SYNO.SDS.App.FileStation3.Instance', title: 'File Station' }]
            : [],
        },
      })
    if (u.pathname.startsWith('/api/')) {
      const op = u.pathname.slice(5)
      calls.push(op)
      if (!member) throw Error('Unexpected network call ' + op)
      return route.fulfill({ json: demo[op as keyof typeof demo] || {} })
    }
    return route.fulfill({ path: 'dist' + (u.pathname === '/' ? '/index.html' : u.pathname) })
  })
  await page.goto('https://dsui.test/#' + hash)
  await expect(page.getByRole('main')).toBeVisible()
  return calls
}
const click = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click()
test('sidebar sections keep their original casing on desktop and mobile', async ({ page }) => {
  await start(page)
  const nav = page.getByRole('navigation')
  await expect(nav.getByText('Pinned', { exact: true })).toHaveCSS('text-transform', 'none')
  await expect(nav.getByText('Management', { exact: true })).toHaveCSS('text-transform', 'none')
  await nav.getByRole('link', { name: 'Files', exact: true }).click()
  await expect(nav.getByText('Shared folders', { exact: true })).toHaveCSS('text-transform', 'none')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('https://dsui.test/#control')
  await click(page, 'Open navigation')
  await expect(nav.getByText('File services', { exact: true })).toHaveCSS('text-transform', 'none')
})
test('sidebar persists custom sections, hides items and pins folders in order', async ({ page }) => {
  await start(page)
  await click(page, 'Customize sidebar')
  const dialog = page.getByRole('dialog')
  await click(page, 'Hide Activity')
  await click(page, 'Move Docker up')
  await dialog.getByLabel('New section').fill('Maintenance')
  await click(page, 'Add section')
  await dialog
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Maintenance' }) })
    .last()
    .getByText('Add', { exact: true })
    .click()
  await dialog.getByPlaceholder('Find a page, app or folder').fill('Resource history')
  await dialog.getByRole('button', { name: /Resource history/ }).click()
  await click(page, 'Done')
  await page.reload()
  const nav = page.getByRole('navigation')
  await expect(nav.getByText('Maintenance')).toBeVisible()
  await expect(nav.getByText('Activity')).toHaveCount(0)
  expect(await nav.innerText()).toMatch(/Media\s+Docker\s+Backups/)
  await nav.getByText('Resource history').click()
  await expect(page.locator('.historyPlot')).toHaveCount(5)
})
test('non-admin has permitted apps, no management fetches, and no privileged route', async ({ page }) => {
  const calls = await start(page, 'users', true)
  await expect(page.getByRole('heading', { name: 'Access restricted' })).toBeVisible()
  await expect(page.getByText('Management')).toHaveCount(0)
  await page.getByRole('link', { name: 'Applications' }).click()
  await expect(page.getByText('File Station')).toBeVisible()
  await page.keyboard.press('Control+k')
  await page.locator('[cmdk-input]').fill('Users & groups')
  await expect(page.getByText('No matches found')).toBeVisible()
  expect(
    calls.some((k) =>
      ['users', 'groups', 'logs', 'connections', 'interfaces', 'packages', 'admin'].includes(k),
    ),
  ).toBeFalsy()
})
test('scheduler, container logs, app launcher and global file search operate in demo', async ({ page }) => {
  await start(page, 'control/tasks')
  await expect(page.getByText('Recycle bin cleanup')).toBeVisible()
  await page.getByRole('button', { name: 'History' }).first().click()
  await expect(page.getByRole('dialog')).toContainText('Yesterday')
  await page.keyboard.press('Escape')
  await page.getByRole('link', { name: 'Docker', exact: true }).click()
  await expect(page.getByText('homepage', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Logs', exact: true }).first().click()
  await expect(page.getByRole('dialog')).toContainText('Health check passed')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+k')
  await page.locator('[cmdk-input]').fill('Movies')
  await page.keyboard.press('Shift+Enter')
  await expect(page).toHaveURL(/files\/.*Movies/)
  await expect(page.locator('.fmPanel')).toContainText('Movies')
})
test('package catalog install and update stay in the demo', async ({ page }) => {
  await start(page, 'packages')
  const tab = page.getByRole('combobox', { name: 'Packages' })
  await tab.click()
  await page.getByRole('option', { name: 'Available' }).click()
  await click(page, 'Install')
  await page.getByRole('dialog').getByRole('button', { name: 'Install' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await tab.click()
  await page.getByRole('option', { name: 'Updates' }).click()
  await click(page, 'Update')
  await page.getByRole('dialog').getByRole('button', { name: 'Update' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await tab.click()
  await page.getByRole('option', { name: 'Installed' }).click()
  await expect(page.getByText('Cloud Sync', { exact: true })).toBeVisible()
  await expect(page.getByText('4.2.0')).toBeVisible()
})

test('pinned apps and command results open DSUI tools directly', async ({ page }) => {
  await start(page, 'apps')
  await click(page, 'Pin Download Station')
  const pin = page.getByRole('navigation').getByRole('link', { name: 'Download Station' })
  await expect(pin).toHaveAttribute('href', '#packages/downloads')
  await pin.click()
  await expect(page.getByRole('heading', { name: 'Download Station' })).toBeVisible()
  await page.keyboard.press('Control+k')
  await page.locator('[cmdk-input]').fill('Synology Photos')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/#packages\/photos$/)
  await expect(page.getByRole('heading', { name: 'Synology Photos' })).toBeVisible()
})

test('pinned shares and subfolders preserve their full File Station paths', async ({ page }) => {
  await start(page)
  const nav = page.getByRole('navigation')
  await nav.getByRole('link', { name: 'Media', exact: true }).click()
  await expect(page).toHaveURL(/#files\/%2FMedia$/)
  await expect(page.locator('.fmPanel')).toContainText('Movies')
  await page.evaluate(() => {
    const key = 'dsui-prefs-demo'
    const prefs = JSON.parse(localStorage.getItem(key)!)
    prefs.pins = ['Media/Movies']
    localStorage.setItem(key, JSON.stringify(prefs))
  })
  await page.goto('https://dsui.test/#overview')
  await page.reload()
  await nav.getByRole('link', { name: 'Movies', exact: true }).click()
  await expect(page).toHaveURL(/#files\/%2FMedia%2FMovies$/)
})

test('package pins open the app and share one identity with old pins and launchers', async ({ page }) => {
  await start(page, 'packages')
  await click(page, 'Pin Download Station')
  const nav = page.getByRole('navigation')
  const pin = nav.getByRole('link', { name: 'Download Station', exact: true })
  await expect(pin).toHaveAttribute('href', '#packages/downloads')
  await nav.getByRole('link', { name: 'Applications' }).click()
  await expect(page.getByRole('button', { name: 'Unpin Download Station' })).toBeVisible()
  await page.evaluate(() => {
    const key = 'dsui-prefs-demo'
    const prefs = JSON.parse(localStorage.getItem(key)!)
    prefs.groups[1].items.push('packages/DownloadStation')
    prefs.pinOrder.unshift('packages/DownloadStation')
    localStorage.setItem(key, JSON.stringify(prefs))
  })
  await page.reload()
  await expect(nav.getByRole('link', { name: /Download ?Station/ })).toHaveCount(1)
  await pin.click()
  await expect(page.getByRole('heading', { name: 'Download Station' })).toBeVisible()
  await nav.getByRole('link', { name: 'Packages', exact: true }).click()
  await click(page, 'Unpin Download Station')
  await expect(pin).toHaveCount(0)
})

test('a package deep link waits for inventory without rendering the package list', async ({ page }) => {
  let release!: () => void
  const pending = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/*', async (route) => {
    const u = new URL(route.request().url())
    expect(u.origin).toBe('https://dsui.test')
    if (u.pathname === '/api/session')
      return route.fulfill({
        json: { mode: 'live', user: 'sample', admin: true, url: 'https://fixture.test', apis: [] },
      })
    if (u.pathname === '/api/packages') await pending
    if (u.pathname.startsWith('/api/'))
      return route.fulfill({ json: demo[u.pathname.slice(5) as keyof typeof demo] || {} })
    return route.fulfill({ path: 'dist' + (u.pathname === '/' ? '/index.html' : u.pathname) })
  })
  await page.goto('https://dsui.test/#packages/DownloadStation')
  await expect(page.getByRole('button', { name: /All packages/ })).toBeVisible()
  await expect(page.getByPlaceholder('Find a package')).toHaveCount(0)
  await expect(page.getByText('This package is no longer installed.')).toHaveCount(0)
  release()
  await expect(page.getByRole('heading', { name: 'Download Station' })).toBeVisible()
})

test('a permitted DSM portal opens inside the shell without sharing the DSUI session', async ({ page }) => {
  const visits: string[] = []
  await page.route('**/*', async (route) => {
    const req = route.request(),
      u = new URL(req.url())
    if (u.origin === 'https://fixture.test') {
      visits.push(u.pathname)
      const headers = await req.allHeaders()
      expect(headers.cookie).toBeUndefined()
      expect(headers.referer).toBeUndefined()
      return route.fulfill({ contentType: 'text/html', body: '<h1>Task details</h1>' })
    }
    expect(u.origin).toBe('https://dsui.test')
    if (u.pathname === '/api/session')
      return route.fulfill({
        json: {
          user: 'sample',
          admin: false,
          mode: 'live',
          url: 'https://fixture.test',
          apis: [],
          apps: [
            {
              id: 'Tools',
              title: 'Reports',
              launch: 'tool.Reports',
              url: 'https://fixture.test/webman/3rdparty/Tools/report.html',
            },
            {
              id: 'Tools:tool.Docs',
              title: 'Documentation',
              launch: 'tool.Docs',
              url: 'https://fixture.test:8443/docs',
            },
          ],
        },
      })
    if (u.pathname.startsWith('/api/'))
      return route.fulfill({ json: demo[u.pathname.slice(5) as keyof typeof demo] || {} })
    return route.fulfill({ path: 'dist' + (u.pathname === '/' ? '/index.html' : u.pathname) })
  })
  await page
    .context()
    .addCookies([{ name: 'dsui', value: 'fixture-session', url: 'https://dsui.test', httpOnly: true }])
  await page.goto('https://dsui.test/#apps')
  await expect(page.getByRole('button', { name: 'View here' })).toHaveCount(1)
  await expect(page.getByRole('link', { name: 'Open site' }).last()).toHaveAttribute(
    'href',
    'https://fixture.test:8443/docs',
  )
  expect(visits).toHaveLength(0)
  await click(page, 'View here')
  await expect(page.frameLocator('iframe').getByRole('heading')).toHaveText('Task details')
  expect(visits).toEqual(['/webman/3rdparty/Tools/report.html'])
  await expect(page.locator('iframe')).toHaveAttribute(
    'sandbox',
    /^allow-forms allow-scripts allow-same-origin allow-downloads$/,
  )
  await click(page, '← All applications')
  await expect(page.locator('iframe')).toHaveCount(0)
})

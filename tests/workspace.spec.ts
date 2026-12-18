import { test, expect, type Page } from '@playwright/test'
import { demo } from '../src/demo.ts'
test.use({
  launchOptions: { executablePath: process.env.CHROMIUM_PATH, args: ['--disable-gpu'] },
  serviceWorkers: 'block',
  viewport: { width: 1630, height: 955 },
})

const site = 'https://dsui.test'
async function serve(
  page: Page,
  mode: 'demo' | 'login' | 'live' = 'demo',
  handle?: (op: string, body: any) => Promise<{ json: any; status?: number } | void>,
) {
  await page.route('**/*', async (r) => {
    const url = new URL(r.request().url())
    expect(url.origin).toBe(site)
    if (!url.pathname.startsWith('/api/'))
      return r.fulfill({ path: 'dist' + (url.pathname === '/' ? '/index.html' : url.pathname) })
    const op = url.pathname.slice(5)
    const custom = await handle?.(op, r.request().postDataJSON())
    if (custom) return r.fulfill(custom)
    if (op === 'session')
      return r.fulfill({
        json: { mode, admin: true, url: 'https://nas.example.test', user: 'alex', apis: [] },
      })
    return r.fulfill({ json: demo[op as keyof typeof demo] || {} })
  })
}

test('login challenges open a separate code form, allow retry and clear the password on back', async ({
  page,
}) => {
  let last: any
  await serve(page, 'login', async (op, body) => {
    if (op !== 'login') return
    last = body
    return body.otp === '123456'
      ? { json: { user: 'alex', url: 'https://nas.example.test', mode: 'live', admin: true, apis: [] } }
      : { status: 400, json: { error: 'DSM challenge', code: body.otp ? 404 : 403 } }
  })
  await page.goto(site)
  const code = page.getByLabel('Verification code')
  await expect(code).toHaveCount(0)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('example-not-a-password')
  const sign = page.getByRole('button', { name: 'Sign in', exact: true })
  await sign.click()
  await expect(code).toBeFocused()
  await expect(page.locator('input[type=password]')).toHaveCount(0)
  await page.getByRole('button', { name: 'Back to sign in' }).click()
  await expect(page.getByLabel('Password')).toHaveValue('')
  await page.getByLabel('Password').fill('example-not-a-password')
  await sign.click()
  await code.fill('999999')
  await code.press('Enter')
  await expect(page.getByRole('alert')).toContainText('not accepted')
  await code.fill('123 456')
  await code.press('Enter')
  await expect(page.locator('.stoneHome')).toBeVisible()
  expect(last).toEqual({ user: 'alex', password: 'example-not-a-password', otp: '123456' })
  expect(
    await page.evaluate(() => JSON.stringify(localStorage) + JSON.stringify(sessionStorage) + location.href),
  ).not.toContain('example-not-a-password')
})
test('files and account lists fill the working area, with a single folder highlight', async ({ page }) => {
  await serve(page)
  for (const path of ['users', 'users/groups', 'activity', 'shares', 'files/%2FMedia']) {
    await page.goto(site + '/#' + path)
    const rows = page.locator('main .listRows')
    await expect(rows).toBeVisible()
    const bounds = await rows.boundingBox()
    const aside = await page.locator('aside').boundingBox()
    expect(bounds!.x).toBeCloseTo(aside!.width, 0)
    expect(bounds!.x + bounds!.width).toBeCloseTo(1630, 0)
    expect(bounds!.y + bounds!.height).toBeCloseTo(955, 0)
  }
  await expect(page.locator('main h1')).toHaveCount(0)
  const link = page.locator('.fmTree a[aria-current=page]')
  await expect(link).toHaveText('Media')
  await expect(link).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(link.locator('..')).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(27, 28, 26)')
})
test('account actions open at the trigger, and dialog scrims do not blur', async ({ page }) => {
  await serve(page)
  await page.goto(site)
  const trigger = page.getByRole('button', { name: /Account menu for/ })
  await trigger.click()
  const menu = page.getByRole('menu', { name: 'Account', exact: true })
  await expect(menu).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect((await menu.boundingBox())!.x).toBeLessThan(75)
  await menu.getByRole('menuitem', { name: 'Keyboard shortcuts' }).click()
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible()
  await expect(page.locator('.backdrop')).toHaveCSS('backdrop-filter', 'none')
  await page.keyboard.press('Escape')
  await trigger.click()
  await menu.getByRole('menuitem', { name: 'Preferences' }).click()
  await expect(page).toHaveURL(/#preferences$/)
})
test('first load uses placeholders and refresh leaves the last user list visible', async ({ page }) => {
  let resume!: () => void
  let reads = 0
  await serve(page, 'live', async (op) => {
    if (op !== 'users') return
    reads++
    await new Promise<void>((resolve) => {
      resume = resolve
    })
    return { json: demo.users }
  })
  await page.goto(site + '/#users')
  await expect(page.locator('.accountPanel .skeleton')).toBeVisible()
  await expect.poll(() => reads).toBe(1)
  resume()
  await expect(page.locator('.adminItem').first()).toBeVisible()
  await page.getByRole('button', { name: 'Refresh', exact: true }).click()
  await expect.poll(() => reads).toBe(2)
  await expect(page.locator('.accountPanel .skeleton')).toHaveCount(0)
  await expect(page.locator('.adminItem').first()).toBeVisible()
  resume()
})

test('mobile Docker actions retain confirmation and logs, and the drive name opens health', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await serve(page)
  await page.goto(site + '/#monitor/docker')
  const more = page
    .locator('.containerRow')
    .first()
    .getByRole('button', { name: /Actions for/ })
  await more.click()
  await page.getByRole('menuitem', { name: 'Logs' }).click()
  await expect(page.getByRole('dialog')).toContainText('Health check passed')
  await page.keyboard.press('Escape')
  await more.click()
  await page.getByRole('menuitem', { name: 'Restart' }).click()
  await expect(page.getByRole('dialog')).toContainText('temporarily interrupted')
  await page.getByRole('button', { name: 'Cancel' }).click()
  await page.goto(site + '/#storage')
  await page
    .locator('.driveRow')
    .first()
    .getByRole('button', { name: /Drive 1/ })
    .click()
  await expect(page.getByRole('dialog')).toContainText('S.M.A.R.T.')
})

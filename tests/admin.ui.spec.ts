import { test, expect, type Page } from '@playwright/test'

test.use({
  launchOptions: { executablePath: process.env.CHROMIUM_PATH, args: ['--disable-gpu'] },
  serviceWorkers: 'block',
})

async function open(page: Page, hash: string, user = 'alex') {
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    expect(url.origin).toBe('https://dsui.test')
    if (url.pathname === '/api/session')
      return route.fulfill({ json: { mode: 'demo', user, admin: true, url: '' } })
    expect(url.pathname).not.toMatch(/^\/api\//)
    return route.fulfill({ path: 'dist' + (url.pathname === '/' ? '/index.html' : url.pathname) })
  })
  await page.goto('https://dsui.test/#' + hash)
}

const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click()

test('a mixed-case login hides its own disable and administrator removal actions', async ({ page }) => {
  await open(page, 'users', 'Alex')
  const me = page.locator('.adminItem').filter({ hasText: 'alex' })
  await expect(me.getByRole('button', { name: 'Edit alex' })).toBeVisible()
  await expect(me.getByRole('button', { name: 'Disable' })).toHaveCount(0)
  await page.getByRole('tab', { name: 'Groups' }).click()
  await page
    .locator('.adminItem')
    .filter({ hasText: 'administrators' })
    .getByRole('button', { name: 'Members' })
    .click()
  const row = page.getByRole('dialog').locator('.row').filter({ hasText: 'alex' })
  await expect(row).toContainText('Member')
  await expect(row.getByRole('button', { name: 'Remove' })).toHaveCount(0)
})

test('edit a power schedule and confirm before applying', async ({ page }) => {
  await open(page, 'control/powerSchedule')
  await press(page, 'Add schedule')
  await page.getByLabel('NAS local time').fill('08:45')
  await press(page, 'Review changes')
  await expect(page.locator('.adminEdit')).toContainText('08:45')
  await press(page, 'Apply changes')
  await expect(page.locator('.adminTable')).toContainText('08:45')
  await press(page, 'Remove Start up · 08:45')
  await press(page, 'Remove')
  await expect(page.locator('.adminTable')).not.toContainText('08:45')
})

test('mobile share access edits stay on their selected share', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 780 })
  await open(page, 'shares')
  await page
    .locator('.adminItem')
    .filter({ hasText: 'Media' })
    .getByRole('button', { name: 'Actions for Media' })
    .click()
  await page.getByRole('menuitem', { name: 'Permissions' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Edit jamie' }).click()
  await dialog.getByRole('combobox', { name: 'Direct access' }).click()
  await page.getByRole('option', { name: 'Deny' }).click()
  await press(page, 'Review changes')
  await press(page, 'Apply changes')
  await expect(dialog.locator('.row').filter({ hasText: 'jamie' })).toContainText('Deny')
  await page.getByRole('tab', { name: 'User quotas' }).click()
  await dialog.getByRole('button', { name: 'Edit jamie' }).click()
  await dialog.getByRole('spinbutton').fill('2048')
  await press(page, 'Review changes')
  await press(page, 'Apply changes')
  await expect(dialog).toContainText('2048 MiB')
  await page.getByRole('tab', { name: 'NFS rules' }).click()
  await press(page, 'Add rule')
  await dialog.getByLabel('Client hostname, IP or subnet').fill('192.0.2.5')
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  await press(page, 'Review changes')
  await press(page, 'Apply changes')
  await expect(dialog.locator('.adminTable')).toContainText('192.0.2.5')
})

test('password mismatch blocks confirmation and matching passwords stay out of the review', async ({
  page,
}) => {
  await open(page, 'users')
  await press(page, 'Edit jamie')
  const dialog = page.getByRole('dialog')
  await press(page, 'Password')
  await dialog.getByLabel('New password', { exact: true }).fill('not-a-real-password')
  await dialog.getByLabel('Confirm new password').fill('mismatch')
  await press(page, 'Review changes')
  await expect(dialog.getByRole('alert')).toContainText('do not match')
  await dialog.getByLabel('Confirm new password').fill('not-a-real-password')
  await press(page, 'Review changes')
  await expect(dialog).not.toContainText('not-a-real-password')
  await press(page, 'Change password')
  await expect(dialog.getByRole('button', { name: 'Password', exact: true })).toBeVisible()
})

test('group editing, typed removal, and cancel leave other accounts intact', async ({ page }) => {
  await open(page, 'users/groups')
  await press(page, 'Edit editors')
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Description').fill('Design team')
  await press(page, 'Review changes')
  await press(page, 'Apply changes')
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('.adminItem').filter({ hasText: 'editors' })).toContainText('Design team')
  await press(page, 'Edit editors')
  await expect(dialog.getByLabel('Description')).toHaveValue('Design team')
  await press(page, 'Remove editors')
  await expect(dialog.getByRole('button', { name: 'Remove', exact: true })).toBeDisabled()
  await press(page, 'Cancel')
  await expect(dialog.getByLabel('Description')).toBeVisible()
  await press(page, 'Remove editors')
  await dialog.getByLabel('Type editors to confirm').fill('editors')
  await press(page, 'Remove')
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Edit editors' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Edit administrators' })).toBeVisible()
})

test('a secondary VLAN and a bond are editable while the primary interface is protected', async ({
  page,
}) => {
  await open(page, 'control/ethernet')
  await expect(page.locator('.adminTable').getByText('Read only')).toHaveCount(1)
  await page
    .locator('.adminTable')
    .getByRole('button', { name: /Edit LAN 2/ })
    .click()
  await page.getByLabel(/VLAN ID/).fill('44')
  await press(page, 'Review changes')
  await press(page, 'Apply changes')
  await expect(page.locator('.adminTable')).toContainText('VLAN 44')
  await page.goto('https://dsui.test/#control/bonds')
  await press(page, 'Create bond')
  await press(page, 'LAN 3')
  await press(page, 'LAN 4')
  await press(page, 'Review changes')
  await press(page, 'Apply changes')
  await expect(page.locator('.adminTable')).toContainText('Bond 1')
})

test('a shared folder ACL grants only explicitly selected permissions', async ({ page }) => {
  await open(page, 'shares')
  await press(page, 'Edit Media')
  await page.getByRole('tab', { name: 'Windows ACL' }).click()
  await press(page, 'Add entry')
  await page.getByLabel('Account name').fill('jamie')
  await page.getByRole('switch', { name: 'Create files and write data' }).click()
  await press(page, 'Review changes')
  await expect(page.locator('.adminEdit')).toContainText('Create files and write data')
  await press(page, 'Apply changes')
  await expect(page.locator('.adminTable .row').filter({ hasText: 'jamie' })).toContainText(
    'Create files and write data',
  )
})

test('shared folder creation keeps location, visibility and recycle settings when reopened', async ({
  page,
}) => {
  await open(page, 'shares')
  await press(page, 'Create folder')
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name', { exact: true }).fill('Homelab')
  await expect(dialog.getByRole('combobox', { name: 'Volume' })).toContainText('Volume 1 · Btrfs')
  const admin = dialog.getByRole('switch', { name: 'Restrict recycle bin to administrators' })
  const bin = dialog.getByRole('switch', { name: 'Recycle bin', exact: true })
  const hide = dialog.getByRole('switch', { name: 'Hide in network browsing' })
  const unreadable = dialog.getByRole('switch', { name: /Hide files and subfolders/ })
  await expect(admin).toBeChecked()
  await bin.click()
  await expect(admin).toHaveCount(0)
  await bin.click()
  await admin.click()
  await hide.click()
  await unreadable.click()
  await press(page, 'Create shared folder')
  await expect(dialog).toHaveCount(0)
  await press(page, 'Edit Homelab')
  await expect(hide).toBeChecked()
  await expect(unreadable).toBeChecked()
  await expect(dialog.getByRole('switch', { name: /Only administrators/ })).not.toBeChecked()
})

import AxeBuilder from '@axe-core/playwright'
import { settled } from './settled'
import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { activate, APP, unlock } from './licence'

// The dev server has the Figma members; the production build starts empty.
const DEV = 'http://localhost:5184'
const rows = (page: Page) => page.locator('.ui-member')

test.beforeEach(async ({ page }) => {
  await page.goto(`${DEV}/members`)
  await expect(rows(page).first()).toBeVisible()
})

const chip = (page: Page, name: string) => page.locator('.ui-chip', { hasText: name })

test('home shows the day, a board of statuses and the three most urgent members', async ({ page }) => {
  await page.goto(DEV)
  await expect(page.getByRole('heading', { level: 1, name: 'الرئيسية' })).toBeVisible()
  await expect(page.getByText('حضور اليوم: 1')).toBeVisible()
  await expect(page.locator('.tile')).toHaveText(['4 نشط', '2 ينتهي قريبًا', '2 منتهٍ'])
  await expect(rows(page).locator('.ui-row-name')).toHaveText([/كريم/, /لينة/, /سمير/])
  // More members, wider tile.
  const width = async (status: string) => (await page.locator(`.tile[data-status=${status}]`).boundingBox())!.width
  expect(await width('active')).toBeGreaterThan(await width('endsSoon'))
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(800)

  await page.getByRole('button', { name: 'حضور لينة حمدي' }).click()
  await expect(page.locator('.ui-toast')).toContainText('لينة حمدي')
  await expect(page.getByText('حضور اليوم: 2')).toBeVisible()
})

test('a tile opens its filter, the search opens ready to type, and back returns home', async ({ page }) => {
  await page.goto(DEV)
  await page.locator('.tile', { hasText: 'منتهٍ' }).click()
  await expect(chip(page, 'منتهٍ')).toHaveAttribute('aria-pressed', 'true')
  await expect(rows(page)).toHaveCount(2)
  await page.getByRole('button', { name: 'رجوع' }).click()
  await page.getByRole('link', { name: 'من وصل الآن؟' }).click()
  await expect(page.getByRole('searchbox')).toBeFocused()
  await page.keyboard.type('أحمد')
  await expect(rows(page)).toHaveCount(1)
  // One step back goes home, however much was typed.
  await page.getByRole('button', { name: 'رجوع' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'الرئيسية' })).toBeVisible()
})

test('the ring of a tapped row grows into the session card, and back is an ordinary page change', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const nav = () => page.evaluate(() => document.documentElement.dataset.nav)
  const growing = () => page.evaluate(() => document.getAnimations().some((a) => (a.effect as KeyframeEffect).pseudoElement === '::view-transition-group(session-card)'))
  await rows(page).first().locator('.ui-row-info').click()
  await expect.poll(growing, { intervals: [10] }).toBe(true)
  await expect(page.locator('.member-card')).toBeVisible()
  expect(await nav()).toBe('grow')
  await expect.poll(growing).toBe(false)
  await page.getByRole('button', { name: 'رجوع' }).click()
  await expect(rows(page)).toHaveCount(8)
  expect(await nav()).toBe('back')

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await rows(page).first().locator('.ui-row-info').click()
  await expect(page.locator('.member-card')).toBeVisible()
  expect(await nav()).toBe('forward')
  expect(errors).toEqual([])
})

test('a recorded visit shows a check until the undo bar leaves', async ({ page }) => {
  await page.addInitScript(() => Object.assign(window, { buzz: 0 }) && (navigator.vibrate = () => !!++(window as unknown as { buzz: number }).buzz))
  await page.clock.install()
  await page.goto(`${DEV}/members`)
  const row = rows(page).filter({ hasText: 'أحمد بن علي' })
  await row.getByRole('button', { name: /^حضور/ }).click()
  await expect(row.locator('.ui-came')).toBeVisible()
  await expect(row.locator('.ui-ring')).toHaveText('6')
  expect(await page.evaluate(() => (window as unknown as { buzz: number }).buzz)).toBe(1)
  await page.clock.runFor(6500)
  await expect(row.locator('.ui-came')).toHaveCount(0)
  await expect(row).toContainText('حضر اليوم')
})

test('the members who need a renewal come first, and the filters carry the counts', async ({ page }) => {
  await expect(page.locator('.ui-chip')).toHaveText(['الكل 8', 'ينتهي قريبًا 2', 'منتهٍ 2', 'نشط 4'])
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['تحتاج متابعة', 'بقية الأعضاء'])
  await expect(rows(page).locator('.ui-row-name')).toHaveText([/كريم/, /لينة/, /سمير/, /وليد/, /أحمد/, /ياسين/, /نادية/, /محمد شريف/])
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(800)
  await expect(page.getByRole('button', { name: '+ إضافة عضو' })).toBeInViewport()
})

test('a filter shows one flat list and survives opening a member', async ({ page }) => {
  await chip(page, 'منتهٍ').click()
  await expect(rows(page)).toHaveCount(2)
  await expect(page.getByRole('heading', { level: 2 })).toHaveCount(0)
  await rows(page).first().locator('.ui-row-info').click()
  await page.getByRole('button', { name: 'رجوع' }).click()
  await expect(chip(page, 'منتهٍ')).toHaveAttribute('aria-pressed', 'true')
  await expect(rows(page)).toHaveCount(2)
})

test('searching narrows the list, counts it, and can be cleared', async ({ page }) => {
  const search = page.getByRole('searchbox', { name: 'ابحث بالاسم' })
  await search.fill('أحمد')
  await expect(rows(page)).toHaveCount(1)
  await expect(page.getByText('نتيجة واحدة')).toBeVisible()
  await search.fill('زيد')
  await expect(page.getByRole('heading', { name: 'لم يُعثر على أعضاء' })).toBeVisible()
  await expect(page.getByText('لا نتائج تطابق «زيد».')).toBeVisible()
  await page.getByRole('button', { name: 'مسح البحث' }).click()
  await expect(rows(page)).toHaveCount(8)
})

test('the list scrolls while the add button stays at the bottom', async ({ page }) => {
  await rows(page).last().scrollIntoViewIfNeeded()
  await expect(rows(page).last()).toBeInViewport()
  await expect(page.getByRole('button', { name: '+ إضافة عضو' })).toBeInViewport()
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(800)
})

test('many members to follow up stay folded, so the others are near', async ({ page }) => {
  // Eight more expired members, through the app's own backup file.
  await page.goto(`${DEV}/prices`)
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'تصدير نسخة' }).click()
  const backup = JSON.parse(readFileSync(await (await download).path(), 'utf8'))
  const old = JSON.stringify(backup.members.find((m: { name: string }) => m.name === 'سمير لعماري'))
  for (let i = 0; i < 8; i++) backup.members.push(JSON.parse(old.replaceAll('dev-seed-4', `extra-${i}`)))
  await page.locator('input[type=file]').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) })
  await page.getByRole('button', { name: 'استبدال' }).click()
  await expect(page.getByText('تم الاستيراد')).toBeVisible()
  await page.goto(`${DEV}/members`)
  await expect(rows(page)).toHaveCount(5 + 4)
  await page.getByRole('button', { name: 'عرض الكل (12)' }).click()
  await expect(rows(page)).toHaveCount(16)
})

for (const mode of ['light', 'dark']) {
  test(`the members screen has no axe violations or console errors in ${mode}`, async ({ page }) => {
    const errors: string[] = []
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
    page.on('pageerror', (e) => errors.push(e.message))
    await page.evaluate((m) => localStorage.setItem('theme', m), mode)
    // Contrast is judged once the screen has finished appearing.
    const scan = async () => {
      await settled(page)
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
    }
    await page.reload()
    await expect(rows(page).first()).toBeVisible()
    await scan()
    await page.goto(DEV)
    await expect(page.locator('.tile').first()).toBeVisible()
    await scan()
    await page.goto(`${DEV}/members`)
    await page.getByRole('searchbox').fill('زيد')
    await scan()
    expect(errors).toEqual([])
  })
}

test('with no members the list explains what to do', async ({ page }) => {
  await activate(page)
  await page.goto(APP)
  await unlock(page)
  await expect(page.getByRole('heading', { name: 'لا يوجد أعضاء بعد' })).toBeVisible()
  await expect(page.getByRole('searchbox')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '+ إضافة عضو' })).toBeVisible()
})

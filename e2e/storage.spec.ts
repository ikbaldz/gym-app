import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { activate, APP, unlock } from './licence'

// Every test gets its own empty database.
test.beforeEach(({ page }) => activate(page))

const rows = (page: Page) => page.locator('.ui-row')

async function addMember(page: Page, name: string) {
  await page.goto(`${APP}/members`)
  await unlock(page)
  await page.getByRole('button', { name: '+ إضافة عضو' }).click()
  await page.getByLabel('الاسم الكامل').fill(name)
  await page.getByRole('button', { name: 'حفظ', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'تمت إضافة العضو' })).toBeVisible()
}

async function exportFile(page: Page) {
  await page.goto(`${APP}/prices`)
  await unlock(page)
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'تصدير نسخة' }).click()
  const file = await download
  expect(file.suggestedFilename()).toMatch(/^gym-backup-\d{4}-\d{2}-\d{2}\.json$/)
  return readFileSync(await file.path(), 'utf8')
}

const pick = (page: Page, text: string) =>
  page.locator('input[type=file]').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(text) })

test('a member is still there after a reload', async ({ page }) => {
  await addMember(page, 'رشيد بلقاسم')
  await page.goto(`${APP}/members`)
  await unlock(page)
  await page.reload()
  await unlock(page)
  await expect(rows(page)).toHaveText([/رشيد بلقاسم.*باقٍ 12 حصة/])
})

test('importing replaces everything, only after confirming', async ({ page }) => {
  await addMember(page, 'رشيد بلقاسم')
  const backup = await exportFile(page)
  await addMember(page, 'أحمد بن علي')

  await page.goto(`${APP}/prices`)
  await unlock(page)
  await pick(page, backup)
  const sheet = page.getByRole('dialog', { name: 'استبدال البيانات؟' })
  await expect(sheet).toContainText('الأعضاء في الملف: 1')
  await sheet.getByRole('button', { name: 'إلغاء' }).click()
  await page.goto(`${APP}/members`)
  await unlock(page)
  await expect(rows(page)).toHaveCount(2)

  await page.goto(`${APP}/prices`)
  await unlock(page)
  await pick(page, backup)
  await sheet.getByRole('button', { name: 'استبدال' }).click()
  await expect(page.getByText('تم الاستيراد')).toBeVisible()
  await page.goto(`${APP}/members`)
  await unlock(page)
  await expect(rows(page)).toHaveText([/رشيد بلقاسم/])
})

test('a broken file is refused with a message and changes nothing', async ({ page }) => {
  await addMember(page, 'رشيد بلقاسم')
  await page.goto(`${APP}/prices`)
  await unlock(page)
  await pick(page, '{"app":"gym-app","version":1}')
  await expect(page.getByText('هذا الملف ليس نسخة احتياطية صالحة.')).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.goto(`${APP}/members`)
  await unlock(page)
  await expect(rows(page)).toHaveCount(1)
})

for (const mode of ['light', 'dark']) {
  test(`the prices screen has no axe violations in ${mode}`, async ({ page }, info) => {
    await page.addInitScript((m) => localStorage.setItem('theme', m), mode)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto(APP)
    await unlock(page)
    await page.getByRole('button', { name: 'الإعدادات' }).click()
    await expect(page.getByLabel('سعر 12 حصة (دج)')).toHaveValue('2400')
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
    await page.screenshot({ path: info.outputPath(`prices-${mode}.png`) })
  })
}

test('exporting records the day of the last backup', async ({ page }) => {
  await page.getByRole('button', { name: 'الإعدادات' }).click()
  const last = page.getByTestId('last-backup')
  await expect(last).toHaveText('لم تُحفظ أي نسخة بعد.')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'تصدير نسخة' }).click()
  await download
  await expect(last).toContainText('آخر نسخة:')
})

test('a long list comes fifty at a time, and search still finds anyone', async ({ page }) => {
  const at = Date.UTC(2026, 0, 1)
  const members = Array.from({ length: 60 }, (_, i) => ({ id: `m${i}`, name: `عضو رقم ${i + 1}`, phone: '', ledger: { payments: [{ id: `m${i}`, seq: 1, plan: 'pack12', price: 200, discount: 0, amount: 2400, day: 20454, at, deletedAt: null }], visits: [] } }))
  await page.goto(`${APP}/prices`)
  await unlock(page)
  await pick(page, JSON.stringify({ app: 'gym-app', version: 1, sessionPrice: 200, members }))
  await page.getByRole('dialog').getByRole('button', { name: 'استبدال' }).click()
  await expect(page.getByText('تم الاستيراد')).toBeVisible()
  await page.goto(`${APP}/members`)
  await unlock(page)
  await expect(rows(page)).toHaveCount(50)
  await page.getByRole('searchbox').fill('عضو رقم 60')
  await expect(rows(page)).toHaveCount(1)
  await page.getByRole('searchbox').fill('')
  await page.getByRole('button', { name: 'عرض المزيد' }).click()
  await expect(rows(page)).toHaveCount(60)
})

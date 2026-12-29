import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { activate, APP, unlock } from './licence'

// The members live in memory, so after saving only in-app navigation keeps them.
const DEV = 'http://localhost:5184'
const name = (page: Page) => page.getByLabel('الاسم الكامل')
const save = (page: Page) => page.getByRole('button', { name: 'حفظ', exact: true })
const summary = (page: Page) => page.getByTestId('summary').locator('.ui-summary-row')
const added = (page: Page) => page.getByRole('heading', { name: 'تمت إضافة العضو' })

// A person takes longer than this to press a button that just appeared; anything faster is taken for a double tap.
const pause = (page: Page) => page.waitForTimeout(550)

async function open(page: Page) {
  await page.goto(`${DEV}/members`)
  await page.getByRole('button', { name: '+ إضافة عضو' }).click()
  await expect(summary(page).first()).toBeVisible()
  await pause(page)
}

async function countAfterReturning(page: Page) {
  await page.getByRole('button', { name: 'رجوع' }).click()
  await expect(page.locator('.ui-row').first()).toBeVisible()
  return page.locator('.ui-row').count()
}

test('the summary follows the plan and the discount', async ({ page }) => {
  await open(page)
  await expect(summary(page)).toHaveText([/المبلغ.*2,400 دج/, /الحصص.*12، بلا انتهاء/])
  await page.getByRole('radio', { name: '50%' }).check()
  await expect(summary(page)).toHaveText([/المجموع.*2,400 دج/, /خصم.*50%.*1,200 دج/, /المبلغ.*1,200 دج/, /الحصص/])
  await page.getByRole('radio', { name: '16 حصة' }).check()
  await expect(summary(page)).toHaveText([/المجموع.*3,200 دج/, /خصم.*1,600 دج/, /المبلغ.*1,600 دج/, /الحصص.*16، بلا انتهاء/])
})

test('saving adds one member, even on a double tap', async ({ page }) => {
  await open(page)
  await name(page).fill('  رشيد   بلقاسم ')
  await save(page).dblclick()
  await expect(added(page)).toBeVisible()
  await expect(page.getByText('رشيد بلقاسم · 12 حصة')).toBeVisible()
  await expect(page.getByText(/دُفع.*2,400 دج/)).toBeVisible()
  expect(await countAfterReturning(page)).toBe(9)
  await expect(page.locator('.ui-row', { hasText: 'رشيد بلقاسم' })).toContainText('باقٍ 12 حصة')
})

test('a name is required', async ({ page }) => {
  await open(page)
  await name(page).fill('   ')
  await save(page).click()
  await expect(page.getByText('أدخل الاسم للمتابعة')).toBeVisible()
  await expect(added(page)).toBeHidden()
  await name(page).fill('ر')
  await expect(page.getByText('أدخل الاسم للمتابعة')).toBeHidden()
})

test('a name already registered warns, and can still be added', async ({ page }) => {
  await open(page)
  await name(page).fill('أحمد  بن علي')
  await save(page).click()
  await expect(page.getByText('يوجد عضو باسم')).toBeVisible()
  await expect(save(page)).toBeDisabled()
  await expect(added(page)).toBeHidden()
  await page.getByRole('button', { name: 'أضِف على أي حال' }).click()
  await expect(added(page)).toBeVisible()
  expect(await countAfterReturning(page)).toBe(9)
})

test('a free registration is saved only after confirming', async ({ page }) => {
  await open(page)
  await name(page).fill('رشيد بلقاسم')
  await page.getByRole('radio', { name: '100%' }).check()
  await expect(summary(page).nth(2)).toContainText('مجاني')
  await save(page).click()
  const confirm = page.getByRole('dialog', { name: 'تسجيل كمجاني؟' })
  await pause(page)
  await confirm.getByRole('button', { name: 'إلغاء' }).click()
  await expect(added(page)).toBeHidden()
  await pause(page)
  await save(page).click()
  await pause(page)
  await confirm.getByRole('button', { name: 'تأكيد المجاني' }).click()
  await expect(added(page)).toBeVisible()
  await expect(page.getByText(/^.?مجاني ·/)).toBeVisible()
  expect(await countAfterReturning(page)).toBe(9)
})

test('a free duplicate is asked both things, in turn', async ({ page }) => {
  await open(page)
  await name(page).fill('أحمد بن علي')
  await page.getByRole('radio', { name: '100%' }).check()
  await save(page).click()
  await page.getByRole('button', { name: 'أضِف على أي حال' }).click()
  await expect(added(page)).toBeHidden()
  await pause(page)
  await page.getByRole('button', { name: 'تأكيد المجاني' }).click()
  await expect(added(page)).toBeVisible()
})

test('a double tap on Save leaves the free confirmation open', async ({ page }) => {
  await open(page)
  await name(page).fill('رشيد بلقاسم')
  await page.getByRole('radio', { name: '100%' }).check()
  await save(page).dblclick()
  await expect(page.getByRole('dialog', { name: 'تسجيل كمجاني؟' })).toBeVisible()
  await expect(added(page)).toBeHidden()
})

test('changing the price after a duplicate warning shows the new amount before saving', async ({ page }) => {
  await open(page)
  await name(page).fill('أحمد بن علي')
  await page.getByRole('radio', { name: '50%' }).check()
  await save(page).click()
  await page.getByRole('radio', { name: 'بدون' }).check()
  await expect(summary(page).first()).toContainText('2,400 دج')
  await expect(page.getByRole('button', { name: 'أضِف على أي حال' })).toBeHidden()
})

test('returning after saving leaves one Members screen in history', async ({ page }) => {
  await page.goto(`${DEV}/members`)
  await page.getByRole('button', { name: '+ إضافة عضو' }).click()
  await name(page).fill('رشيد بلقاسم')
  await save(page).click()
  await page.getByRole('button', { name: 'رجوع' }).click()
  await expect(page.locator('.ui-row')).toHaveCount(9)
  // Nothing of the form is left to go back to.
  expect(await page.evaluate(() => window.history.state.idx)).toBe(0)
})

test('cancel leaves without adding anyone', async ({ page }) => {
  await open(page)
  await name(page).fill('رشيد بلقاسم')
  await page.getByRole('button', { name: 'إلغاء' }).click()
  await expect(page.locator('.ui-row')).toHaveCount(8)
})

test('the first member of an empty app', async ({ page }) => {
  await activate(page)
  await page.goto(`${APP}/members`)
  await unlock(page)
  await page.getByRole('button', { name: '+ إضافة عضو' }).click()
  await name(page).fill('رشيد بلقاسم')
  await page.getByRole('radio', { name: '16 حصة' }).check()
  await save(page).click()
  await expect(added(page)).toBeVisible()
  await page.getByRole('button', { name: 'رجوع' }).click()
  await expect(page.locator('.ui-row')).toHaveText([/رشيد بلقاسم.*باقٍ 16 حصة/])
})

for (const mode of ['light', 'dark']) {
  test(`add member has no axe violations or console errors in ${mode}`, async ({ page }, info) => {
    const errors: string[] = []
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
    page.on('pageerror', (e) => errors.push(e.message))
    await page.addInitScript((m) => localStorage.setItem('theme', m), mode)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await open(page)
    const scan = async (shot: string) => {
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
      await page.screenshot({ path: info.outputPath(`${shot}-${mode}.png`) })
    }
    await page.getByRole('radio', { name: '50%' }).check()
    await scan('form')
    await name(page).fill('أحمد بن علي')
    await save(page).click()
    await scan('duplicate')
    await page.getByRole('button', { name: 'أضِف على أي حال' }).click()
    await expect(added(page)).toBeVisible()
    await scan('saved')
    expect(errors).toEqual([])
  })
}

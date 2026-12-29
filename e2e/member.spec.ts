import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { settled } from './settled'

const DEV = 'http://localhost:5184'
const card = (page: Page) => page.locator('.member-card')
async function expectStats(page: Page, attended: string, remaining: string) {
  await expect(card(page)).toHaveAttribute('data-attended', attended)
  await expect(card(page)).toHaveAttribute('data-remaining', remaining)
}
const price = (page: Page) => page.getByLabel('سعر 12 حصة (دج)')
const savePrice = (page: Page) => page.getByRole('button', { name: 'حفظ الأسعار' })

/** Edit and delete live in the menu beside the name. */
async function fromMenu(page: Page, item: string) {
  await page.getByRole('button', { name: 'خيارات العضو' }).click()
  await page.getByRole('button', { name: item }).click()
}

async function openMember(page: Page, name: string) {
  await page.goto(`${DEV}/members`)
  await page.locator('.ui-row', { hasText: name }).click()
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
  await settled(page)
}

test('a pack member shows the card, the counts and the payments', async ({ page }) => {
  await openMember(page, 'لينة حمدي')
  await expect(card(page)).toHaveAttribute('data-status', 'endsSoon')
  await expect(card(page)).toContainText('حصص متبقية')
  await expect(page.getByRole('img', { name: 'استُعملت 10 من 12 حصة' })).toBeVisible()
  await expectStats(page, '10', '2')
  await expect(page.locator('.member-stat dd')).toHaveText('10')
  await expect(page.getByTestId('payment-row')).toHaveText([/12 حصة.*2,400 دج/])
  await expect(page.getByText('لا يوجد رقم هاتف')).toBeVisible()
  await expect(page.getByRole('button', { name: 'تسجيل حضور' })).toBeEnabled()
  await page.getByRole('button', { name: 'رجوع' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'الأعضاء' })).toBeVisible()
})

test('the attendance log folds each older month into one line', async ({ page }) => {
  await page.clock.install()
  await openMember(page, 'أحمد بن علي')
  await expect(page.locator('.month')).toHaveCount(1)
  // 40 days on is always another month.
  await page.clock.fastForward(40 * 24 * 3_600_000)
  await page.getByRole('button', { name: 'تسجيل حضور' }).click()
  const months = page.locator('.month')
  await expect(months).toHaveCount(2)
  await expect(months.first().getByTestId('visit-row')).toBeVisible()
  await expect(months.last().locator('summary')).toContainText('5 حصص')
  await expect(months.last().getByTestId('visit-row').first()).toBeHidden()
  await months.last().locator('summary').click()
  await expect(months.last().getByTestId('visit-row')).toHaveCount(5)
  await expect(months.last().getByTestId('visit-row').first()).toBeVisible()
})

test('a member who already came today is offered a second visit', async ({ page }) => {
  await openMember(page, 'ياسين عمراني')
  await expect(page.getByRole('img', { name: 'استُعملت 1 من 16 حصة' })).toBeVisible()
  const again = page.getByRole('button', { name: 'تسجيل حصة أخرى' })
  await expect(again).toBeEnabled()
  await expect(again).toBeInViewport({ ratio: 1 })
})

test('a page left open overnight stops saying today', async ({ page }) => {
  await page.clock.install()
  await openMember(page, 'ياسين عمراني')
  await expect(page.getByRole('button', { name: 'تسجيل حصة أخرى' })).toBeVisible()
  await page.clock.fastForward('24:00:00')
  await expect(page.getByRole('button', { name: 'تسجيل حضور', exact: true })).toBeEnabled()
})

test('a failed edit keeps what was typed', async ({ page }) => {
  await openMember(page, 'أحمد بن علي')
  await fromMenu(page, 'تعديل البيانات')
  const sheet = page.getByRole('dialog', { name: 'تعديل البيانات' })
  await sheet.getByLabel('الاسم الكامل').fill('أحمد بن يوسف')
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = () => {
      throw new Error('Simulated full storage')
    }
  })
  await sheet.getByRole('button', { name: 'حفظ', exact: true }).click()
  await expect(sheet.getByRole('alert')).toHaveText('تعذّر الحفظ. حاول مرة أخرى.')
  await expect(sheet.getByLabel('الاسم الكامل')).toHaveValue('أحمد بن يوسف')
})

test('looking at the duplicate keeps the half-filled form', async ({ page }) => {
  await page.goto(`${DEV}/members`)
  await page.getByRole('button', { name: '+ إضافة عضو' }).click()
  await page.getByLabel('الاسم الكامل').fill('أحمد بن علي')
  await page.getByLabel('رقم الهاتف (اختياري)').fill('0555')
  await page.getByRole('radio', { name: '50%' }).check()
  await page.getByRole('button', { name: 'حفظ', exact: true }).click()
  await page.getByRole('button', { name: 'عرض أحمد بن علي' }).click()
  await page.getByRole('button', { name: 'رجوع' }).click()
  await expect(page.getByLabel('الاسم الكامل')).toHaveValue('أحمد بن علي')
  await expect(page.getByLabel('رقم الهاتف (اختياري)')).toHaveValue('0555')
  await expect(page.getByRole('radio', { name: '50%' })).toBeChecked()
})

test('name and phone can be edited and are kept', async ({ page }) => {
  await openMember(page, 'أحمد بن علي')
  await fromMenu(page, 'تعديل البيانات')
  const sheet = page.getByRole('dialog', { name: 'تعديل البيانات' })
  await sheet.getByLabel('الاسم الكامل').fill(' ')
  await sheet.getByRole('button', { name: 'حفظ', exact: true }).click()
  await expect(sheet.getByText('أدخل الاسم للمتابعة')).toBeVisible()
  await sheet.getByLabel('الاسم الكامل').fill('أحمد بن يوسف')
  await sheet.getByLabel('رقم الهاتف (اختياري)').fill('0555 11 22 33')
  await sheet.getByRole('button', { name: 'حفظ', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'أحمد بن يوسف' })).toBeVisible()
  await page.reload()
  await expect(page.getByText('0555 11 22 33')).toBeVisible()
})

test('a new price applies to new members only', async ({ page }) => {
  await page.goto(`${DEV}/prices`)
  await expect(price(page)).toHaveValue('2400')
  await expect(page.getByLabel('سعر 16 حصة (دج)')).toHaveValue('3200')
  await expect(page.getByLabel('سعر الحصة الواحدة (دج)')).toHaveValue('200')
  await expect(savePrice(page)).toBeDisabled()
  await price(page).fill('0')
  await expect(page.getByText('أدخل مبلغًا صحيحًا')).toBeVisible()
  await expect(savePrice(page)).toBeDisabled()
  await price(page).fill('٤٠٠٠')
  await savePrice(page).click()
  await expect(page.getByText('تم حفظ الأسعار')).toBeVisible()
  await page.reload()
  await expect(price(page)).toHaveValue('4000')
  await expect(page.getByLabel('سعر 16 حصة (دج)')).toHaveValue('3200')

  await openMember(page, 'أحمد بن علي')
  await expect(page.getByTestId('payment-row')).toHaveText([/2,400 دج/])
  await page.goto(`${DEV}/add`)
  await expect(page.getByTestId('summary')).toContainText('4,000 دج')
})

test('the saved screen and the duplicate warning open the member', async ({ page }) => {
  await page.goto(`${DEV}/members`)
  await page.getByRole('button', { name: '+ إضافة عضو' }).click()
  await page.getByLabel('الاسم الكامل').fill('أحمد بن علي')
  await page.getByRole('button', { name: 'حفظ', exact: true }).click()
  await page.getByRole('button', { name: 'عرض أحمد بن علي' }).click()
  await expectStats(page, '5', '7')
  await page.getByRole('button', { name: 'رجوع' }).click()
  await page.getByLabel('الاسم الكامل').fill('رشيد بلقاسم')
  await page.getByRole('button', { name: 'حفظ', exact: true }).click()
  await page.getByRole('button', { name: 'عرض العضو' }).click()
  await expectStats(page, '0', '12')
  await page.getByRole('button', { name: 'رجوع' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'الأعضاء' })).toBeVisible()
})

for (const mode of ['light', 'dark']) {
  test(`member and prices have no axe violations or console errors in ${mode}`, async ({ page }, info) => {
    const errors: string[] = []
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
    page.on('pageerror', (e) => errors.push(e.message))
    await page.addInitScript((m) => localStorage.setItem('theme', m), mode)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const scan = async (shot: string) => {
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
      await page.screenshot({ path: info.outputPath(`${shot}-${mode}.png`) })
    }
    for (const [shot, name] of [['soon', 'لينة حمدي'], ['active', 'أحمد بن علي'], ['expired', 'سمير لعماري'], ['today', 'ياسين عمراني']] as const) {
      await openMember(page, name)
      await scan(shot)
    }
    await page.goto(`${DEV}/prices`)
    await price(page).fill('350')
    await savePrice(page).click()
    await expect(page.getByText('تم حفظ الأسعار')).toBeVisible()
    await scan('prices')
    expect(errors).toEqual([])
  })
}

test('deleting a member asks first, and then they are gone for good', async ({ page }, info) => {
  await openMember(page, 'أحمد بن علي')
  const dialog = page.getByRole('dialog', { name: 'حذف أحمد بن علي؟' })
  await fromMenu(page, 'حذف العضو')
  // The dialog fades in, and a half-shown button fails the contrast check.
  await dialog.evaluate((d) => Promise.all(d.getAnimations({ subtree: true }).map((a) => a.finished)))
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
  await page.screenshot({ path: info.outputPath('delete-member.png') })
  await dialog.getByRole('button', { name: 'إلغاء' }).click()
  await expect(dialog).toHaveCount(0)
  await fromMenu(page, 'حذف العضو')
  await dialog.getByRole('button', { name: 'حذف', exact: true }).click()
  await expect(page).toHaveURL(`${DEV}/members`)
  await expect(page.getByText('أحمد بن علي')).toHaveCount(0)
  await page.reload()
  await expect(page.locator('.ui-row').first()).toBeVisible()
  await expect(page.getByText('أحمد بن علي')).toHaveCount(0)
})

import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { settled } from './settled'

const DEV = 'http://localhost:5184'
const card = (page: Page) => page.locator('.member-card')
async function expectStats(page: Page, attended: string, remaining: string) {
  await expect(card(page)).toHaveAttribute('data-attended', attended)
  await expect(card(page)).toHaveAttribute('data-remaining', remaining)
}
const rows = (page: Page) => page.getByTestId('payment-row')
const visits = (page: Page) => page.getByTestId('visit-row')
const sheet = (page: Page) => page.getByRole('dialog', { name: /^تجديد/ })
const dialog = (page: Page) => page.getByRole('dialog', { name: 'حذف الدفعة؟' })
const bar = (page: Page) => page.locator('.ui-toast')
const options = (page: Page) => page.getByText('خصم أو خطة أخرى').click()

async function openMember(page: Page, name: string) {
  await page.goto(`${DEV}/members`)
  await page.locator('.ui-row', { hasText: name }).click()
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
  await settled(page)
}

/** Pays only. */
async function pay(page: Page, choose: string[] = []) {
  await page.getByRole('button', { name: /^(دفعة جديدة|تجديد)$/ }).click()
  if (choose.length) await options(page)
  for (const name of choose) await sheet(page).getByRole('radio', { name }).check()
  await sheet(page).getByRole('button', { name: 'دفع فقط' }).click()
}

async function askToDelete(page: Page, index = 0) {
  await rows(page).nth(index).click()
  await expect(dialog(page)).toBeVisible()
}

const breakStorage = (page: Page) =>
  page.evaluate(() => {
    IDBObjectStore.prototype.put = () => {
      throw new Error('Simulated full storage')
    }
  })

test('a renewal adds 12 sessions behind the card, and can be undone', async ({ page }) => {
  await openMember(page, 'أحمد بن علي')
  await page.getByRole('button', { name: 'دفعة جديدة' }).click()
  await expect(sheet(page).getByText('تُضاف إلى الرصيد. الحصص الحالية: 7')).toBeVisible()
  await options(page)
  await sheet(page).getByRole('radio', { name: '50%' }).check()
  await expect(sheet(page).getByTestId('amount')).toHaveText(/12 حصة، خصم .*50%.*1,200 دج/)
  await sheet(page).getByRole('button', { name: 'دفع فقط' }).click()
  await expect(bar(page)).toHaveText(/أحمد بن علي.*دُفع .*1,200 دج · باقٍ 19 حصة/)
  await expectStats(page, '5', '19')
  await expect(card(page)).toContainText('+12 حصة في الرصيد')
  await expect(page.getByRole('img', { name: 'استُعملت 5 من 12 حصة' })).toBeVisible()
  await page.reload()
  await expectStats(page, '5', '19')
  await expect(rows(page)).toHaveCount(2)
  await expect(rows(page).first()).toContainText('خصم')
  await pay(page)
  await expectStats(page, '5', '31')
  await bar(page).getByRole('button', { name: 'تراجع' }).click()
  await expectStats(page, '5', '19')
  await expect(rows(page)).toHaveCount(2)
})

test('deleting a payment takes the bar that offered to undo it away', async ({ page }) => {
  await openMember(page, 'أحمد بن علي')
  await pay(page)
  await expect(rows(page)).toHaveCount(2)
  await askToDelete(page)
  await dialog(page).getByRole('button', { name: 'حذف' }).click()
  await expect(rows(page)).toHaveCount(1)
  await expect(bar(page)).toHaveCount(0)
})

test('another plan closes the current one; deleting that payment brings it back', async ({ page }) => {
  await openMember(page, 'أحمد بن علي')
  await page.getByRole('button', { name: 'دفعة جديدة' }).click()
  await options(page)
  await sheet(page).getByRole('radio', { name: '16 حصة' }).check()
  await expect(sheet(page).getByText('ستُغلق الخطة الحالية. الحصص غير المستخدمة: 7')).toBeVisible()
  await sheet(page).getByRole('button', { name: 'دفع وتسجيل الحضور' }).click()
  await expect(card(page)).toHaveAttribute('data-remaining', '15')
  await expect(page.getByTestId('past-plan')).toContainText('غير مستخدمة: 7')
  await expect(visits(page)).toHaveCount(6)

  await askToDelete(page)
  await dialog(page).getByRole('button', { name: 'حذف' }).click()
  await expect(rows(page)).toHaveCount(1)
  await expect(card(page)).toHaveAttribute('data-status', 'active')
  await expectStats(page, '6', '6')
  await expect(page.getByTestId('past-plan')).toHaveCount(0)
  // The visit made with the deleted payment stays, and is now taken from the plan that came back.
  await expect(visits(page)).toHaveCount(6)
  await page.reload()
  await expectStats(page, '6', '6')
})

test('deleting the only payment keeps the attendance and creates no debt', async ({ page }) => {
  await openMember(page, 'أحمد بن علي')
  await askToDelete(page)
  await dialog(page).getByRole('button', { name: 'إلغاء' }).click()
  await expect(rows(page)).toHaveCount(1)
  await askToDelete(page)
  await dialog(page).getByRole('button', { name: 'حذف' }).click()
  await expect(card(page)).toContainText('غير مشترك')
  await expectStats(page, '5', '0')
  await expect(visits(page)).toHaveCount(5)
  await pay(page)
  await expect(bar(page)).toContainText('باقٍ 12 حصة')
})

test('a failed payment or delete says so and changes nothing on screen', async ({ page }) => {
  await openMember(page, 'أحمد بن علي')
  await breakStorage(page)
  await pay(page)
  await expect(sheet(page).getByRole('alert')).toHaveText('تعذّر الحفظ. حاول مرة أخرى.')
  await openMember(page, 'لينة حمدي')
  await askToDelete(page)
  await breakStorage(page)
  await dialog(page).getByRole('button', { name: 'حذف' }).click()
  await expect(page.getByRole('alert')).toHaveText('تعذّر الحفظ. حاول مرة أخرى.')
  await expect(rows(page)).toHaveCount(1)
})

test('the attendance log lists every visit, newest first', async ({ page }) => {
  await openMember(page, 'ياسين عمراني')
  await expect(visits(page)).toHaveCount(1)
  await expect(visits(page)).toHaveText(/^.?\d\d\/\d\d\/\d{4}.*09:00$/)
  await page.getByRole('button', { name: 'تسجيل حصة أخرى' }).click()
  await expect(visits(page)).toHaveCount(2)
  await expect(visits(page).last()).toContainText('09:00')
})

for (const mode of ['light', 'dark']) {
  test(`payment screens have no axe violations or console errors in ${mode}`, async ({ page }, info) => {
    const errors: string[] = []
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
    page.on('pageerror', (e) => errors.push(e.message))
    await page.addInitScript((m) => localStorage.setItem('theme', m), mode)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const scan = async (shot: string) => {
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
      await page.screenshot({ path: info.outputPath(`${shot}-${mode}.png`) })
    }
    await openMember(page, 'أحمد بن علي')
    await page.getByRole('button', { name: 'دفعة جديدة' }).click()
    await options(page)
    await sheet(page).getByRole('radio', { name: '16 حصة' }).check()
    await scan('sheet')
    await sheet(page).getByRole('button', { name: 'دفع وتسجيل الحضور' }).click()
    await expect(bar(page)).toBeVisible()
    await scan('payment-recorded')
      await visits(page).last().scrollIntoViewIfNeeded()
    await scan('attendance')
    await askToDelete(page)
    await scan('delete')
    expect(errors).toEqual([])
  })
}

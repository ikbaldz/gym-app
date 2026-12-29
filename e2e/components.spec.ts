import AxeBuilder from '@axe-core/playwright'
import { settled } from './settled'
import { expect, test, type Page } from '@playwright/test'

// Behaviour of the P4 components, on the dev-only kit. The log records what a component emits.
const log = (page: Page) => page.getByTestId('log')

test.beforeEach(async ({ page }) => {
  await page.goto('http://localhost:5184/kit')
  await page.evaluate(() => document.fonts.ready)
})

test('control sizes and radii match DESIGN.md', async ({ page }) => {
  const save = page.getByRole('button', { name: 'حفظ', exact: true }).first()
  await expect(save).toHaveCSS('block-size', '56px')
  await expect(save).toHaveCSS('border-radius', '999px')
  await expect(save).toHaveCSS('font-weight', '300')
  await expect(page.getByLabel('الاسم الكامل').first()).toHaveCSS('block-size', '56px')
  await expect(page.locator('.ui-row').first()).toHaveCSS('block-size', '77px')
  await expect(page.locator('.ui-badge[data-status="endsSoon"]').first()).toHaveCSS('background-color', 'rgb(240, 95, 42)')
})

test('a disabled or loading button cannot be pressed', async ({ page }) => {
  await expect(page.getByTestId('disabled-button')).toBeDisabled()
  const loading = page.getByTestId('loading-button')
  await expect(loading).toBeDisabled()
  await expect(loading).toHaveAttribute('aria-busy', 'true')
})

test('the price field keeps digits and reports a bad value', async ({ page }) => {
  const price = page.getByLabel('سعر الحصة')
  await price.fill('٢٥٠')
  await expect(price).toHaveValue('250')
  await expect(price).not.toHaveAttribute('aria-invalid', 'true')
  await price.fill('0')
  await expect(price).toHaveAttribute('aria-invalid', 'true')
  await expect(page.getByText('أدخل مبلغًا صحيحًا')).toBeVisible()
})

test('payment sheet: the amount follows plan and discount, and confirms once', async ({ page }) => {
  await page.getByRole('button', { name: 'فتح ورقة الدفع' }).click()
  const sheet = page.getByRole('dialog', { name: /^تجديد/ })
  await expect(sheet.getByTestId('amount')).toContainText('2,400 دج')
  await page.getByText('خصم أو خطة أخرى').click()
  await sheet.getByRole('radio', { name: '50%' }).check()
  await expect(sheet.getByTestId('amount')).toContainText('1,200 دج')
  await sheet.getByRole('radio', { name: '16 حصة' }).check()
  await expect(sheet.getByTestId('amount')).toContainText('1,600 دج')
  await expect(sheet.getByText('ستُغلق الخطة الحالية')).toBeVisible()
  await sheet.getByRole('button', { name: 'دفع وتسجيل الحضور' }).dblclick()
  await expect(sheet).toBeHidden()
  await expect(log(page)).toHaveText('pay:pack16:50:true')
})

test('a free payment is saved only after the second confirmation', async ({ page }) => {
  await page.getByRole('button', { name: 'فتح ورقة الدفع' }).click()
  const sheet = page.getByRole('dialog', { name: /^تجديد/ })
  await page.getByText('خصم أو خطة أخرى').click()
  await sheet.getByRole('radio', { name: '100%' }).check()
  await expect(sheet.getByTestId('amount')).toContainText('مجاني')
  await sheet.getByRole('button', { name: 'دفع وتسجيل الحضور' }).click()
  const confirm = page.getByRole('dialog', { name: 'تسجيل كمجاني؟' })
  await expect(confirm).toBeVisible()
  await expect(log(page)).toHaveText('')

  await confirm.getByRole('button', { name: 'إلغاء' }).click()
  await expect(confirm).toBeHidden()
  await expect(sheet).toBeVisible()
  await expect(log(page)).toHaveText('')

  await sheet.getByRole('button', { name: 'دفع وتسجيل الحضور' }).click()
  await page.getByRole('button', { name: 'تأكيد المجاني' }).click()
  await expect(sheet).toBeHidden()
  await expect(log(page)).toHaveText('pay:pack12:100:true')
})

test('Escape closes a sheet without saving', async ({ page }) => {
  await page.getByRole('button', { name: 'فتح ورقة الدفع' }).click()
  const sheet = page.getByRole('dialog', { name: /^تجديد/ })
  await expect(sheet).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(sheet).toBeHidden()
  await expect(log(page)).toHaveText('')
})

test('a member row offers one action by state, and its name opens the member', async ({ page }) => {
  await page.getByRole('button', { name: 'حضور أحمد بن علي' }).click()
  await page.getByRole('button', { name: 'تجديد سمير لعماري' }).click()
  await page.getByRole('button', { name: /^سمير لعماري/ }).click()
  await expect(log(page)).toHaveText('in:a renew:c open:c')
  await expect(page.locator('.ui-row-done')).toHaveCount(2)
})

const row = (page: Page) => page.getByTestId('payment-row')
const dialog = (page: Page) => page.getByRole('dialog', { name: 'حذف الدفعة؟' })

test('a payment shows that it can be deleted, and a tap asks first', async ({ page }) => {
  await expect(row(page)).toContainText('حذف')
  await row(page).click()
  await dialog(page).getByRole('button', { name: 'إلغاء' }).click()
  await expect(log(page)).toHaveText('')
  await row(page).click()
  await dialog(page).getByRole('button', { name: 'حذف' }).click()
  await expect(log(page)).toHaveText('delete:p1')
})

async function swipe(page: Page, dx: number) {
  await row(page).scrollIntoViewIfNeeded()
  const box = (await row(page).boundingBox())!
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx, y, { steps: 8 })
}

test('a swipe moves the row with the finger and, far enough, asks to delete', async ({ page }) => {
  // Measured once the row has come in.
  await row(page).waitFor()
  await settled(page)
  for (const dx of [140, -140]) {
    const before = (await row(page).boundingBox())!.x
    await swipe(page, dx)
    expect((await row(page).boundingBox())!.x - before).toBeCloseTo(dx, 0)
    await expect(page.locator('.ui-swipe-back')).toBeVisible()
    await page.mouse.up()
    await dialog(page).getByRole('button', { name: 'إلغاء' }).click()
    await expect.poll(async () => (await row(page).boundingBox())!.x).toBeCloseTo(before, 0)
  }
  await swipe(page, 40)
  await page.mouse.up()
  await expect(dialog(page)).toBeHidden()
  await expect(log(page)).toHaveText('')
})

test('the keyboard can reach payment deletion', async ({ page }) => {
  await row(page).focus()
  await page.keyboard.press('Enter')
  await expect(dialog(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog(page)).toBeHidden()
  await expect(log(page)).toHaveText('')
})

test('every button and field in the kit is at least 48px high to touch', async ({ page }) => {
  const small = await page.locator('button:visible, input:visible:not([type=radio])').evaluateAll((els) =>
    els
      .map((el) => {
        const after = parseFloat(getComputedStyle(el, '::after').height) || 0
        return { name: el.textContent || el.getAttribute('aria-label'), h: Math.max(el.getBoundingClientRect().height, after) }
      })
      .filter((e) => e.h < 48),
  )
  expect(small).toEqual([])
})

test('a long name wraps instead of being cut off', async ({ page }) => {
  const name = page.locator('.ui-row-name', { hasText: 'محمد شريف' })
  expect(await name.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  expect((await name.boundingBox())!.height).toBeGreaterThan(40)
})

for (const mode of ['light', 'dark']) {
  test(`open sheets and the delete dialog have no axe violations in ${mode}`, async ({ page }) => {
    await page.addInitScript((m) => localStorage.setItem('theme', m), mode)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.reload()
    const scan = async () => expect((await new AxeBuilder({ page }).include('dialog[open]').analyze()).violations).toEqual([])
    await page.getByRole('button', { name: 'فتح ورقة الدفع' }).click()
    await scan()
    await page.getByText('خصم أو خطة أخرى').click()
    await page.getByRole('radio', { name: '100%' }).check()
    await page.getByRole('button', { name: 'دفع وتسجيل الحضور' }).click()
    await scan()
    await page.reload()
    await row(page).press('Enter')
    await scan()
  })
}

// Real touch events, so the browser itself decides what is a scroll.
test.describe('touch', () => {
  test.use({ hasTouch: true })

  async function drag(page: Page, dx: number, dy: number) {
    await row(page).scrollIntoViewIfNeeded()
    const box = (await row(page).boundingBox())!
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
    const cdp = await page.context().newCDPSession(page)
    const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', px?: number, py?: number) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: px === undefined ? [] : [{ x: px, y: py! }] })
    await send('touchStart', x, y)
    for (let i = 1; i <= 10; i++) await send('touchMove', x + (dx * i) / 10, y + (dy * i) / 10)
    await send('touchEnd')
    await cdp.detach()
  }

  test('a finger scrolls up past a payment without asking, and swipes it aside to delete', async ({ page }) => {
    await drag(page, 20, -200)
    await expect(dialog(page)).toBeHidden()
    await drag(page, 140, 0)
    await expect(dialog(page)).toBeVisible()
  })
})

test('a failed save can be tried again', async ({ page }) => {
  await page.getByRole('button', { name: 'فتح ورقة دفع تفشل أولًا' }).click()
  const sheet = page.getByRole('dialog', { name: /^تجديد/ })
  await sheet.getByRole('button', { name: 'دفع وتسجيل الحضور' }).click()
  await expect(log(page)).toHaveText('save-failed')
  await sheet.getByRole('button', { name: 'دفع وتسجيل الحضور' }).click()
  await expect(sheet).toBeHidden()
  await expect(log(page)).toHaveText('save-failed pay:pack12:0:true')
})

test('the phone number reads left to right', async ({ page }) => {
  await expect(page.getByLabel('رقم الهاتف (اختياري)')).toHaveCSS('direction', 'ltr')
})

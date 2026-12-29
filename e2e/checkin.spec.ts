import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { settled } from './settled'

const DEV = 'http://localhost:5184'
const card = (page: Page) => page.locator('.member-card')
async function expectStats(page: Page, attended: string, remaining: string) {
  await expect(card(page)).toHaveAttribute('data-attended', attended)
  await expect(card(page)).toHaveAttribute('data-remaining', remaining)
}
const row = (page: Page, name: string) => page.locator('.ui-member', { hasText: name })
const come = (page: Page, name: string) => page.getByRole('button', { name: `حضور ${name}` })
const renew = (page: Page, name: string) => page.getByRole('button', { name: `تجديد ${name}` })
const checkIn = (page: Page) => page.getByRole('button', { name: 'تسجيل حضور' })
const again = (page: Page) => page.getByRole('button', { name: 'تسجيل حصة أخرى' })
const bar = (page: Page) => page.locator('.ui-toast')
const undo = (page: Page) => bar(page).getByRole('button', { name: 'تراجع' })
const sheet = (page: Page, name: string) => page.getByRole('dialog', { name: `تجديد ${name}` })
const payAndCheckIn = (page: Page) => page.getByRole('button', { name: 'دفع وتسجيل الحضور' })
// A person takes longer than this between two buttons that share a place; anything faster is taken for a double tap.
const pause = (page: Page) => page.waitForTimeout(550)
const FAILED = 'تعذّر الحفظ. حاول مرة أخرى.'

async function openMember(page: Page, name: string) {
  await page.goto(`${DEV}/members`)
  await row(page, name).locator('.ui-row-info').click()
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
  await settled(page)
}

const breakStorage = (page: Page) =>
  page.evaluate(() => {
    IDBObjectStore.prototype.put = () => {
      throw new Error('Simulated full storage')
    }
  })

test('one tap in the list checks a member in, clears the search, and undo gives the session back', async ({ page }) => {
  await page.goto(`${DEV}/members`)
  await page.getByRole('searchbox').fill('أحمد')
  await come(page, 'أحمد بن علي').click()
  await expect(bar(page)).toContainText('أحمد بن علي')
  await expect(bar(page)).toContainText('سُجّل الحضور · باقٍ 6 حصص')
  await expect(page.getByRole('searchbox')).toHaveValue('')
  await expect(page.locator('.ui-member')).toHaveCount(8)
  // A second visit that day is only offered on the member's own page.
  await expect(row(page, 'أحمد بن علي')).toContainText('حضر اليوم')
  await expect(come(page, 'أحمد بن علي')).toHaveCount(0)
  await page.reload()
  await expect(row(page, 'أحمد بن علي')).toContainText('باقٍ 6 حصص')

  await come(page, 'لينة حمدي').click()
  await undo(page).click()
  await expect(bar(page)).toHaveCount(0)
  await expect(come(page, 'لينة حمدي')).toBeVisible()
  await page.reload()
  await expect(row(page, 'لينة حمدي')).toContainText('باقٍ حصتان')
  await expect(row(page, 'أحمد بن علي')).toContainText('باقٍ 6 حصص')
})

test('the bar leaves after six seconds, and the visit stays', async ({ page }) => {
  await page.clock.install()
  await page.goto(`${DEV}/members`)
  await come(page, 'أحمد بن علي').click()
  await expect(bar(page)).toBeVisible()
  await page.clock.runFor(5000)
  await expect(bar(page)).toBeVisible()
  await page.clock.runFor(1500)
  await expect(bar(page)).toHaveCount(0)
  await expect(row(page, 'أحمد بن علي')).toContainText('حضر اليوم')
})

test('the member page stamps the card and allows a second visit that day', async ({ page }) => {
  await openMember(page, 'أحمد بن علي')
  await expect(page.getByRole('img', { name: 'استُعملت 5 من 12 حصة' })).toBeVisible()
  await checkIn(page).click()
  await expectStats(page, '6', '6')
  await expect(page.locator('.stamps [data-used=true]')).toHaveCount(6)
  await pause(page)
  await again(page).click()
  await expectStats(page, '7', '5')
  // Only the most recent of the two is undone.
  await undo(page).click()
  await expectStats(page, '6', '6')
  await page.reload()
  await expectStats(page, '6', '6')
})

test('the last session ends the plan and turns the button into a renewal', async ({ page }) => {
  await page.goto(`${DEV}/members`)
  await come(page, 'كريم منصور').click()
  await expect(bar(page)).toContainText('انتهت الحصص')
  await pause(page)
  await renew(page, 'كريم منصور').click()
  // They already came today, so there is only the payment to take.
  await expect(payAndCheckIn(page)).toHaveCount(0)
  await sheet(page, 'كريم منصور').getByRole('button', { name: 'دفع فقط' }).click()
  await expect(row(page, 'كريم منصور')).toContainText('باقٍ 12 حصة')
  await expect(row(page, 'كريم منصور')).toContainText('حضر اليوم')
})

test('a double tap records one visit and does not undo it', async ({ page }) => {
  await page.goto(`${DEV}/members`)
  // The rows are still waiting their turn to come in: a tap now could miss.
  await come(page, 'أحمد بن علي').waitFor()
  await settled(page)
  await come(page, 'أحمد بن علي').dblclick()
  await expect(bar(page)).toBeVisible()
  // The last session: the renewal that takes the button's place is not opened by the second tap.
  await come(page, 'كريم منصور').dblclick()
  await expect(renew(page, 'كريم منصور')).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await openMember(page, 'أحمد بن علي')
  await expectStats(page, '6', '6')
  await openMember(page, 'نادية بوضياف')
  await checkIn(page).dblclick()
  await expect(again(page)).toBeVisible()
  await page.waitForTimeout(600)
  await expectStats(page, '9', '3')
})

// Two quick taps on a phone may arrive as separate clicks a few pixels apart, not as a double click.
test('a second tap on the same spot does not press what appeared under it', async ({ page }) => {
  await openMember(page, 'أحمد بن علي')
  const box = (await checkIn(page).boundingBox())!
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
  await page.mouse.click(x, y)
  await again(page).waitFor()
  await page.mouse.click(x + 10, y)
  await page.waitForTimeout(600)
  await expectStats(page, '6', '6')
})

test('a second quick tap on the second-visit button does not take a third session', async ({ page }) => {
  await openMember(page, 'أحمد بن علي')
  await checkIn(page).click()
  await pause(page)
  const box = (await again(page).boundingBox())!
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
  await page.mouse.click(x, y)
  // The first visit is saved before the second tap, so only the button can stop it.
  await expectStats(page, '7', '5')
  await page.mouse.click(x, y)
  await page.waitForTimeout(600)
  await expectStats(page, '7', '5')
})

test('a renewal and its visit are saved together and undone together', async ({ page }) => {
  await page.goto(`${DEV}/members`)
  await renew(page, 'سمير لعماري').click()
  await expect(sheet(page, 'سمير لعماري').getByTestId('amount')).toHaveText(/12 حصة.*2,400 دج/)
  await payAndCheckIn(page).click()
  await expect(bar(page)).toContainText(/دُفع .*2,400 دج · سُجّل الحضور · باقٍ 11 حصة/)
  await undo(page).click()
  await expect(renew(page, 'سمير لعماري')).toBeVisible()
  await openMember(page, 'سمير لعماري')
  await expectStats(page, '12', '0')
  await expect(page.getByTestId('payment-row')).toHaveCount(1)
})

test('a used-up 16 pack renews as 16, and can pay with or without attending', async ({ page }) => {
  await page.goto(`${DEV}/members`)
  await renew(page, 'وليد طالب').click()
  // The last plan is ready.
  await expect(sheet(page, 'وليد طالب').getByTestId('amount')).toHaveText(/16 حصة.*3,200 دج/)
  await expect(page.getByRole('button', { name: 'دفع فقط' })).toBeVisible()
  await payAndCheckIn(page).click()
  await expect(row(page, 'وليد طالب')).toContainText('حضر اليوم')
  await openMember(page, 'وليد طالب')
  await expectStats(page, '17', '15')
  await expect(page.getByRole('img', { name: 'استُعملت 1 من 16 حصة' })).toBeVisible()
  await expect(page.locator('.stamps > span')).toHaveCount(16)
  await expect(page.getByRole('button', { name: 'تسجيل حصة أخرى' })).toBeEnabled()
})

test('a free renewal is confirmed first', async ({ page }) => {
  await page.goto(`${DEV}/members`)
  await renew(page, 'سمير لعماري').click()
  await page.getByText('خصم أو خطة أخرى').click()
  await page.getByRole('radio', { name: '100%' }).check()
  await payAndCheckIn(page).click()
  await expect(bar(page)).toHaveCount(0)
  await pause(page)
  await page.getByRole('dialog', { name: 'تسجيل كمجاني؟' }).getByRole('button', { name: 'تأكيد المجاني' }).click()
  await expect(bar(page)).toContainText('مجاني · سُجّل الحضور · باقٍ 11 حصة')
})

test('a payment being saved cannot be cancelled, so its failure is seen', async ({ page }) => {
  await openMember(page, 'سمير لعماري')
  await page.getByRole('button', { name: 'تجديد' }).click()
  await sheet(page, 'سمير لعماري').waitFor()
  await breakStorage(page)
  await sheet(page, 'سمير لعماري').evaluate(async (dialog: HTMLDialogElement) => {
    const module = '/src/back.ts'
    const { closeTopDialog } = await import(module)
    const buttons = [...dialog.querySelectorAll<HTMLButtonElement>('.ui-stack button')]
    buttons[0]!.click()
    buttons.at(-1)!.click()
    closeTopDialog()
  })
  await expect(sheet(page, 'سمير لعماري').getByRole('alert')).toHaveText(FAILED)
  await pause(page)
  await sheet(page, 'سمير لعماري').getByRole('button', { name: 'إلغاء' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('the Android back button closes the sheet, not the screen', async ({ page }) => {
  await openMember(page, 'سمير لعماري')
  await page.getByRole('button', { name: 'تجديد' }).click()
  await page.getByText('خصم أو خطة أخرى').click()
  await page.getByRole('radio', { name: '100%' }).check()
  await payAndCheckIn(page).click()
  const back = () =>
    page.evaluate(async () => {
      const module = '/src/back.ts'
      return (await import(module)).closeTopDialog()
    })
  expect(await back()).toBe(true)
  await expect(page.getByRole('dialog', { name: 'تسجيل كمجاني؟' })).toHaveCount(0)
  await expect(sheet(page, 'سمير لعماري')).toBeVisible()
  expect(await back()).toBe(true)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(await back()).toBe(false)
  await expect(page.getByRole('heading', { level: 1, name: 'سمير لعماري' })).toBeVisible()
})

test('a failed check-in, payment or undo says so and can be tried again', async ({ page }) => {
  await page.goto(`${DEV}/members`)
  await come(page, 'أحمد بن علي').click()
  await expect(bar(page)).toBeVisible()
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = () => {
      IDBObjectStore.prototype.put = put
      throw new Error('Simulated full storage')
    }
  })
  await pause(page)
  await undo(page).click()
  await expect(page.getByRole('alert')).toHaveText(FAILED)
  await undo(page).click()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(come(page, 'أحمد بن علي')).toBeVisible()

  await breakStorage(page)
  await come(page, 'لينة حمدي').click()
  await expect(page.getByRole('alert')).toHaveText(FAILED)
  await expect(bar(page)).toHaveCount(0)
  await expect(row(page, 'لينة حمدي')).toContainText('باقٍ حصتان')
  await renew(page, 'سمير لعماري').click()
  await payAndCheckIn(page).click()
  await expect(sheet(page, 'سمير لعماري').getByRole('alert')).toHaveText(FAILED)
})

for (const mode of ['light', 'dark']) {
  test(`check-in screens have no axe violations or console errors in ${mode}`, async ({ page }, info) => {
    const errors: string[] = []
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
    page.on('pageerror', (e) => errors.push(e.message))
    await page.addInitScript((m) => localStorage.setItem('theme', m), mode)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const scan = async (shot: string) => {
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
      await page.screenshot({ path: info.outputPath(`${shot}-${mode}.png`) })
    }
    await page.goto(`${DEV}/members`)
    await come(page, 'أحمد بن علي').click()
    await expect(bar(page)).toBeVisible()
    await scan('checked-in')
    await renew(page, 'سمير لعماري').click()
    await sheet(page, 'سمير لعماري').waitFor()
    await scan('renew')
    await page.getByText('خصم أو خطة أخرى').click()
    await scan('options')
    expect(errors).toEqual([])
  })
}

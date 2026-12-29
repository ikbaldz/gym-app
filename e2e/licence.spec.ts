import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { activate, APP, choosePin, keyFor, unlock } from './licence'
import { settled } from './settled'

test('nothing opens before activation, and a wrong key is refused', async ({ page }, info) => {
  await page.goto(APP)
  await expect(page.getByRole('heading', { name: 'تفعيل التطبيق' })).toBeVisible()
  await expect(page.getByRole('button', { name: '+ إضافة عضو' })).toHaveCount(0)
  const submit = page.getByRole('button', { name: 'تفعيل', exact: true })
  await expect(submit).toBeDisabled()
  await page.getByLabel('مفتاح التفعيل').fill(keyFor('AAAAA-AAAAA'))
  await submit.click()
  await expect(page.getByText('هذا المفتاح غير صالح لهذا الهاتف.')).toBeVisible()
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
  await page.screenshot({ path: info.outputPath('activate.png') })
  await page.reload()
  await expect(page.getByRole('heading', { name: 'تفعيل التطبيق' })).toBeVisible()
})

test('a key for this phone opens the app for good and names the gym', async ({ page }) => {
  await activate(page)
  await page.reload()
  await unlock(page)
  await expect(page.getByRole('heading', { level: 1, name: 'الرئيسية' })).toBeVisible()
  await page.goto(`${APP}/prices`)
  await unlock(page)
  await expect(page.getByText('هذه النسخة مرخّصة لـ نادي الأبطال')).toBeVisible()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'تصدير نسخة' }).click()
  expect(JSON.parse(readFileSync(await (await download).path(), 'utf8')).gym).toBe('نادي الأبطال')
})

const pinField = (page: Page) => page.getByLabel('رمز الدخول (PIN)')
const home = (page: Page) => page.getByRole('heading', { level: 1, name: 'الرئيسية' })

const hide = (page: Page, hidden: boolean) =>
  page.evaluate((h) => {
    Object.defineProperty(document, 'hidden', { value: h, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  }, hidden)
/** Into the background for this long. Needs page.clock. */
async function away(page: Page, ms: number) {
  await hide(page, true)
  await page.clock.fastForward(ms)
  await hide(page, false)
}

test('a wrong PIN is refused', async ({ page }, info) => {
  await page.clock.install()
  await activate(page)
  await away(page, 6 * 60_000)
  await pinField(page).fill('0000')
  await expect(page.getByText('رمز غير صحيح.')).toBeVisible()
  await expect(home(page)).toHaveCount(0)
  await settled(page)
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
  await page.screenshot({ path: info.outputPath('pin.png') })
  await pinField(page).fill('٤٨٢١')
  await expect(home(page)).toBeVisible()
})

test('the app locks after five minutes in the background, not sooner', async ({ page }) => {
  await page.clock.install()
  await activate(page)
  await away(page, 4 * 60_000)
  await away(page, 4 * 60_000)
  await expect(home(page)).toBeVisible()
  await away(page, 5 * 60_000 + 1000)
  await expect(pinField(page)).toBeVisible()
  // Leaving from the PIN screen must not open it.
  await hide(page, true)
  await page.reload()
  await expect(pinField(page)).toBeVisible()
})

test('closing and reopening within five minutes does not ask; later, or with the clock set back, it does', async ({ page }) => {
  await page.clock.install()
  await activate(page)
  await page.reload()
  await expect(home(page)).toBeVisible()
  // The mark an app closed this long ago would have left.
  const reopen = async (agoMs: number) => {
    await page.addInitScript((ago) => {
      if (sessionStorage.getItem('marked') !== String(ago)) localStorage.setItem('gym-left-at', String(Date.now() - ago))
      sessionStorage.setItem('marked', String(ago))
    }, agoMs)
    await page.reload()
  }
  await reopen(6 * 60_000)
  await expect(pinField(page)).toBeVisible()
  await pinField(page).fill('4821')
  await reopen(-60_000)
  await expect(pinField(page)).toBeVisible()
})

test('a forgotten PIN is replaced with the activation key of this phone only', async ({ page }) => {
  await page.goto(APP)
  const code = await page.getByTestId('install-code').innerText()
  await page.clock.install()
  await activate(page)
  await away(page, 6 * 60_000)
  await page.getByRole('button', { name: 'نسيت الرمز' }).click()
  await page.getByLabel('مفتاح التفعيل').fill(keyFor('AAAAA-AAAAA'))
  await page.getByRole('button', { name: 'متابعة' }).click()
  await expect(page.getByText('هذا المفتاح غير صالح لهذا الهاتف.')).toBeVisible()
  await page.getByLabel('مفتاح التفعيل').fill(keyFor(code))
  await page.getByRole('button', { name: 'متابعة' }).click()
  await choosePin(page)
  await expect(home(page)).toBeVisible()
})

import type { Page } from '@playwright/test'
import { createPrivateKey, sign } from 'node:crypto'

/** The production build, made for these tests with the public half of TEST_KEY. It starts empty and not activated. */
export const APP = 'http://localhost:4184'

// Only for these tests: the shipped app trusts another key.
export const TEST_KEY = { kty: 'OKP', crv: 'Ed25519', d: 'H4LGqfUYZTUS1FHTPqsixvhvgnhBnzB1NIZrisLuAWM', x: 'ADaYtefDIHyHHQhC2uhklnqFVFYkGZbvS-WqqbNaI58' }

export function keyFor(code: string, gym = 'نادي الأبطال') {
  const payload = Buffer.from(JSON.stringify(['gym-app-1', code.replace('-', ''), gym]))
  return `${payload.toString('base64url')}.${sign(null, payload, createPrivateKey({ key: TEST_KEY, format: 'jwk' })).toString('base64url')}`
}

export async function activate(page: Page) {
  await page.goto(APP)
  const code = await page.getByTestId('install-code').innerText()
  await page.getByLabel('مفتاح التفعيل').fill(keyFor(code))
  await page.getByRole('button', { name: 'تفعيل', exact: true }).click()
  await choosePin(page)
}

export const PIN = '4821'

export async function choosePin(page: Page) {
  await page.getByLabel('الرمز الجديد').fill(PIN)
  await page.getByLabel('أعد كتابة الرمز').fill(PIN)
  // Enter, not a click: the button lands under the last one, and the double-tap guard would drop a click this quick.
  await page.getByLabel('أعد كتابة الرمز').press('Enter')
  await page.getByRole('heading', { level: 1 }).filter({ hasNotText: 'رمز الدخول' }).waitFor()
}

/** After a reload or a new address: the app asks only when it was left for five minutes. */
export async function unlock(page: Page) {
  await page.getByRole('heading', { level: 1 }).first().waitFor()
  const pin = page.getByLabel('رمز الدخول (PIN)')
  if (await pin.isVisible()) await pin.fill(PIN)
  await page.getByRole('heading', { level: 1 }).filter({ hasNotText: 'رمز الدخول' }).waitFor()
}

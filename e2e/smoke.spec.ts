import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { activate, unlock } from './licence'
import { settled } from './settled'

test('the shell is RTL, switches theme and keeps it, with no console or axe errors', async ({ page }) => {
  const errors: string[] = []
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  page.on('pageerror', (e) => errors.push(e.message))
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor)

  await activate(page)
  await expect(page.getByRole('heading', { level: 1, name: 'الرئيسية' })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar')
  expect(await background()).toBe('rgb(255, 255, 255)')
  await settled(page)
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])

  await page.getByRole('button', { name: 'تبديل المظهر' }).click()
  expect(await background()).toBe('rgb(0, 0, 0)')
  await page.reload()
  await unlock(page)
  await expect(page.getByRole('heading', { level: 1, name: 'الرئيسية' })).toBeVisible()
  expect(await background()).toBe('rgb(0, 0, 0)')
  await settled(page)
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
  expect(errors).toEqual([])
})

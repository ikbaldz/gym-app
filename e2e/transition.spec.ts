import { expect, test } from '@playwright/test'

test('a change of screen pushes the old page out, and back pushes the other way', async ({ page }) => {
  await page.goto('http://localhost:5184/')
  await expect(page.locator('.tile').first()).toBeVisible()
  const running = () => page.evaluate(() => document.getAnimations().map((a) => (a as CSSAnimation).animationName).filter((n) => n?.startsWith('push-')).sort())
  await page.getByRole('button', { name: 'كل الأعضاء' }).click()
  await expect.poll(running).toEqual(['push-in-left', 'push-out-right'])
  await expect.poll(running).toEqual([])
  await page.getByRole('button', { name: 'رجوع' }).click()
  await expect.poll(running).toEqual(['push-in-right', 'push-out-left'])
  await expect(page.getByRole('heading', { level: 1, name: 'الرئيسية' })).toBeVisible()
})

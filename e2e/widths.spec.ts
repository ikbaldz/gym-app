import { expect, test } from '@playwright/test'

// Hardening: the phone sizes the design did not cover (320, 412) must not scroll sideways.
const DEV = 'http://localhost:5184'

for (const width of [320, 412]) {
  test(`no sideways scroll at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto(DEV)
    await expect(page.locator('.ui-row').first()).toBeVisible()
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    for (const path of ['/', '/members', '/prices', '/add']) {
      await page.goto(DEV + path)
      await page.getByRole('heading').first().waitFor()
      expect(await overflow(), path).toBeLessThanOrEqual(0)
    }
    await page.goto(DEV)
    await page.locator('.ui-row-info').first().click()
    await page.locator('.member-card').waitFor()
    expect(await overflow(), 'member page').toBeLessThanOrEqual(0)
  })
}

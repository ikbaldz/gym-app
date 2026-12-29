import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { settled } from './settled'

// The kit only exists on the dev server. Expected values are the Figma variables.
const MODES = {
  light: { 'color-bg': '255, 255, 255', 'color-surface': '244, 244, 246', 'color-text': '11, 11, 15', 'status-active': '11, 11, 15', 'color-primary': '198, 255, 51', 'status-expired': '255, 51, 0' },
  dark: { 'color-bg': '0, 0, 0', 'color-surface': '20, 20, 20', 'color-text': '255, 255, 255', 'status-active': '198, 255, 51', 'color-primary': '198, 255, 51', 'status-expired': '255, 51, 0' },
}

for (const [mode, tokens] of Object.entries(MODES)) {
  test(`kit tokens match Figma in ${mode}`, async ({ page }, info) => {
    await page.addInitScript((m) => localStorage.setItem('theme', m), mode)
    await page.goto('http://localhost:5184/kit')
    await page.evaluate(() => document.fonts.ready)
    for (const [token, rgb] of Object.entries(tokens)) {
      await expect(page.locator(`[data-token="${token}"]`)).toHaveCSS('background-color', `rgb(${rgb})`)
    }
    await expect(page.locator('[data-card="expired"]')).toHaveCSS('color', 'rgb(255, 255, 255)')
    await settled(page)
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
    await page.screenshot({ path: info.outputPath(`kit-${mode}.png`), fullPage: true })
  })
}

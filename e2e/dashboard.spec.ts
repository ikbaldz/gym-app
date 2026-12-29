import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

// The single-screen proposal, on the dev server with the seeded members.
const URL = 'http://localhost:5184/dashboard'

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(URL)
  await expect(page.locator('.ui-row').first()).toBeVisible()
})

test('a visit takes one session, moves the numbers and can be undone', async ({ page }) => {
  const row = page.locator('.ui-row', { hasText: 'كريم منصور' })
  const soon = page.locator('.stat[data-status="endsSoon"] .t-figure')
  await expect(row.locator('.ui-badge')).toHaveText('ينتهي قريبًا')
  await expect(soon).toHaveText('2')
  await row.getByRole('button', { name: 'حضور كريم منصور' }).click()
  await expect(row.locator('.ui-badge')).toHaveText('منتهٍ')
  await expect(soon).toHaveText('1')
  await page.getByRole('button', { name: 'تراجع' }).click()
  await expect(soon).toHaveText('2')
})

test('the search ignores the spelling and leaves its room to the results', async ({ page }) => {
  await page.getByRole('searchbox').fill('احمد')
  await expect(page.locator('.ui-row')).toHaveCount(1)
  await expect(page.locator('.ui-row')).toContainText('أحمد')
  await expect(page.locator('.stats')).toHaveCount(0)
  await page.getByRole('searchbox').fill('زززز')
  await page.getByRole('button', { name: 'مسح البحث' }).click()
  await expect(page.locator('.ui-row')).toHaveCount(8)
})

test('the chosen tab is in view and everything to press is 48px', async ({ page }) => {
  await page.goto(`${URL}?filter=expired`)
  await expect(page.locator('.ui-row')).toHaveCount(2)
  await expect(page.locator('.ui-chip[aria-pressed="true"]')).toBeInViewport({ ratio: 1 })
  await page.goto(URL)
  await expect(page.locator('.ui-row')).toHaveCount(8)
  const small = await page.locator('button, a').evaluateAll((all) =>
    all.map((el) => ({ name: el.textContent, box: el.getBoundingClientRect() })).filter(({ box }) => box.width < 48 || box.height < 48).map(({ name }) => name),
  )
  expect(small).toEqual([])
})

for (const theme of ['light', 'dark']) {
  test(`no axe violations in ${theme}`, async ({ page }) => {
    await page.evaluate((t) => localStorage.setItem('theme', t), theme)
    await page.reload()
    await expect(page.locator('.ui-row').first()).toBeVisible()
    expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target)}`)).toEqual([])
  })
}

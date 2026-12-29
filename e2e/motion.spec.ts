import { expect, test, type Page } from '@playwright/test'
import { settled } from './settled'

const DEV = 'http://localhost:5184'
test.use({ viewport: { width: 360, height: 800 } })

/** When each running entrance ends, in ms from its start. */
const entrances = (page: Page) =>
  page.evaluate(() =>
    document
      .getAnimations()
      .filter((a) => ['enter', 'from-right', 'cta', 'ring-in'].includes((a as CSSAnimation).animationName))
      .map((a) => a.effect!.getComputedTiming().endTime as number),
  )

test('a screen enters within two seconds, can be tapped while it does, and enters again when reopened', async ({ page }) => {
  await page.goto(DEV)
  await page.locator('.ui-row').first().waitFor()
  const ends = await entrances(page)
  expect(ends.length).toBeGreaterThan(5)
  expect(Math.max(...ends)).toBeLessThanOrEqual(1800)
  await page.getByRole('button', { name: 'حضور لينة حمدي' }).click()
  await expect(page.locator('.ui-toast')).toContainText('لينة حمدي')

  await page.getByRole('button', { name: 'كل الأعضاء' }).click()
  await expect(page.getByRole('searchbox')).toBeVisible()
  await expect.poll(async () => (await entrances(page)).length).toBeGreaterThan(3)
  await page.getByRole('button', { name: 'رجوع' }).click()
  await expect(page.locator('.tile').first()).toBeVisible()
  await expect.poll(async () => (await entrances(page)).length).toBeGreaterThan(3)
})

test('a member page: the places of the card pop in and the buttons rise', async ({ page }) => {
  await page.goto(`${DEV}/members`)
  await page.locator('.ui-row-info', { hasText: 'ياسين' }).click()
  await page.locator('.stamps').waitFor()
  const names = await page.evaluate(() => document.getAnimations().map((a) => (a as CSSAnimation).animationName))
  expect(names).toContain('stamp-in')
  expect(names).toContain('cta')
})

test('a filtered-out row fades where it stood, and nothing else enters', async ({ page }) => {
  await page.goto(`${DEV}/members`)
  await page.locator('.ui-row').first().waitFor()
  await settled(page)
  await page.locator('.ui-chip', { hasText: 'منتهٍ' }).click()
  await expect(page.locator('[data-member]')).toHaveCount(2)
  expect(await entrances(page)).toEqual([])
  await expect(page.locator('.leaving-row')).toHaveCount(0)
  await page.getByRole('searchbox').fill('وليد')
  await expect(page.locator('[data-member]')).toHaveCount(1)
  await expect(page.locator('.leaving-row')).toHaveCount(0)
})

test('a sheet slides up from the bottom', async ({ page }) => {
  await page.goto(`${DEV}/members`)
  await page.getByRole('button', { name: 'تجديد سمير لعماري' }).click()
  const names = await page.evaluate(() => document.getAnimations().map((a) => (a as CSSAnimation).animationName))
  expect(names).toContain('ui-sheet')
})

test('reduced motion: nothing enters, fades out or slides', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`${DEV}/members`)
  await page.locator('.ui-row').first().waitFor()
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
  await page.locator('.ui-chip', { hasText: 'منتهٍ' }).click()
  await expect(page.locator('[data-member]')).toHaveCount(2)
  expect(await page.locator('.leaving-row').count()).toBe(0)
})

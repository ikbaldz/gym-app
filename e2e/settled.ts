import { expect, type Page } from '@playwright/test'

/** Waits until nothing is still moving or fading in: a growing ring swallows mouse presses, and contrast is judged on the finished screen. */
export const settled = (page: Page) =>
  expect.poll(() => page.evaluate(() => document.getAnimations().some((a) => a.playState === 'running' && a.effect!.getTiming().iterations !== Infinity))).toBe(false)

import { expect, test } from './fixtures.ts';

for (const width of [360, 390, 768, 1024, 1440, 1920])
  for (const theme of ['dark', 'light'] as const)
    test(`${width}px ${theme}: no horizontal scroll, preview inside its box`, async ({ studio: page }) => {
      await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });
      await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
      await page.waitForTimeout(250);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
      const fits = await page.evaluate(() => {
        const w = document.querySelector('#canvas-wrap')!.getBoundingClientRect();
        const c = document.querySelector('#preview')!.getBoundingClientRect();
        return (
          c.top >= w.top - 1 && c.bottom <= w.bottom + 1 && c.left >= w.left - 1 && c.right <= w.right + 1
        );
      });
      expect(fits).toBe(true);
    });

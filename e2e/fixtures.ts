import { expect, test as base, type Page } from '@playwright/test';

/** Every test fails on a console error, a failed request or a native dialog. */
export const test = base.extend<{ studio: Page }>({
  studio: async ({ page }, use) => {
    const problems: string[] = [];
    page.on('console', (m) => m.type() === 'error' && problems.push(`console: ${m.text()}`));
    page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
    page.on('requestfailed', (r) => problems.push(`request failed: ${r.url()}`));
    page.on('response', (r) => r.status() >= 400 && problems.push(`${r.status()} ${r.url()}`));
    page.on('dialog', (d) => {
      problems.push(`native dialog: ${d.type()}`);
      void d.dismiss();
    });
    await page.goto('./');
    await expect(page.locator('html')).toHaveAttribute('data-ready', 'true');
    await use(page);
    expect(problems, problems.join('\n')).toEqual([]);
  },
});

export { expect };

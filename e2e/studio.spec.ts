import { expect, test } from './fixtures.ts';

test('loads the sample brand and the carousel', async ({ studio: page }) => {
  await expect(page.getByRole('tab', { name: 'Instagram carousel' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.locator('#meta')).toContainText('1080×1350');
  await expect(page.locator('.page-btn')).toHaveCount(4);
  await expect(page.locator('.size-card')).toHaveCount(2);
});

test('editing a field updates the preview and can be undone', async ({ studio: page }) => {
  await page.getByRole('tab', { name: 'Content' }).click();
  const headline = page.locator('[data-field="headline"]');
  const before = await page.locator('#preview').screenshot();
  await headline.fill('A much longer headline that has to shrink to fit the slide nicely');
  await expect.poll(async () => (await page.locator('#preview').screenshot()).equals(before)).toBe(false);
  await page.locator('body').click({ position: { x: 5, y: 500 } });
  await page.keyboard.press('Control+z');
  await expect(headline).toHaveValue('Three teas for slow mornings');
  await page.keyboard.press('Control+Shift+z');
  await expect(headline).toHaveValue(/much longer/);
});

test('brand presets, palette and fonts', async ({ studio: page }) => {
  await page.getByRole('button', { name: /Kite Audio/ }).click();
  await expect(page.locator('#brand-name')).toHaveValue('Kite Audio');
  await page.locator('[data-hex="primary"]').fill('#123456');
  await expect(page.locator('[data-slot="primary"]')).toHaveValue('#123456');
  await page.getByRole('radio', { name: 'Noto Serif' }).first().click();
  await expect(page.getByRole('radio', { name: 'Noto Serif' }).first()).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await page.getByRole('button', { name: /Halden logo/ }).click();
  await expect(page.locator('.logo-preview img')).toBeVisible();
});

test('templates switch formats and every size is shown', async ({ studio: page }) => {
  await page.getByRole('tab', { name: 'Templates' }).click();
  await page.locator('[data-template="promo-banner"]').click();
  await expect(page.locator('.size-card')).toHaveCount(6);
  await page.locator('.size-card[data-format="iab-728x90"]').click();
  await expect(page.locator('#meta')).toContainText('728×90');
  await expect(page.locator('#meta')).toContainText('strip layout');
  await expect(page.locator('#play-btn')).toBeVisible();
  await page.locator('#play-btn').click();
  await page.waitForTimeout(300);
  await page.locator('#play-btn').click();
});

test('shortcuts dialog and theme toggle', async ({ studio: page }) => {
  await page.keyboard.press('?');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const theme = await page.locator('html').getAttribute('data-theme');
  await page.keyboard.press('t');
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', theme as string);
});

test('mock AI removes the backdrop of a product photo', async ({ studio: page }) => {
  await page.getByRole('tab', { name: 'Templates' }).click();
  await page.locator('[data-template="product-post"]').click();
  await page.getByRole('button', { name: /Photo with backdrop/ }).click();
  await page.getByRole('tab', { name: 'AI tools' }).click();
  await page.getByRole('button', { name: /Remove background/ }).click();
  await expect(page.locator('.ai-log li.ok')).toHaveCount(1, { timeout: 20_000 });
  const src = await page.evaluate(
    () =>
      (
        globalThis as unknown as {
          creativeForgeStudio: { state(): { data: Record<string, Record<string, string>> } };
        }
      ).creativeForgeStudio.state().data['product-post']?.image ?? '',
  );
  expect(src.startsWith('data:image/png')).toBe(true);
});

test('fal mode asks for a key in a modal and rejects a malformed one', async ({ studio: page }) => {
  await page.getByRole('tab', { name: 'AI tools' }).click();
  await page.getByRole('radio', { name: /fal\.ai/ }).click();
  await page.getByRole('button', { name: 'Set key' }).click();
  await page.locator('#fal-key').fill('not-a-key');
  await page.getByRole('button', { name: 'Use key' }).click();
  await expect(page.locator('#fal-err')).toBeVisible();
  await page.keyboard.press('Escape');
});

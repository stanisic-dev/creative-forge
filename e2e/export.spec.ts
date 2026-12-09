import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import { unzip } from '@creative-forge/render';
import { ServerRenderer } from '@creative-forge/render/node';
import { getSampleTemplate, SAMPLE_BRANDS } from '@creative-forge/schema';
import { expect, test } from './fixtures.ts';

const asset = (n: string) =>
  fileURLToPath(new URL(`../apps/studio/public/samples/${n}.png`, import.meta.url));

test('a PNG exported in the browser matches the server renderer pixel for pixel', async ({
  studio: page,
}) => {
  const b64 = await page.evaluate(() =>
    (
      globalThis as unknown as { creativeForgeStudio: { exportPng(p: number, f: string): Promise<string> } }
    ).creativeForgeStudio.exportPng(0, 'ig-carousel'),
  );
  const browser = PNG.sync.read(Buffer.from(b64, 'base64'));
  const r = await ServerRenderer.launch({ assets: { 'asset:product-cutout': asset('product-cutout') } });
  try {
    const out = await r.render(
      {
        template: getSampleTemplate('launch-carousel'),
        brand: SAMPLE_BRANDS.halden as never,
        format: 'ig-carousel',
        page: 0,
      },
      'png',
    );
    const server = PNG.sync.read(Buffer.from(out.bytes));
    expect([browser.width, browser.height]).toEqual([server.width, server.height]);
    const diff = pixelmatch(browser.data, server.data, undefined, server.width, server.height, {
      threshold: 0,
    });
    expect(diff / (server.width * server.height)).toBeLessThan(0.0005);
  } finally {
    await r.close();
  }
});

test('batch: ten creatives from the sample CSV land in one ZIP', async ({ studio: page }) => {
  await page.getByRole('tab', { name: 'Templates' }).click();
  await page.locator('[data-template="product-post"]').click();
  await page.getByRole('button', { name: 'Batch from CSV' }).click();
  await page.getByRole('button', { name: /Use sample/ }).click();
  const go = page.getByRole('button', { name: 'Render 10 creatives' });
  await expect(go).toBeEnabled();
  const download = page.waitForEvent('download');
  await go.click();
  const file = await (await download).path();
  const entries = unzip(new Uint8Array(readFileSync(file)));
  expect(entries).toHaveLength(10);
  expect(entries[0]?.name).toBe('ig-post/001-sencha-morning.png');
  await expect(page.locator('.batch-cell')).toHaveCount(10);
});

test('the carousel exports as a multi-page PDF', async ({ studio: page }) => {
  await page.getByRole('button', { name: 'Export' }).click();
  await page.getByRole('radio', { name: /PDF document/ }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download' }).click();
  const bytes = readFileSync(await (await download).path());
  expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
  expect(bytes.toString('latin1').match(/\/Type \/Page\b/g)).toHaveLength(4);
});

test('every size exports as a ZIP', async ({ studio: page }) => {
  await page.getByRole('button', { name: 'Export' }).click();
  await page.getByRole('radio', { name: /Every size/ }).click();
  await page.getByRole('radio', { name: 'JPEG' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download' }).click();
  const entries = unzip(new Uint8Array(readFileSync(await (await download).path())));
  expect(entries.map((e) => e.name)).toContain('li-carousel/4.jpg');
  expect(entries).toHaveLength(8);
});

import { expect, test, type Page } from '@playwright/test';

// Smoke test used by CI on software WebGL. The full suite in antiphon.spec.ts runs
// on the hardware-accelerated Chrome path (and always with real WebGL2).
const QUERY = process.env.PW_SOFTWARE === '1' ? '?quality=low&qa=1' : '?quality=high&qa=1';

async function readState(page: Page): Promise<Record<string, any>> {
  return page.evaluate(() => (window as any).__SCENE_STATE__ ?? {});
}

test('boots, renders a nonblank canvas, unlocks audio and plays a note', async ({ page }) => {
  test.setTimeout(360_000);
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  await page.goto(`/${QUERY}`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await page.waitForFunction(() => (window as any).__SCENE_STATE__?.ready === true, null, { timeout: 240_000 });
  await expect(page.locator('[data-testid="loading-screen"]')).toHaveCount(0);
  await expect(page.locator('.title-plate h1')).toHaveText('ANTIPHON');

  const before = await readState(page);
  expect(before.ready).toBe(true);
  expect(before.frame).toBeGreaterThan(0);
  expect(before.audioReady).toBe(false);

  const nonblank = await page.evaluate(() => {
    const canvas = document.querySelector('#stage-canvas') as HTMLCanvasElement | null;
    if (!canvas) return { ok: false, reason: 'no canvas' };
    const tmp = document.createElement('canvas');
    tmp.width = 160;
    tmp.height = 90;
    const ctx = tmp.getContext('2d') as CanvasRenderingContext2D;
    ctx.drawImage(canvas, 0, 0, 160, 90);
    const data = ctx.getImageData(0, 0, 160, 90).data;
    let sum = 0;
    let sumSq = 0;
    const n = 160 * 90;
    for (let i = 0; i < data.length; i += 4) {
      const lum = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
      sum += lum;
      sumSq += lum * lum;
    }
    const mean = sum / n;
    return { ok: true, mean: Number(mean.toFixed(2)), stddev: Number(Math.sqrt(Math.max(0, sumSq / n - mean * mean)).toFixed(2)) };
  });
  expect(nonblank.ok).toBe(true);
  expect(nonblank.mean).toBeGreaterThan(2);
  expect(nonblank.stddev).toBeGreaterThan(4);

  await page.keyboard.down('z');
  await expect.poll(async () => (await readState(page)).activeNotes, { timeout: 60_000 }).toContain(48);
  await expect(page.locator('[data-testid="key-48"]')).toHaveClass(/is-sounding/);
  await page.keyboard.up('z');
  await expect.poll(async () => (await readState(page)).audioReady, { timeout: 60_000 }).toBe(true);

  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
});

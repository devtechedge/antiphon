import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const SHOTS = path.join(process.cwd(), 'docs', 'screenshots');
const BASE_URL = 'http://localhost:4173';

interface ErrorCollector {
  consoleErrors: string[];
  pageErrors: string[];
  failedRequests: string[];
  outsideRequests: string[];
}

function collectErrors(page: Page): ErrorCollector {
  const errors: ErrorCollector = {
    consoleErrors: [],
    pageErrors: [],
    failedRequests: [],
    outsideRequests: [],
  };
  page.on('console', (message) => {
    if (message.type() === 'error') errors.consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => errors.pageErrors.push(String(error)));
  page.on('requestfailed', (request) => {
    const url = request.url();
    if (!url.startsWith('data:') && !url.startsWith('blob:')) {
      errors.failedRequests.push(`${request.method()} ${url} :: ${request.failure()?.errorText ?? 'failed'}`);
    }
  });
  page.on('request', (request) => {
    const url = request.url();
    if (/^https?:/.test(url) && !url.startsWith(BASE_URL)) errors.outsideRequests.push(url);
  });
  return errors;
}

async function boot(page: Page, query = '?quality=high&qa=1'): Promise<ErrorCollector> {
  const errors = collectErrors(page);
  await page.goto(`/${query}`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
  await page.waitForFunction(() => (window as any).__SCENE_STATE__?.ready === true, null, { timeout: 45_000 });
  return errors;
}

async function readState(page: Page): Promise<Record<string, any>> {
  return page.evaluate(() => (window as any).__SCENE_STATE__ ?? {});
}

async function canvasStats(page: Page): Promise<{ mean: number; stddev: number; nonDarkFraction: number; width: number; height: number }> {
  return page.evaluate(() => {
    const canvas = document.querySelector('#stage-canvas') as HTMLCanvasElement | null;
    if (!canvas) return { mean: 0, stddev: 0, nonDarkFraction: 0, width: 0, height: 0 };
    const w = 160;
    const h = 90;
    const tmp = document.createElement('canvas');
    tmp.width = w;
    tmp.height = h;
    const ctx = tmp.getContext('2d') as CanvasRenderingContext2D;
    ctx.drawImage(canvas, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;
    let sum = 0;
    let sumSq = 0;
    let nonDark = 0;
    const n = w * h;
    for (let i = 0; i < data.length; i += 4) {
      const lum = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
      sum += lum;
      sumSq += lum * lum;
      if (lum > 10) nonDark += 1;
    }
    const mean = sum / n;
    return {
      mean: Number(mean.toFixed(2)),
      stddev: Number(Math.sqrt(Math.max(0, sumSq / n - mean * mean)).toFixed(2)),
      nonDarkFraction: Number((nonDark / n).toFixed(3)),
      width: canvas.width,
      height: canvas.height,
    };
  });
}

function expectClean(errors: ErrorCollector): void {
  expect(errors.consoleErrors, 'console errors').toEqual([]);
  expect(errors.pageErrors, 'page errors').toEqual([]);
  expect(errors.failedRequests, 'failed requests').toEqual([]);
  expect(errors.outsideRequests, 'outside requests').toEqual([]);
}

async function screenshot(page: Page, name: string): Promise<void> {
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, name), animations: 'disabled' });
  expect(fs.statSync(path.join(SHOTS, name)).size).toBeGreaterThan(20_000);
}

test.beforeAll(() => {
  fs.mkdirSync(SHOTS, { recursive: true });
});

test('loads live, renders a nonblank organ and makes zero errors or outside requests', async ({ page }) => {
  const errors = await boot(page);
  await expect(page.locator('[data-testid="loading-screen"]')).toHaveCount(0);
  await expect(page.locator('.title-plate h1')).toHaveText('ANTIPHON');
  await expect(page.locator('.title-sub')).toHaveText('The Drowned Organ');
  await expect(page.locator('[data-testid="hint-line"]')).toBeVisible();

  const state = await readState(page);
  expect(state.ready).toBe(true);
  expect(state.frame).toBeGreaterThan(0);
  expect(state.drawCalls).toBeGreaterThan(0);
  expect(state.triangles).toBeGreaterThan(1000);
  expect(['idle', 'listening']).toContain(state.state);

  const stats = await canvasStats(page);
  expect(stats.mean).toBeGreaterThan(2);
  expect(stats.stddev).toBeGreaterThan(4);
  expect(stats.nonDarkFraction).toBeGreaterThan(0.03);

  await page.waitForTimeout(300);
  await screenshot(page, '01-nave-hero.png');
  expectClean(errors);
});

test('manual keyboard sustains notes, unlocks audio, and every stop changes audible state', async ({ page }) => {
  const errors = await boot(page);
  const initial = await readState(page);
  expect(initial.audioReady).toBe(false);
  expect(initial.activeStops).toEqual(['vox', 'unda']);

  await page.keyboard.down('z');
  await expect.poll(async () => (await readState(page)).activeNotes).toContain(48);
  await expect(page.locator('[data-testid="key-48"]')).toHaveClass(/is-sounding/);
  await expect.poll(async () => (await readState(page)).audioReady).toBe(true);
  await page.keyboard.up('z');
  await expect.poll(async () => (await readState(page)).activeNotes).not.toContain(48);

  // Draw Vitrum and play C4: the glass rank joins the audible stop set.
  await page.locator('[data-testid="stop-vitrum"]').click();
  await expect.poll(async () => (await readState(page)).activeStops).toContain('vitrum');
  await page.keyboard.down('q');
  await expect.poll(async () => (await readState(page)).activeNotes).toContain(60);
  await page.keyboard.up('q');

  // Draw Tonitrus, then silence Vox.
  await page.locator('[data-testid="stop-tonitrus"]').click();
  await expect.poll(async () => (await readState(page)).activeStops).toContain('tonitrus');
  await page.locator('[data-testid="stop-vox"]').click();
  await expect.poll(async () => (await readState(page)).activeStops).not.toContain('vox');
  await expect(page.locator('[data-testid="stop-vox"]')).toHaveAttribute('aria-pressed', 'false');

  // Mute is a real toggle in the runtime state.
  await page.locator('[data-testid="mute-button"]').click();
  await expect.poll(async () => (await readState(page)).muted).toBe(true);
  await page.locator('[data-testid="mute-button"]').click();
  await expect.poll(async () => (await readState(page)).muted).toBe(false);

  expectClean(errors);
});

test('sluice raises the tide, DROWNED engages, and holding Sump recovers it', async ({ page }) => {
  const errors = await boot(page);

  await page.locator('[data-testid="sluice-slider"]').evaluate((element) => {
    const input = element as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(input, '100');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect.poll(async () => (await readState(page)).sluice).toBeGreaterThan(0.9);

  await page.evaluate(() => (window as any).__ANTIPHON__.debugAdvance(32));
  await expect.poll(async () => (await readState(page)).drowned, { timeout: 5_000 }).toBe(true);
  const drowned = await readState(page);
  expect(drowned.tide).toBeGreaterThanOrEqual(0.94);
  expect(drowned.sluice).toBe(0);
  await expect(page.locator('[data-testid="sluice-slider"]')).toBeDisabled();
  await screenshot(page, '05-drowned.png');

  const box = await page.locator('[data-testid="sump-button"]').boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.mouse.down();
  await expect.poll(async () => (await readState(page)).pumping).toBe(true);
  await page.evaluate(() => (window as any).__ANTIPHON__.debugAdvance(2.5));
  await page.mouse.up();

  await expect.poll(async () => (await readState(page)).drowned, { timeout: 5_000 }).toBe(false);
  const recovered = await readState(page);
  expect(recovered.tide).toBeLessThanOrEqual(0.86);
  await expect(page.locator('[data-testid="sluice-slider"]')).toBeEnabled();
  expectClean(errors);
});

test('the 48-second Antiphon reaches the Great Swell and returns cleanly', async ({ page }) => {
  const errors = await boot(page);
  await page.locator('[data-testid="antiphon-button"]').click();
  await expect.poll(async () => (await readState(page)).state).toBe('antiphon');
  await expect(page.locator('[data-testid="antiphon-button"]')).toHaveAttribute('aria-pressed', 'true');

  await page.evaluate(() => (window as any).__ANTIPHON__.debugAdvance(48.3));
  await expect.poll(async () => (await readState(page)).state).toBe('greatSwell');
  const swell = await readState(page);
  expect(swell.swellsCompleted).toBe(1);
  expect(swell.greatSwellRemaining).toBeGreaterThan(0);
  await page.waitForTimeout(250);
  await screenshot(page, '06-great-swell.png');

  await page.evaluate(() => (window as any).__ANTIPHON__.debugAdvance(6.2));
  await expect.poll(async () => (await readState(page)).state).not.toBe('greatSwell');
  const after = await readState(page);
  expect(after.swellsCompleted).toBe(1);
  expect(after.greatSwellRemaining).toBe(0);
  expectClean(errors);
});

test('four camera presets move the view and all four hotspots open real placards', async ({ page }) => {
  const errors = await boot(page);

  for (const preset of ['console', 'crown', 'crypt', 'nave'] as const) {
    await page.locator(`[data-testid="camera-${preset}"]`).click();
    await expect.poll(async () => (await readState(page)).cameraPreset).toBe(preset);
    await page.waitForTimeout(1400);
    if (preset === 'console') await screenshot(page, '02-console.png');
    if (preset === 'crown') await screenshot(page, '03-crown.png');
    if (preset === 'crypt') await screenshot(page, '04-tide-crypt.png');
  }

  const expected: Record<string, string> = {
    console: 'The Voice Chest',
    vitrum: 'Vitrum 4′',
    turbine: 'The Tide Turbine',
    oculus: 'The Eye of the Tide',
  };
  for (const [id, title] of Object.entries(expected)) {
    await page.locator(`[data-testid="hotspot-${id}"]`).dispatchEvent('click');
    await expect(page.locator(`[data-testid="placard-${id}"]`)).toBeVisible();
    await expect(page.locator(`[data-testid="placard-${id}"] h2`)).toHaveText(title);
    if (id === 'vitrum') {
      await page.keyboard.press('Escape');
      await expect(page.locator(`[data-testid="placard-${id}"]`)).toHaveCount(0);
    } else {
      await page.locator('[data-testid="placard-close"]').click();
      await expect(page.locator(`[data-testid="placard-${id}"]`)).toHaveCount(0);
    }
  }

  expectClean(errors);
});

test('shows an honest error screen when WebGL2 is unavailable', async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...args: any[]) {
      if (type === 'webgl2' || type === 'webgl' || type === 'experimental-webgl') return null;
      return (original as any).apply(this, [type, ...args]);
    } as any;
  });
  await page.goto('/?quality=high&qa=1', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('[data-testid="error-screen"]')).toBeVisible();
  await expect(page.locator('[data-testid="error-screen"]')).toContainText('WebGL2 is not available');
});

test('theme toggle switches to light and persists across reload', async ({ page }) => {
  const errors = await boot(page);
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe('dark');

  await page.locator('[data-testid="theme-toggle"]').click();
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe('light');
  await expect(page.locator('[data-testid="theme-toggle"]')).toHaveAttribute('aria-label', 'Switch to dark mode');
  expect(await page.evaluate(() => window.localStorage.getItem('antiphon-theme'))).toBe('light');
  expect(await page.evaluate(() => document.querySelector('meta[name="theme-color"]')?.getAttribute('content'))).toBe('#dfe5ec');
  await screenshot(page, '09-light-theme.png');

  await page.reload({ waitUntil: 'domcontentloaded' });
  // The blocking same-origin boot script applies the stored theme before first paint.
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe('light');
  await page.waitForFunction(() => (window as any).__SCENE_STATE__?.ready === true, null, { timeout: 45_000 });

  await page.locator('[data-testid="theme-toggle"]').click();
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe('dark');
  expect(await page.evaluate(() => document.querySelector('meta[name="theme-color"]')?.getAttribute('content'))).toBe('#07131a');
  expectClean(errors);
});

test.describe('mobile 390x844', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('keeps every console reachable in tabs with no horizontal overflow', async ({ page }) => {
    const errors = await boot(page, '?quality=low&qa=1');
    await expect(page.locator('[data-testid="theme-toggle"]')).toBeVisible();

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      bodyScrollWidth: document.body.scrollWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1);
    expect(overflow.bodyScrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1);

    // Keys tab: the full two-octave manual is available in the sheet.
    await page.locator('[data-testid="mobile-tab-keys"]').click();
    await expect(page.locator('[data-testid="mobile-sheet-keys"]')).toBeVisible();
    await page.locator('[data-testid="key-60"]').dispatchEvent('pointerdown', {
      pointerId: 1,
      button: 0,
      pointerType: 'touch',
      isPrimary: true,
    });
    await expect.poll(async () => (await readState(page)).activeNotes).toContain(60);
    await page.locator('[data-testid="key-60"]').dispatchEvent('pointerup', {
      pointerId: 1,
      button: 0,
      pointerType: 'touch',
      isPrimary: true,
    });
    await screenshot(page, '07-mobile-keys.png');

    // Stops & Tide tab: stop knobs, wind/tide controls and both hold buttons.
    await page.locator('[data-testid="mobile-tab-stops"]').click();
    await expect(page.locator('[data-testid="mobile-sheet-stops"]')).toBeVisible();
    await expect(page.locator('[data-testid="stop-vox"]')).toBeVisible();
    await expect(page.locator('[data-testid="stop-unda"]')).toBeVisible();
    await expect(page.locator('[data-testid="stop-vitrum"]')).toBeVisible();
    await expect(page.locator('[data-testid="stop-tonitrus"]')).toBeVisible();
    await expect(page.locator('[data-testid="sluice-slider"]')).toBeVisible();
    await expect(page.locator('[data-testid="bellows-button"]')).toBeVisible();
    await expect(page.locator('[data-testid="sump-button"]')).toBeVisible();

    // Music tab: transport and mute.
    await page.locator('[data-testid="mobile-tab-music"]').click();
    await expect(page.locator('[data-testid="mobile-sheet-music"]')).toBeVisible();
    await expect(page.locator('[data-testid="antiphon-button"]')).toBeVisible();
    await expect(page.locator('[data-testid="mute-button"]')).toBeVisible();

    const overflowWithSheet = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
    expect(overflowWithSheet).toBe(true);
    expectClean(errors);
  });
});

import { defineConfig } from '@playwright/test';

const isBun = Boolean((process.versions as Record<string, string | undefined>).bun);
const runner = isBun ? process.execPath : 'node';
const serverCommand = `"${runner}" scripts/serve-dist.mjs --dir dist --port 4173`;
// This Windows machine has hardware-accelerated Google Chrome (Adreno via
// ANGLE/D3D11). CI falls back to Playwright's bundled Chromium, and setting
// PW_SOFTWARE=1 forces the bundled Chromium locally for a software-GL check.
const useChromeChannel = process.platform === 'win32' && process.env.PW_SOFTWARE !== '1';
const softwareGl = process.env.PW_SOFTWARE === '1';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 240_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: 'http://127.0.0.1:4173',
    viewport: softwareGl ? { width: 1280, height: 720 } : { width: 1920, height: 1080 },
    channel: useChromeChannel ? 'chrome' : undefined,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
    launchOptions: {
      args: ['--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'],
    },
  },
  webServer: {
    command: serverCommand,
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: true,
    timeout: 120_000,
    stdout: 'ignore',
    stderr: 'pipe',
  },
});

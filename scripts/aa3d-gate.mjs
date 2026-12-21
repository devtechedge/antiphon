#!/usr/bin/env node
// Local approximation of the published AA-3D v2 scene gate.
// This is NOT the official AA-3D gate. It checks the conditions documented at
// https://artificialanalysis.ai/methodology/aa-3d against a local dist/ build.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { chromium } from '@playwright/test';

const ROOT = process.cwd();
const DIST = path.join(ROOT, 'dist-aa3d');
const REPORT_PATH = path.join(ROOT, 'docs', 'qa', 'aa3d-local-gate.json');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.glb': 'model/gltf-binary',
  '.txt': 'text/plain; charset=utf-8',
};
const BANNED_NAMES = ['Blender', 'bpy', 'Cycles', 'SubQ', 'DeepSeek', 'OpenAI', 'Anthropic', 'GPT-', 'Gemini', 'Claude', 'Grok'];

async function launchBrowser() {
  const args = ['--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'];
  if (process.platform === 'win32' && process.env.PW_SOFTWARE !== '1') {
    try {
      return await chromium.launch({ headless: true, channel: 'chrome', args });
    } catch {
      // fall through to bundled Chromium
    }
  }
  return chromium.launch({ headless: true, args });
}

function walk(dir, base = dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const lstat = fs.lstatSync(full);
    if (lstat.isSymbolicLink()) {
      out.push({ path: full, rel: path.relative(base, full).replaceAll('\\', '/'), symlink: true, bytes: 0 });
    } else if (entry.isDirectory()) {
      out.push(...walk(full, base));
    } else {
      out.push({ path: full, rel: path.relative(base, full).replaceAll('\\', '/'), symlink: false, bytes: lstat.size });
    }
  }
  return out;
}

function startServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      try {
        const url = new URL(req.url ?? '/', 'http://127.0.0.1');
        let relative = decodeURIComponent(url.pathname);
        if (relative === '/') relative = '/index.html';
        const full = path.normalize(path.join(DIST, relative));
        if (!full.startsWith(DIST) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
          res.writeHead(404);
          res.end('not found');
          return;
        }
        const ext = path.extname(full).toLowerCase();
        res.writeHead(200, {
          'Content-Type': MIME[ext] ?? 'application/octet-stream',
          'Cache-Control': 'no-store',
        });
        fs.createReadStream(full).pipe(res);
      } catch (error) {
        res.writeHead(500);
        res.end(String(error));
      }
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, port: server.address().port });
    });
  });
}

async function canvasStats(page, selector = '#stage-canvas') {
  return page.evaluate((sel) => {
    const canvas = document.querySelector(sel);
    if (!(canvas instanceof HTMLCanvasElement)) return { error: 'canvas not found' };
    const w = 160;
    const h = 90;
    const tmp = document.createElement('canvas');
    tmp.width = w;
    tmp.height = h;
    const ctx = tmp.getContext('2d');
    if (!ctx) return { error: '2d context unavailable' };
    ctx.drawImage(canvas, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;
    let sum = 0;
    let sumSq = 0;
    let nonDark = 0;
    let min = 255;
    let max = 0;
    const n = w * h;
    for (let i = 0; i < data.length; i += 4) {
      const lum = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
      sum += lum;
      sumSq += lum * lum;
      if (lum > 10) nonDark += 1;
      if (lum < min) min = lum;
      if (lum > max) max = lum;
    }
    const mean = sum / n;
    const std = Math.sqrt(Math.max(0, sumSq / n - mean * mean));
    return {
      mean: Number(mean.toFixed(2)),
      stddev: Number(std.toFixed(2)),
      nonDarkFraction: Number((nonDark / n).toFixed(3)),
      min: Number(min.toFixed(1)),
      max: Number(max.toFixed(1)),
      width: canvas.width,
      height: canvas.height,
    };
  }, selector);
}

async function runBrowserPass(browser, baseUrl, options) {
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  if (options.webgpuDisabled) {
    await context.addInitScript(() => {
      try {
        Object.defineProperty(navigator, 'gpu', { value: undefined, configurable: true });
      } catch {
        /* ignore */
      }
    });
  }
  const consoleErrors = [];
  const pageErrors = [];
  const failedRequests = [];
  const outsideRequests = [];
  const allowedPrefixes = [baseUrl, 'data:', 'blob:'];

  await context.route('**/*', async (route) => {
    const url = route.request().url();
    if (allowedPrefixes.some((prefix) => url.startsWith(prefix))) {
      await route.continue();
    } else {
      outsideRequests.push(url);
      await route.abort();
    }
  });

  const page = await context.newPage();
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  page.on('requestfailed', (request) => {
    const url = request.url();
    if (allowedPrefixes.some((prefix) => url.startsWith(prefix))) {
      failedRequests.push(`${request.method()} ${url} :: ${request.failure()?.errorText ?? 'failed'}`);
    }
  });

  const navStart = Date.now();
  await page.goto(`${baseUrl}/?qa=1&quality=high`, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForFunction(() => window.__SCENE_STATE__ && window.__SCENE_STATE__.ready === true, null, { timeout: 45000 });
  const firstState = await page.evaluate(() => window.__SCENE_STATE__);
  const wallFirstFrameMs = Date.now() - navStart;

  if (options.shortRun) {
    await page.waitForTimeout(1500);
    const shortState = await page.evaluate(() => window.__SCENE_STATE__);
    const stats = await canvasStats(page);
    await context.close();
    return {
      wallFirstFrameMs,
      firstState,
      shortState,
      canvas: stats,
      consoleErrors,
      pageErrors,
      failedRequests,
      outsideRequests,
    };
  }

  // Wait to exactly 3 s and 13 s after the browser's first rendered frame.
  const target3 = firstState.firstFrameMs + 3000;
  const target13 = firstState.firstFrameMs + 13000;
  await page.waitForFunction((target) => performance.now() >= target, target3, { timeout: 20000 });
  const state3 = await page.evaluate(() => window.__SCENE_STATE__);
  const canvas3 = await canvasStats(page);

  await page.waitForFunction((target) => performance.now() >= target, target13, { timeout: 30000 });
  const state13 = await page.evaluate(() => window.__SCENE_STATE__);
  const canvas13 = await canvasStats(page);
  const finalErrors = { consoleErrors: [...consoleErrors], pageErrors: [...pageErrors], failedRequests: [...failedRequests] };

  await context.close();
  return {
    wallFirstFrameMs,
    firstState,
    state3,
    state13,
    canvas3,
    canvas13,
    consoleErrors: finalErrors.consoleErrors,
    pageErrors: finalErrors.pageErrors,
    failedRequests: finalErrors.failedRequests,
    outsideRequests,
  };
}

async function main() {
  const checks = [];
  const add = (name, pass, detail) => {
    checks.push({ name, pass: Boolean(pass), detail });
    console.log(`[aa3d-gate] ${pass ? 'PASS' : 'FAIL'} ${name}${detail !== undefined ? ` :: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`);
  };

  if (!fs.existsSync(path.join(DIST, 'index.html'))) {
    console.error(`[aa3d-gate] FAIL: ${DIST}\\index.html does not exist. Run npm run build:aa3d first.`);
    process.exit(1);
  }

  const files = walk(DIST);
  const totalBytes = files.reduce((sum, f) => sum + f.bytes, 0);
  const symlinks = files.filter((f) => f.symlink).map((f) => f.rel);
  const MiB = 1024 * 1024;
  add('index.html exists', fs.existsSync(path.join(DIST, 'index.html')));
  add('no symlinks in package', symlinks.length === 0, symlinks);
  add('package <= 500 MiB', totalBytes <= 500 * MiB, `${(totalBytes / MiB).toFixed(2)} MiB in ${files.length} files`);

  // Scan authored text files for forbidden tool/model names.
  const bannedFound = [];
  for (const file of files) {
    if (!/\.(html|js|mjs|css|json|svg|txt)$/i.test(file.rel)) continue;
    const text = fs.readFileSync(file.path, 'utf8');
    for (const name of BANNED_NAMES) {
      if (text.includes(name)) bannedFound.push(`${file.rel}: ${name}`);
    }
  }
  add('no AI model, maker or build tool names in shipped text', bannedFound.length === 0, bannedFound);

  // GLB JSON scan too (generator string, node names, material names).
  for (const file of files.filter((f) => f.rel.endsWith('.glb'))) {
    const buf = fs.readFileSync(file.path);
    const jsonLen = buf.readUInt32LE(12);
    const jsonText = buf.subarray(20, 20 + jsonLen).toString('utf8');
    for (const name of BANNED_NAMES) {
      if (jsonText.includes(name)) bannedFound.push(`${file.rel} (GLB JSON): ${name}`);
    }
  }
  add('no AI model, maker or build tool names in GLB metadata', !bannedFound.some((f) => f.includes('(GLB JSON)')), bannedFound.filter((f) => f.includes('(GLB JSON)')));

  const { server, port } = await startServer();
  const baseUrl = `http://127.0.0.1:${port}`;
  let browser;
  let report;
  try {
    browser = await launchBrowser();
    const browserVersion = browser.version();
    const pass = await runBrowserPass(browser, baseUrl, { webgpuDisabled: false, shortRun: false });
    const { firstState, state3, state13, canvas3, canvas13 } = pass;

    add('first frame <= 30 s', firstState.firstFrameMs <= 30000, `${firstState.firstFrameMs} ms (wall from navigation: ${pass.wallFirstFrameMs} ms)`);
    add('zero page errors', pass.pageErrors.length === 0, pass.pageErrors);
    add('zero console errors', pass.consoleErrors.length === 0, pass.consoleErrors);
    add('zero failed local requests', pass.failedRequests.length === 0, pass.failedRequests);
    add('zero outside requests', pass.outsideRequests.length === 0, pass.outsideRequests);
    const frames3to13 = state13.frame - state3.frame;
    add('>=100 frames between 3 s and 13 s', frames3to13 >= 100, `${frames3to13} frames`);
    add('no pause > 5 s after first frame', state13.maxFrameGapMs < 5000, `${state13.maxFrameGapMs} ms max rAF gap`);
    add('frame count rises', state13.frame > state3.frame, `${state3.frame} -> ${state13.frame}`);
    add('running time rises', state13.t > state3.t, `${state3.t.toFixed(2)} s -> ${state13.t.toFixed(2)} s`);
    const nonblank3 = !canvas3.error && canvas3.mean > 2 && canvas3.stddev > 4 && canvas3.nonDarkFraction > 0.03;
    const nonblank13 = !canvas13.error && canvas13.mean > 2 && canvas13.stddev > 4 && canvas13.nonDarkFraction > 0.03;
    add('largest 3D canvas nonblank at 3 s', nonblank3, canvas3);
    add('largest 3D canvas nonblank at 13 s', nonblank13, canvas13);
    add('live simulation state present', Boolean(firstState.state) && state3.state !== undefined, `${state3.state} -> ${state13.state}`);

    // WebGPU-disabled run: since the app uses WebGLRenderer only, it must render identically.
    const disabled = await runBrowserPass(browser, baseUrl, { webgpuDisabled: true, shortRun: true });
    const nonblankDisabled = !disabled.canvas.error && disabled.canvas.mean > 2 && disabled.canvas.stddev > 4;
    add(
      'WebGPU-disabled run renders',
      nonblankDisabled && disabled.pageErrors.length === 0 && disabled.consoleErrors.length === 0,
      disabled.canvas,
    );

    const passed = checks.every((c) => c.pass);
    report = {
      generatedAt: new Date().toISOString(),
      note: 'Local approximation of the AA-3D v2 scene gate. NOT the official AA-3D v2 gate.',
      officialBenchmarkGateRun: false,
      url: `${baseUrl}/?qa=1&quality=high`,
      browser: browserVersion,
      passed,
      checks,
      measurements: {
        firstFrameMs: firstState.firstFrameMs,
        wallFirstFrameMs: pass.wallFirstFrameMs,
        frames3to13,
        fps3to13: Number((frames3to13 / 10).toFixed(2)),
        maxFrameGapMs: state13.maxFrameGapMs,
        frameAt3s: state3.frame,
        frameAt13s: state13.frame,
        runningTimeAt3s: state3.t,
        runningTimeAt13s: state13.t,
        drawCallsAt13s: state13.drawCalls,
        trianglesAt13s: state13.triangles,
        canvas3s: canvas3,
        canvas13s: canvas13,
        packageBytes: totalBytes,
        packageMiB: Number((totalBytes / MiB).toFixed(3)),
        packageFiles: files.length,
        bannedNamesFound: bannedFound,
        consoleErrors: pass.consoleErrors,
        pageErrors: pass.pageErrors,
        failedRequests: pass.failedRequests,
        outsideRequests: pass.outsideRequests,
        webgpuDisabledRun: {
          canvas: disabled.canvas,
          consoleErrors: disabled.consoleErrors,
          pageErrors: disabled.pageErrors,
          outsideRequests: disabled.outsideRequests,
        },
      },
    };
  } catch (error) {
    add('gate executed without exception', false, String(error?.stack ?? error));
    report = {
      generatedAt: new Date().toISOString(),
      note: 'Local approximation of the AA-3D v2 scene gate. NOT the official AA-3D v2 gate.',
      officialBenchmarkGateRun: false,
      url: `${baseUrl}/?qa=1&quality=high`,
      passed: false,
      checks,
      error: String(error?.stack ?? error),
    };
  } finally {
    await browser?.close();
    server.close();
  }

  fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
  fs.writeFileSync(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  console.log(`[aa3d-gate] report: ${REPORT_PATH}`);
  console.log(`[aa3d-gate] ${report.passed ? 'PASSED' : 'FAILED'} (local approximation, not the official AA-3D v2 gate)`);
  process.exit(report.passed ? 0 : 1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

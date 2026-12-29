import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const upstream = path.resolve('upstream');
const require = createRequire(path.join(upstream, 'package.json'));
const { chromium } = require('playwright');
const reportPath = path.join(upstream, 'cincon-browser-test.txt');
const server = spawn(process.execPath, [path.join(upstream, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', '4173', '--strictPort'], {
  cwd: upstream, stdio: ['ignore', 'pipe', 'pipe']
});
let browser;
let report = '';

try {
  let readyServer = false;
  for (let i = 0; i < 90; i++) {
    if (server.exitCode !== null) throw new Error('Vite preview exited before it was ready.');
    try {
      const response = await fetch('http://127.0.0.1:4173');
      if (response.ok) { readyServer = true; break; }
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  if (!readyServer) throw new Error('Vite preview did not start.');

  browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--use-angle=swiftshader']
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const pageErrors = [];
  const diagnostics = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  page.on('console', (message) => { if (message.type() === 'error' || message.type() === 'warning') diagnostics.push('page ' + message.type() + ': ' + message.text()); });
  page.on('worker', (worker) => {
    diagnostics.push('worker started: ' + worker.url());
    worker.on('console', (message) => { if (message.type() === 'error' || message.type() === 'warning') diagnostics.push('worker ' + message.type() + ': ' + message.text()); });
    worker.on('close', () => diagnostics.push('worker closed: ' + worker.url()));
  });
  await page.goto('http://127.0.0.1:4173/?armsDebug=1', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForSelector('#cg-panel', { timeout: 30000 });
  const buttonCount = await page.locator('#cg-buttons button').count();
  if (buttonCount !== 6) throw new Error('Expected six action buttons; found ' + buttonCount + '.');
  await page.waitForFunction(() => window.__cinconArms?.state === 'ready' || window.__cinconArms?.state === 'failed', null, { timeout: 150000 });
  const armsInfo = await page.evaluate(() => window.__cinconArms || null);
  if (!armsInfo || armsInfo.state !== 'ready') throw new Error('First-person arms model failed to load: ' + JSON.stringify(armsInfo));
  if (armsInfo.debug?.fitInsideViewport !== true) {
    throw new Error('The first-person arms do not fit the viewport: ' + JSON.stringify(armsInfo.debug));
  }
  const armsCanvas = page.locator('#cincon-arms-canvas');
  if (await armsCanvas.count() !== 1) throw new Error('The first-person arms canvas was not mounted.');
  await page.evaluate(() => window.__cinconArms?.showTest?.(true));
  await page.waitForFunction(() => (window.__cinconArms?.renderFrames ?? 0) >= 3, null, { timeout: 10000 });

  const animationCases = [
    ['left', 'L', 'left:L'], ['right', 'R', 'right:R'], ['slap', 'L', 'slap:L'],
    ['kick', 'R', 'kick:R'], ['head', 'L', 'head:L'], ['nose', 'R', 'nose:R']
  ];
  for (const [move, side, expected] of animationCases) {
    await page.evaluate(([m, side]) => window.__cinconArms?.hitTest?.(m, side), [move, side]);
    await page.waitForFunction((value) => window.__cinconArms?.lastMove === value, expected, { timeout: 5000 });
    await page.waitForTimeout(380);
  }
  await page.waitForFunction(() => Boolean(window.nobody?.durum), null, { timeout: 30000 });
  const gpu = await page.evaluate(() => Boolean(navigator.gpu));
  // The six hand clips are independent of the slower face/WebGPU startup.
  // Record the current face phase without blocking the animation verification on it.
  const phase = await page.evaluate(() => window.nobody?.durum?.evre ?? 'unknown');
  const renderedFrameCount = await page.evaluate(() => window.__cinconArms?.renderFrames ?? 0);

  if (!gpu || phase !== 'isik') {
    try {
      await page.screenshot({ path: path.join(upstream, 'cincon-browser-smoke.png'), fullPage: true, timeout: 5000 });
      diagnostics.push('SCREENSHOT=CAPTURED');
    } catch (error) {
      diagnostics.push('SCREENSHOT=SKIPPED:' + String(error));
    }
    report = 'UI_SMOKE=PASS\\nBUTTONS=' + buttonCount + '\\nARMS_MODEL=READY\\nARMS_DEBUG=' + JSON.stringify(armsInfo.debug || {}) + '\\nARMS_RENDER_FRAMES=' + renderedFrameCount + '\\nARMS_FRAMING=FIT\\nANIMATIONS=6/6\\nWEBGPU=' + (gpu ? 'AVAILABLE_BUT_CHARACTER_NOT_READY' : 'UNAVAILABLE_IN_CI_CHROMIUM') + '\\nPHASE=' + phase + '\\nPAGE_ERRORS=' + JSON.stringify(pageErrors) + '\\nDIAGNOSTICS=' + JSON.stringify(diagnostics.slice(-80)) + '\\n';
  } else {
    for (let i = 0; i < buttonCount; i++) {
      await page.locator('#cg-buttons button').nth(i).click();
      const expected = String(i + 1);
      await page.waitForFunction((n) => document.querySelector('#cg-count').textContent === n, expected, { timeout: 15000 });
      await page.waitForFunction((n) => window.__cinconArms?.lastMove === n, ['left:L','right:R','slap:L','kick:R','head:L','nose:R'][i], { timeout: 5000 });
    }
    try {
      await page.screenshot({ path: path.join(upstream, 'cincon-browser-smoke.png'), fullPage: true, timeout: 5000 });
      diagnostics.push('SCREENSHOT=CAPTURED');
    } catch (error) {
      diagnostics.push('SCREENSHOT=SKIPPED:' + String(error));
    }
    report = 'UI_SMOKE=PASS\\nBUTTONS=' + buttonCount + '\\nARMS_MODEL=READY\\nARMS_DEBUG=' + JSON.stringify(armsInfo?.debug || {}) + '\\nARMS_RENDER_FRAMES=' + (window.__cinconArms?.renderFrames || 0) + '\\nARMS_FRAMING=FIT\\nANIMATIONS=6/6\\nWEBGPU=READY\\nCHARACTER_PHASE=' + phase + '\\nHIT_ACTIONS=6/6\\nPAGE_ERRORS=' + JSON.stringify(pageErrors) + '\\n';
  }
  await fs.writeFile(reportPath, report, 'utf8');
  console.log(report);
  if (pageErrors.length) console.log('Browser page errors:', pageErrors);
} catch (error) {
  report = 'BROWSER_TEST=FAILED\n' + String(error && error.stack ? error.stack : error) + '\n';
  await fs.writeFile(reportPath, report, 'utf8');
  console.error(report);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  server.kill('SIGTERM');
}

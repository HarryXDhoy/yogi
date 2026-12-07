#!/usr/bin/env node
// Project verification driver for Yogi v2 (Chrome MV3 extension + static landing).
// Subcommands:
//   doctor                         Read-only preflight check
//   smoke <target> [--out <dir>]   Targeted real-Chrome CDP proof (sidepanel|settings|welcome|landing|docs|all)
//   e2e [--out <dir>]              Offline ./run-tests.sh + full tests/chrome-e2e/verify-chrome.mjs (Gates A-L)

import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../../../..');
const extDir = path.join(rootDir, 'extension');
const landingDir = path.join(rootDir, 'landing');
const e2eScript = path.join(rootDir, 'tests/chrome-e2e/verify-chrome.mjs');
const runTestsScript = path.join(rootDir, 'run-tests.sh');
const EXPECTED_EXT_ID = 'pkdhonmhnimkehmfdklgkgjieaeiiolc';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.mp4': 'video/mp4',
  '.webp': 'image/webp',
};

function resolveChromeBin() {
  const candidates = [
    process.env.CHROME_BIN,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

function parseArgs(argv) {
  const args = argv.slice(2);
  const cmd = args[0] || 'doctor';
  let target = 'all';
  let outDir = path.join(os.tmpdir(), `yogi-verify-${Date.now()}`);
  const rest = args.slice(1);
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === '--out' && rest[i + 1]) {
      outDir = path.resolve(rest[i + 1]);
      i++;
    } else if (!rest[i].startsWith('--') && cmd === 'smoke') {
      target = rest[i];
    }
  }
  return { cmd, target, outDir };
}

function runDoctor() {
  const nodeMajor = Number(process.versions.node.split('.')[0]);
  const chromeBin = resolveChromeBin();
  let chromeVersion = null;
  if (chromeBin) {
    try {
      chromeVersion = execFileSync(chromeBin, ['--version'], { encoding: 'utf8' }).trim();
    } catch {}
  }
  const manifestPath = path.join(extDir, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const report = {
    ok: Boolean(
      nodeMajor >= 20 &&
      chromeBin &&
      manifest.manifest_version === 3 &&
      fs.existsSync(e2eScript) &&
      fs.existsSync(runTestsScript) &&
      fs.existsSync(path.join(landingDir, 'index.html'))
    ),
    rootDir,
    nodeVersion: process.versions.node,
    chromeBin,
    chromeVersion,
    extensionVersion: manifest.version,
    manifestVersion: manifest.manifest_version,
    expectedExtensionId: EXPECTED_EXT_ID,
    hasRunTests: fs.existsSync(runTestsScript),
    hasChromeE2E: fs.existsSync(e2eScript),
    hasLandingIndex: fs.existsSync(path.join(landingDir, 'index.html')),
  };
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exit(1);
}

function startLandingServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://127.0.0.1');
      let rel = u.pathname.replace(/^\/+/, '') || 'index.html';
      if (rel === 'privacy' || rel === 'privacy/') rel = 'privacy.html';
      if (rel === 'help' || rel === 'help/') rel = 'help.html';
      if (rel === 'terms' || rel === 'terms/') rel = 'terms.html';
      if (rel === 'docs' || rel === 'docs/') rel = 'docs.html';
      const full = path.resolve(landingDir, rel);
      if (!full.startsWith(landingDir) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
        res.writeHead(404);
        return res.end('Not found');
      }
      res.writeHead(200, { 'content-type': MIME[path.extname(full)] || 'application/octet-stream' });
      res.end(fs.readFileSync(full));
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

class CDPClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.id = 1;
    this.pending = new Map();
    this.listeners = new Map();
  }
  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else if (msg.method) {
        const fns = this.listeners.get(msg.method);
        if (fns) fns.forEach((fn) => fn(msg.params));
      }
    });
  }
  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }
  send(method, params = {}) {
    const id = this.id++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const res = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (res.exceptionDetails) throw new Error('JS Exception: ' + JSON.stringify(res.exceptionDetails));
    return res.result?.value;
  }
  async screenshot(outPath) {
    const { data } = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(outPath, Buffer.from(data, 'base64'));
    return outPath;
  }
  close() { try { this.ws?.close(); } catch {} }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForDevToolsPort(userDataDir, timeoutMs = 15000) {
  const portFile = path.join(userDataDir, 'DevToolsActivePort');
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (fs.existsSync(portFile)) {
      const first = fs.readFileSync(portFile, 'utf8').trim().split('\n')[0];
      if (first && /^\d+$/.test(first)) return Number(first);
    }
    await sleep(100);
  }
  throw new Error('Timed out waiting for Chrome DevToolsActivePort');
}

async function openPage(cdpPort, url, waitMs = 700) {
  const res = await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' });
  const target = await res.json();
  const client = new CDPClient(target.webSocketDebuggerUrl);
  await client.connect();
  await client.send('Page.enable');
  await client.send('Runtime.enable');
  const errors = [];
  client.on('Runtime.exceptionThrown', (p) => errors.push(p.exceptionDetails?.text || 'exception'));
  client.on('Console.messageAdded', (p) => { if (p.message?.level === 'error') errors.push(p.message.text); });
  await sleep(waitMs);
  return { client, target, errors };
}

async function runSmoke(target, outDir) {
  const allowed = new Set(['sidepanel', 'settings', 'welcome', 'landing', 'docs', 'all']);
  if (!allowed.has(target)) {
    throw new Error(`Unknown smoke target "${target}". Expected one of: ${[...allowed].join(', ')}`);
  }
  const chromeBin = resolveChromeBin();
  assert.ok(chromeBin, 'Google Chrome binary not found. Set CHROME_BIN.');
  fs.mkdirSync(outDir, { recursive: true });

  const { server, port } = await startLandingServer();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yogi-verify-profile-'));
  const chromeArgs = [
    '--headless=new',
    `--user-data-dir=${userDataDir}`,
    '--enable-unsafe-extension-debugging',
    '--remote-debugging-port=0',
    '--no-first-run',
    '--no-default-browser-check',
    '--window-size=1360,880',
  ];
  if (process.platform === 'linux' || process.env.CI === 'true') {
    chromeArgs.push('--no-sandbox', '--disable-dev-shm-usage');
  }
  chromeArgs.push('about:blank');

  const chrome = spawn(chromeBin, chromeArgs, { stdio: 'ignore' });
  const manifest = JSON.parse(fs.readFileSync(path.join(extDir, 'manifest.json'), 'utf8'));
  const results = {
    ok: false,
    target,
    outDir,
    extensionVersion: manifest.version,
    extensionId: EXPECTED_EXT_ID,
    checks: {},
    screenshots: [],
    swErrors: [],
  };

  try {
    const cdpPort = await waitForDevToolsPort(userDataDir);
    const verInfo = await (await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).json();
    const browserClient = new CDPClient(verInfo.webSocketDebuggerUrl);
    await browserClient.connect();
    const loadedExt = await browserClient.send('Extensions.loadUnpacked', { path: extDir });
    assert.equal(loadedExt.id, EXPECTED_EXT_ID, `Unexpected extension ID: ${loadedExt.id}`);
    browserClient.close();
    await sleep(1400);

    const targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json();
    const swTarget = targets.find((t) => t.type === 'service_worker' && t.url.includes(EXPECTED_EXT_ID));
    assert.ok(swTarget, 'Expected MV3 service worker target');
    const swClient = new CDPClient(swTarget.webSocketDebuggerUrl);
    await swClient.connect();
    await swClient.send('Runtime.enable');
    swClient.on('Runtime.exceptionThrown', (p) => results.swErrors.push(p.exceptionDetails?.text || 'sw_exception'));

    const runTarget = (name) => target === 'all' || target === name;

    if (runTarget('welcome')) {
      const welcomeTarget = targets.find((t) => t.url === `chrome-extension://${EXPECTED_EXT_ID}/welcome.html`);
      assert.ok(welcomeTarget, 'Fresh install must auto-open welcome.html');
      const wc = new CDPClient(welcomeTarget.webSocketDebuggerUrl);
      await wc.connect();
      await wc.send('Page.enable');
      await wc.send('Runtime.enable');
      const wErrors = [];
      wc.on('Runtime.exceptionThrown', (p) => wErrors.push(p.exceptionDetails?.text || 'exception'));
      await sleep(500);
      const info = await wc.eval(`({ title: document.title, bodyLen: (document.body?.innerText || '').trim().length })`);
      assert.ok(info.bodyLen > 20, 'welcome.html rendered empty body');
      const shot = await wc.screenshot(path.join(outDir, 'welcome.png'));
      results.screenshots.push(shot);
      results.checks.welcome = { ...info, errors: wErrors };
      assert.equal(wErrors.length, 0, `welcome.html errors: ${wErrors.join('; ')}`);
      wc.close();
    }

    if (runTarget('sidepanel')) {
      const sp = await openPage(cdpPort, `chrome-extension://${EXPECTED_EXT_ID}/sidepanel.html`, 800);
      await sp.client.send('Emulation.setDeviceMetricsOverride', { width: 420, height: 780, deviceScaleFactor: 2, mobile: false });
      await sleep(300);
      const signedOut = await sp.client.eval(`({
        title: document.getElementById('spBrandTitle')?.textContent?.trim() || '',
        hasGoogleSignIn: /Continue with Google|Google로/i.test(document.body?.innerText || ''),
        hasMonthlyUsage: /월간 총 사용량|Monthly total/i.test(document.body?.innerText || ''),
      })`);
      assert.ok(signedOut.title.length > 0, 'Side Panel missing #spBrandTitle');
      assert.equal(signedOut.hasGoogleSignIn, true, 'Fresh signed-out Side Panel should show Google sign-in CTA');
      assert.equal(signedOut.hasMonthlyUsage, false, 'Side Panel must not display monthly usage');
      results.screenshots.push(await sp.client.screenshot(path.join(outDir, 'sidepanel-signed-out.png')));

      // Stub only the backend auth status boundary so signed-in Side Panel composer & '+' menu can be driven
      await sp.client.send('Page.addScriptToEvaluateOnNewDocument', {
        source: `(() => {
          const origSend = chrome.runtime.sendMessage.bind(chrome.runtime);
          chrome.runtime.sendMessage = async (msg, ...rest) => {
            if (msg?.type === 'YOGI_GET_STATUS') return { ok: true, data: { state: 'signed_in', plan: 'pro', isPaid: true, trial: false, currency: 'KRW' } };
            if (msg?.type === 'YOGI_GET_ALL_TASKS') return { ok: true, data: {} };
            if (msg?.type === 'YOGI_TEAMMATES_LIST') return { ok: true, data: { plan: 'pro', cap: 2, teammates: [{ id: 'tm_default', slot: 0, isDefault: true, name: '요기', shape: 'cursor', color: '#885cf5', eyes: 'classic', accessory: 'none' }] } };
            return origSend(msg, ...rest);
          };
        })()`,
      });
      await sp.client.send('Page.reload', { ignoreCache: true });
      await sleep(600);
      const idle = await sp.client.eval(`(() => {
        const title = document.getElementById('spBrandTitle')?.textContent?.trim() || '';
        const inviteBtn = Boolean(document.getElementById('spInviteBtn'));
        const attachBtn = Boolean(document.getElementById('spAttachBtn'));
        const input = Boolean(document.getElementById('spInput'));
        const sendMode = document.getElementById('spSendBtn')?.dataset?.mode || '';
        const planHidden = Boolean(document.getElementById('spPlanBtn')?.hidden);
        const bodyText = document.body?.innerText || '';
        const hasMonthlyUsage = /월간 총 사용량|Monthly total/i.test(bodyText);
        return { title, inviteBtn, attachBtn, input, sendMode, planHidden, hasMonthlyUsage };
      })()`);
      assert.ok(idle.title.length > 0, 'Signed-in Side Panel missing #spBrandTitle');
      assert.equal(idle.inviteBtn, true, 'Signed-in Side Panel missing #spInviteBtn');
      assert.equal(idle.attachBtn, true, 'Signed-in Side Panel missing #spAttachBtn');
      assert.equal(idle.input, true, 'Signed-in Side Panel missing #spInput');
      assert.equal(idle.sendMode, 'voice', 'Empty composer must show Live Voice CTA');
      assert.equal(idle.planHidden, true, 'Side Panel header must hide #spPlanBtn');
      assert.equal(idle.hasMonthlyUsage, false, 'Signed-in Side Panel must not display monthly usage');
      results.screenshots.push(await sp.client.screenshot(path.join(outDir, 'sidepanel-idle.png')));

      // Real user click on '+' button to open tool & file popover
      await sp.client.eval(`document.getElementById('spAttachBtn')?.click()`);
      await sleep(250);
      const menu = await sp.client.eval(`(() => {
        const m = document.getElementById('spPlusMenu');
        if (!m) return { visible: false };
        const r = m.getBoundingClientRect();
        const items = m.querySelectorAll('button, [role="menuitem"]').length;
        return { visible: !m.hidden && r.width > 0 && r.height > 0, items, top: Math.round(r.top), bottom: Math.round(r.bottom), viewportH: window.innerHeight };
      })()`);
      assert.equal(menu.visible, true, '#spPlusMenu failed to open after clicking #spAttachBtn');
      assert.ok(menu.items >= 4, `Expected >=4 items in #spPlusMenu, got ${menu.items}`);
      assert.ok(menu.top >= 0 && menu.bottom <= menu.viewportH, `#spPlusMenu clipped viewport: ${JSON.stringify(menu)}`);
      results.screenshots.push(await sp.client.screenshot(path.join(outDir, 'sidepanel-plus-menu.png')));
      results.checks.sidepanel = { signedOut, idle, menu, errors: sp.errors };
      assert.equal(sp.errors.length, 0, `sidepanel.html errors: ${sp.errors.join('; ')}`);
      sp.client.close();
    }

    if (runTarget('settings')) {
      const st = await openPage(cdpPort, `chrome-extension://${EXPECTED_EXT_ID}/settings.html`, 800);
      await st.client.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 880, deviceScaleFactor: 2, mobile: false });
      await sleep(300);
      const info = await st.client.eval(`(() => {
        const bodyText = document.body?.innerText || '';
        const monthlyBtn = document.querySelector('[data-int-val="1"], [data-int="1"]');
        const studio = Boolean(document.getElementById('characterStudioMount'));
        const hasMonthlyUsage = /월간 총 사용량|Monthly total/i.test(bodyText);
        return {
          monthlyDefaultPressed: monthlyBtn ? monthlyBtn.getAttribute('aria-pressed') === 'true' || monthlyBtn.classList.contains('active') : null,
          studio,
          hasMonthlyUsage,
        };
      })()`);
      assert.equal(info.studio, true, 'Settings missing #characterStudioMount');
      assert.equal(info.hasMonthlyUsage, false, 'Settings must hide monthly usage');
      results.screenshots.push(await st.client.screenshot(path.join(outDir, 'settings-general.png')));
      results.checks.settings = { ...info, errors: st.errors };
      assert.equal(st.errors.length, 0, `settings.html errors: ${st.errors.join('; ')}`);
      st.client.close();
    }

    if (runTarget('landing')) {
      const lp = await openPage(cdpPort, `http://127.0.0.1:${port}/index.html?theme=light`, 700);
      await lp.client.send('Emulation.setDeviceMetricsOverride', { width: 1360, height: 880, deviceScaleFactor: 2, mobile: false });
      await sleep(300);
      const desktopLight = await lp.client.eval(`({
        theme: document.documentElement.dataset.theme,
        hasFriends: Boolean(document.getElementById('footerYogiFriends')),
        overflow: document.documentElement.scrollWidth > window.innerWidth,
      })`);
      assert.equal(desktopLight.theme, 'light');
      assert.equal(desktopLight.hasFriends, true);
      assert.equal(desktopLight.overflow, false, 'Landing light desktop has horizontal overflow');
      results.screenshots.push(await lp.client.screenshot(path.join(outDir, 'landing-light.png')));

      await lp.client.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
      await sleep(250);
      const mobileOverflow = await lp.client.eval(`document.documentElement.scrollWidth > window.innerWidth`);
      assert.equal(mobileOverflow, false, 'Landing mobile 390px has horizontal overflow');
      results.screenshots.push(await lp.client.screenshot(path.join(outDir, 'landing-mobile.png')));
      results.checks.landing = { desktopLight, mobileOverflow, errors: lp.errors };
      assert.equal(lp.errors.length, 0, `landing/index.html errors: ${lp.errors.join('; ')}`);
      lp.client.close();
    }

    if (runTarget('docs')) {
      const studyRes = await fetch(`http://127.0.0.1:${port}/study`); // Verify deleted route returns 404
      assert.equal(studyRes.status, 404, '/study MUST return 404');
      for (const slug of ['privacy', 'help', 'terms', 'docs']) {
        const pg = await openPage(cdpPort, `http://127.0.0.1:${port}/${slug}`, 600);
        await pg.client.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 880, deviceScaleFactor: 2, mobile: false });
        await sleep(200);
        const info = await pg.client.eval(`({
          h1: document.querySelector('h1')?.textContent?.trim() || '',
          overflow: document.documentElement.scrollWidth > window.innerWidth,
        })`);
        assert.ok(info.h1.length > 0, `/${slug} missing h1`);
        assert.equal(info.overflow, false, `/${slug} has horizontal overflow`);
        results.screenshots.push(await pg.client.screenshot(path.join(outDir, `doc-${slug}.png`)));
        results.checks[`doc_${slug}`] = { ...info, errors: pg.errors };
        assert.equal(pg.errors.length, 0, `landing/${slug}.html errors: ${pg.errors.join('; ')}`);
        pg.client.close();
      }
      results.checks.studyDeleted404 = { status: studyRes.status };
    }

    assert.equal(results.swErrors.length, 0, `MV3 Service Worker errors: ${results.swErrors.join('; ')}`);
    swClient.close();
    results.ok = true;
  } finally {
    chrome.kill('SIGTERM');
    await new Promise((resolve) => {
      const t = setTimeout(resolve, 1500);
      chrome.once('exit', () => { clearTimeout(t); resolve(); });
    });
    server.close();
    try { fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
    fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(results, null, 2));
  }

  console.log(JSON.stringify(results, null, 2));
}

function runE2E(outDir) {
  const chromeBin = resolveChromeBin();
  assert.ok(chromeBin, 'Google Chrome binary not found. Set CHROME_BIN.');
  fs.mkdirSync(outDir, { recursive: true });

  const unit = spawnSync('bash', [runTestsScript], { cwd: rootDir, stdio: 'inherit' });
  if (unit.status !== 0) process.exit(unit.status ?? 1);

  const e2e = spawnSync(process.execPath, [e2eScript], {
    cwd: rootDir,
    stdio: 'inherit',
    env: {
      ...process.env,
      CHROME_BIN: chromeBin,
      YOGI_E2E_SCREENSHOT_DIR: outDir,
      YOGI_SHOTS_DIR: outDir,
    },
  });
  if (e2e.status !== 0) process.exit(e2e.status ?? 1);
  console.log(`VERIFIED: Offline tests + Chrome E2E Gates A-K passed. Evidence preserved at: ${outDir}`);
}

async function main() {
  const { cmd, target, outDir } = parseArgs(process.argv);
  if (cmd === 'doctor') return runDoctor();
  if (cmd === 'smoke') return runSmoke(target, outDir);
  if (cmd === 'e2e') return runE2E(outDir);
  console.error(`Unknown command: ${cmd}. Usage: doctor | smoke <target> [--out <dir>] | e2e [--out <dir>]`);
  process.exit(2);
}

main().catch((err) => {
  console.error('verify-yogi FAILED:', err);
  process.exit(1);
});

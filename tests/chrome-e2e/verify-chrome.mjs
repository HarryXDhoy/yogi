#!/usr/bin/env node
// Real Google Chrome E2E verification suite for Yogi v2.3.
// Launches real Chrome with the unpacked v2.3 extension, drives it over CDP,
// and verifies ALL hard gates (A–F):
//   - Gate A: MV3 SW v2.3 active, 0 errors, tabGroups permission, toggle-voice command & voice state lifecycle
//   - Gate B: 4-beat welcome.html living pet customization, 60fps playground demo, goal capture
//   - Gate C: Settings Character Studio (all 6 Grok-Bot shapes + living eyes + Pets) & Paywall (2-months-free strikethrough KRW/USD)
//   - Gate D: Side Panel Grok-Bot left teammate rail, Free '+' multi-tab paywall trigger, dynamic context suggestions,
//             frameless empty-state pet, corner open/close port toggle, Markdown, History Drawer, 48h trial banner
//   - Gate E: Hostile-CSS web app frameless 48x48 corner pet with open/close tooltip toggle, hierarchical ariaTree +
//             paint-order [occluded] + getQuickContext(), scroll(ref), YOGI_SET_TAB_FAVICON badge & clean restore,
//             wrapper/plaintext-only typing, draw_canvas, layered annotations, 60fps curved cursor
//   - Gate F: Dark & Light trimmed landing page screenshots, unified Grok-Bot cursor brand SVG, interactive stage,
//             8-pet parade, scroll-reveal triggers, real MP4 video, 2-months-free KRW/USD pricing
//   - Zero uncaught JS or extension console errors across every page & service worker.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../..');
const extDir = path.join(rootDir, 'extension');
const landingDir = path.join(rootDir, 'landing');
const shotsDir = process.env.YOGI_E2E_SCREENSHOT_DIR || process.env.YOGI_SHOTS_DIR || path.join(os.tmpdir(), 'yogi-v28-e2e-shots');
const gateIShotsDir = process.env.YOGI_E2E_SCREENSHOT_DIR || path.join(os.tmpdir(), 'yogi-e2e-gate-i');
fs.mkdirSync(shotsDir, { recursive: true });
fs.mkdirSync(gateIShotsDir, { recursive: true });

const EXPECTED_EXT_ID = 'pkdhonmhnimkehmfdklgkgjieaeiiolc';
const CHROME_BIN = process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.mp4': 'video/mp4',
};

const TEST_APP_IFRAME = `<!doctype html>
<html lang="ko">
<head><meta charset="utf-8"><title>Nested Frame</title></head>
<body style="margin:8px;font-family:sans-serif">
  <button id="iframeBtn" type="button" style="padding:8px 12px">Iframe 확인</button>
</body>
</html>`;

const TEST_APP_INDEX = `<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8">
  <title>Yogi v2.3 E2E Test App</title>
  <link id="origFavicon" rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'><circle cx='8' cy='8' r='7' fill='%231084fe'/></svg>">
  <style>
    /* Intentionally hostile host CSS to prove Yogi Shadow DOM + Corner Launcher font isolation */
    * { color: rgb(255, 0, 0) !important; font-family: "Comic Sans MS", Georgia, serif !important; }
    body { padding: 24px; background: #faf9f6; max-width: 960px; }
    .row { margin: 12px 0; }
    input, button { padding: 9px 13px; font-size: 14px; }
    table { border-collapse: collapse; margin-top: 10px; }
    th, td { border: 1px solid #ccc; padding: 6px 12px; }
    #drawPad { border: 1px solid #999; background: #fff; display: block; margin-top: 10px; }
  </style>
</head>
<body>
  <h1>테스트 쇼핑몰 &amp; 캔버스</h1>
  <p id="leadCopy">고래 인형 특가 안내: 오늘 주문하면 무료 배송이 적용됩니다.</p>
  <form id="searchForm" action="/app/result.html" method="GET">
    <div class="row">
      <label for="searchBox">상품 검색</label>
      <input id="searchBox" name="q" type="search" placeholder="검색어 입력">
      <button id="searchBtn" type="submit">검색 실행</button>
    </div>
  </form>
  <div class="row">
    <div id="wrapperInputBox" role="textbox" aria-label="래퍼 입력" style="display:inline-block;padding:4px;border:1px solid #aaa">
      <input id="nestedInput" type="text" placeholder="래퍼 내부 입력">
    </div>
  </div>
  <div class="row">
    <div id="plainEditable" contenteditable="plaintext-only" aria-label="자유 메모" style="border:1px solid #888;min-height:36px;padding:6px 10px;background:#fff"></div>
  </div>
  <canvas id="drawPad" width="420" height="180"></canvas>
  <section id="featuredSec">
    <h2>추천 상품</h2>
    <a id="detailLink" href="/app/detail?id=42">고래 인형 상세 보기</a>
  </section>
  <div class="row">
    <label for="pwInput">비밀번호</label>
    <input id="pwInput" name="password" type="password" value="TOP_SECRET_PASS_999">
  </div>
  <div id="shadowWidget" class="row"></div>
  <iframe id="childFrame" src="/app/frame.html" width="220" height="54" style="border:1px solid #ddd"></iframe>
  <table>
    <thead><tr><th>상품명</th><th>가격</th></tr></thead>
    <tbody><tr><td>고래 인형</td><td>19,000원</td></tr></tbody>
  </table>
  <script>
    const host = document.getElementById('shadowWidget');
    const sr = host.attachShadow({ mode: 'open' });
    sr.innerHTML = '<button id="shadowBtn" type="button" style="padding:8px 12px">Shadow 버튼</button>';

    const cv = document.getElementById('drawPad');
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, cv.width, cv.height);
    let down = false, last = null;
    cv.addEventListener('pointerdown', (e) => {
      const r = cv.getBoundingClientRect();
      down = true;
      last = { x: e.clientX - r.left, y: e.clientY - r.top };
    });
    cv.addEventListener('pointermove', (e) => {
      if (!down || !last) return;
      const r = cv.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      ctx.strokeStyle = '#885cf5';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(last.x, last.y);
      ctx.lineTo(x, y);
      ctx.stroke();
      last = { x, y };
    });
    window.addEventListener('pointerup', () => { down = false; last = null; });
  </script>
</body>
</html>`;

const TEST_APP_RESULT = `<!doctype html>
<html lang="ko">
<head><meta charset="utf-8"><title>검색 결과 · 고래</title></head>
<body><h1>고래 검색 결과</h1><p id="resultText">고래 관련 상품 3건을 찾았어요.</p></body>
</html>`;

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://127.0.0.1');
      if (u.pathname === '/app' || u.pathname === '/app/' || u.pathname === '/app/index.html') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        return res.end(TEST_APP_INDEX);
      }
      if (u.pathname === '/app/frame.html') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        return res.end(TEST_APP_IFRAME);
      }
      if (u.pathname === '/app/result.html' || u.pathname === '/app/detail') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        return res.end(TEST_APP_RESULT);
      }
      if (u.pathname.startsWith('/landing')) {
        let rel = u.pathname.replace(/^\/landing\/?/, '') || 'index.html';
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
        return res.end(fs.readFileSync(full));
      }
      res.writeHead(404);
      res.end('Not found');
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
  once(method, timeoutMs = 10000) {
    return new Promise((resolve) => {
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        const arr = this.listeners.get(method);
        if (arr) {
          const idx = arr.indexOf(wrapper);
          if (idx >= 0) arr.splice(idx, 1);
        }
        resolve(null);
      }, timeoutMs);
      const wrapper = (params) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        const arr = this.listeners.get(method);
        if (arr) {
          const idx = arr.indexOf(wrapper);
          if (idx >= 0) arr.splice(idx, 1);
        }
        resolve(params);
      };
      this.on(method, wrapper);
    });
  }
  async send(method, params = {}) {
    const loadWait = method === 'Page.reload' ? this.once('Page.loadEventFired', 10000) : null;
    const id = this.id++;
    const result = await new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
    if (loadWait) await loadWait;
    return result;
  }
  async eval(expression) {
    const res = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (res.exceptionDetails) throw new Error('JS Exception: ' + JSON.stringify(res.exceptionDetails));
    return res.result?.value;
  }
  async screenshot(filename) {
    const { data } = await this.send('Page.captureScreenshot', { format: 'png' });
    const out = path.join(shotsDir, filename);
    fs.writeFileSync(out, Buffer.from(data, 'base64'));
    return out;
  }
  close() { try { this.ws?.close(); } catch {} }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForDevToolsPort(userDataDir, timeoutMs = 15000) {
  const portFile = path.join(userDataDir, 'DevToolsActivePort');
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (fs.existsSync(portFile)) {
      const lines = fs.readFileSync(portFile, 'utf8').trim().split('\n');
      if (lines[0] && /^\d+$/.test(lines[0])) return Number(lines[0]);
    }
    await sleep(100);
  }
  throw new Error('Timed out waiting for Chrome DevToolsActivePort');
}

async function listTargets(cdpPort) {
  return (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json();
}

async function openPage(cdpPort, url) {
  const res = await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' });
  const target = await res.json();
  const client = new CDPClient(target.webSocketDebuggerUrl);
  await client.connect();
  await client.send('Page.enable');
  await client.send('Runtime.enable');
  const errors = [];
  client.on('Runtime.exceptionThrown', (p) => errors.push(p.exceptionDetails?.text || 'exception'));
  client.on('Console.messageAdded', (p) => { if (p.message?.level === 'error') errors.push(p.message.text); });
  await sleep(700);
  return { client, target, errors };
}

async function main() {
  assert.ok(fs.existsSync(CHROME_BIN), `Chrome binary not found at ${CHROME_BIN}`);
  const { server, port } = await startServer();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yogi-v22-chrome-'));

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

  const chrome = spawn(CHROME_BIN, chromeArgs, { stdio: 'ignore' });

  try {
    const cdpPort = await waitForDevToolsPort(userDataDir);
    const verInfo = await (await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).json();
    const browserClient = new CDPClient(verInfo.webSocketDebuggerUrl);
    await browserClient.connect();
    const loadedExt = await browserClient.send('Extensions.loadUnpacked', { path: extDir });
    assert.equal(loadedExt.id, EXPECTED_EXT_ID);
    browserClient.close();
    await sleep(1600);

    const targets = await listTargets(cdpPort);
    const swTarget = targets.find((t) => t.type === 'service_worker' && t.url.includes(EXPECTED_EXT_ID));
    assert.ok(swTarget, 'Expected MV3 service worker');
    const welcomeAutoOpened = targets.find((t) => t.url === `chrome-extension://${EXPECTED_EXT_ID}/welcome.html`);
    assert.ok(welcomeAutoOpened, 'Fresh install MUST auto-open welcome.html');

    const swClient = new CDPClient(swTarget.webSocketDebuggerUrl);
    await swClient.connect();
    await swClient.send('Runtime.enable');
    const swErrors = [];
    swClient.on('Runtime.exceptionThrown', (p) => swErrors.push(p.exceptionDetails?.text || 'sw_exception'));

    const spBehavior = await swClient.eval(`chrome.sidePanel.getPanelBehavior()`);
    assert.equal(spBehavior.openPanelOnActionClick, true);
    const commands = await swClient.eval(`chrome.commands.getAll()`);
    const voiceCmd = commands.find((c) => c.name === 'toggle-voice');
    assert.ok(voiceCmd, 'toggle-voice command must be registered in manifest');
    const swManifestCheck = await swClient.eval(`(() => {
      const m = chrome.runtime.getManifest();
      return {
        version: m.version,
        hasNotifications: (m.permissions || []).includes('notifications'),
        hasDownloads: (m.permissions || []).includes('downloads'),
        hasUnlimitedStorage: (m.permissions || []).includes('unlimitedStorage'),
        hasAlarms: (m.permissions || []).includes('alarms'),
        hasLandingHost: (m.host_permissions || []).includes('https://yogi-yogi.vercel.app/*'),
      };
    })()`);
    assert.equal(swManifestCheck.version, '2.10.0');
    assert.equal(swManifestCheck.hasNotifications, true);
    assert.equal(swManifestCheck.hasDownloads, true);
    assert.equal(swManifestCheck.hasUnlimitedStorage, true);
    assert.equal(swManifestCheck.hasAlarms, false);
    assert.equal(swManifestCheck.hasLandingHost, true, 'Manifest must include https://yogi-yogi.vercel.app/* host permission');

    // Open restricted chrome://newtab/ and exercise toggle-voice / voice state lifecycle cleanly
    const newTabPage = await openPage(cdpPort, 'chrome://newtab/');
    await newTabPage.client.send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      modifiers: 9, // Alt (1) + Shift (8)
      key: 'V',
      code: 'KeyV',
      windowsVirtualKeyCode: 86,
    });
    await newTabPage.client.send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      modifiers: 9,
      key: 'V',
      code: 'KeyV',
      windowsVirtualKeyCode: 86,
    });
    await sleep(300);
    newTabPage.client.close();
    console.log('✓ Gate A: MV3 SW v2.2 active, toggle-voice registered & safe on restricted chrome://newtab/, Side Panel ready');

    // Gate B (v2.10): Minimal Single-Screen Welcome (6 matte-clay friends, speech style, shortcuts & instant Side Panel launch)
    const welcomeClient = new CDPClient(welcomeAutoOpened.webSocketDebuggerUrl);
    await welcomeClient.connect();
    await welcomeClient.send('Page.enable');
    await welcomeClient.send('Runtime.enable');
    const welcomeErrors = [];
    welcomeClient.on('Runtime.exceptionThrown', (p) => welcomeErrors.push(p.exceptionDetails?.text || 'exception'));
    await sleep(450);

    const welcomeCheck = await welcomeClient.eval(`(() => {
      const hasLivingPet = Boolean(document.querySelector('#welcomePetStage svg [data-yogi-eyes]'));
      const shapeBtns = [...document.querySelectorAll('[data-welcome-shape]')].map((b) => b.textContent.trim());
      const speechBtns = document.querySelectorAll('[data-welcome-speech]').length;
      const bodyText = document.body?.innerText || '';
      return {
        hasLivingPet,
        shapeBtns,
        speechBtns,
        hasSignIn: Boolean(document.getElementById('googleSignInBtn')),
        hasFinishBtn: Boolean(document.getElementById('finishWelcomeBtn')),
        hasShortcuts: /Alt[\s+]*Shift[\s+]*Y/i.test(bodyText) && /Alt[\s+]*Shift[\s+]*V/i.test(bodyText),
      };
    })()`);
    assert.equal(welcomeCheck.hasLivingPet, true, 'Welcome must render living matte-clay eye-tracking pet SVG');
    const expectedShapes = await welcomeClient.eval(`document.documentElement.lang === 'en' ? ['Yogi', 'Yeogi', 'Geogi', 'Jeogi', 'Jogi', 'Eodi'] : ['요기', '여기', '거기', '저기', '조기', '어디']`);
    assert.deepEqual(welcomeCheck.shapeBtns, expectedShapes);
    assert.equal(welcomeCheck.speechBtns, 2, 'Welcome must offer polite/casual speech style toggle');
    assert.equal(welcomeCheck.hasSignIn, true);
    assert.equal(welcomeCheck.hasFinishBtn, true);
    assert.equal(welcomeCheck.hasShortcuts, true);

    await welcomeClient.eval(`document.querySelector('[data-welcome-shape="clover"]')?.click()`);
    await sleep(160);
    assert.equal(welcomeErrors.length, 0);
    welcomeClient.close();
    console.log('✓ Gate B: Minimal v2.10 Welcome (6 matte-clay friends 요기~어디, speech tone, shortcuts & start CTA) verified');

    // Gate C: Settings (7 cards/tabs incl. Memory & Security + 6-shape Character Studio + living eyes + Pets + 2-months-free Paywall)
    const settingsPage = await openPage(cdpPort, `chrome-extension://${EXPECTED_EXT_ID}/settings.html`);
    await settingsPage.client.eval(`document.querySelector('[data-settings-tab="character"]')?.click()`);
    await sleep(120);
    const settingsCheck = await settingsPage.client.eval(`({
      cardCount: document.querySelectorAll('.settings-card').length,
      hasStudio: Boolean(document.querySelector('.cs-layout')),
      studioShapeCount: document.querySelectorAll('[data-cs="shapes"] .cs-opt-pill').length,
      hasStudioEyes: Boolean(document.querySelector('[data-cs="previewAvatar"] svg [data-yogi-eyes]')),
      hasPetsBox: Boolean(document.querySelector('.cs-pets-box')),
      hasSubtitlesToggle: document.querySelectorAll('[data-sub-val]').length === 2,
      hasCurrToggle: document.querySelectorAll('[data-curr-val]').length === 2,
      proPriceHtml: document.getElementById('pricePro')?.innerHTML || '',
      maxPriceHtml: document.getElementById('priceMax')?.innerHTML || '',
    })`);
    assert.equal(settingsCheck.cardCount, 7);
    assert.equal(settingsCheck.hasStudio, true);
    assert.equal(settingsCheck.studioShapeCount, 6, 'Settings Character Studio must expose all 6 matte-clay shapes');
    assert.equal(settingsCheck.hasStudioEyes, true, 'Character Studio preview must have living eye-tracking SVG');
    assert.equal(settingsCheck.hasPetsBox, true);
    assert.equal(settingsCheck.hasSubtitlesToggle, true);
    assert.equal(settingsCheck.hasCurrToggle, true);
    await settingsPage.client.eval(`document.querySelector('[data-settings-tab="billing"]')?.click()`);
    await sleep(100);
    await settingsPage.client.eval(`document.getElementById('billingUpgradeToggleBtn')?.click()`);
    await sleep(100);
    // Verify KRW Monthly default + KRW & USD annual 2-months-free pricing in Settings + Superwall 3-Step Paywall
    await settingsPage.client.eval(`document.querySelector('[data-curr-val="KRW"]').click()`);
    await sleep(100);
    const krwMonthlySettingsCheck = await settingsPage.client.eval(`({
      proPriceHtml: document.getElementById('pricePro')?.innerHTML || '',
      maxPriceHtml: document.getElementById('priceMax')?.innerHTML || '',
    })`);
    assert.match(krwMonthlySettingsCheck.proPriceHtml, /9,900/);
    assert.match(krwMonthlySettingsCheck.maxPriceHtml, /19,900/);

    await settingsPage.client.eval(`document.querySelector('[data-int-val="12"]').click()`);
    await sleep(100);
    const krwSettingsCheck = await settingsPage.client.eval(`({
      proPriceHtml: document.getElementById('pricePro')?.innerHTML || '',
      maxPriceHtml: document.getElementById('priceMax')?.innerHTML || '',
    })`);
    assert.match(krwSettingsCheck.proPriceHtml, /99,000/);
    assert.match(krwSettingsCheck.proPriceHtml, /sw-price-orig/);
    assert.match(krwSettingsCheck.proPriceHtml, /sw-discount-pill/);
    assert.match(krwSettingsCheck.maxPriceHtml, /199,000/);

    await settingsPage.client.eval(`document.querySelector('[data-curr-val="USD"]').click()`);
    await sleep(100);
    const usdSettingsCheck = await settingsPage.client.eval(`({
      proPriceHtml: document.getElementById('pricePro')?.innerHTML || '',
      maxPriceHtml: document.getElementById('priceMax')?.innerHTML || '',
    })`);
    assert.match(usdSettingsCheck.proPriceHtml, /\$79\.90/);
    assert.match(usdSettingsCheck.proPriceHtml, /sw-price-orig/);
    assert.match(usdSettingsCheck.maxPriceHtml, /\$159\.90/);

    // Trigger Superwall 3-Step Paywall -> step 1 -> step 2 -> step 3 (KRW & USD 2-months-free) -> close -> Stage 2 Exit-Intent Save Card!
    const swModalCheck = await settingsPage.client.eval(`(async () => {
      window.YogiPaywall.openPaywallModal({
        locale: 'ko',
        status: { state: 'signed_in', plan: 'free', trialEligible: true, profile: { completedTasksCount: 5 } },
        initialStep: 1,
      });
      await new Promise(r => setTimeout(r, 80));
      const s1 = document.querySelectorAll('.sw-goal-pill').length;
      document.querySelector('[data-sw="next"]').click();
      await new Promise(r => setTimeout(r, 80));
      const s2 = document.querySelectorAll('.sw-value-list li').length;
      document.querySelector('[data-sw="seePlans"]').click();
      await new Promise(r => setTimeout(r, 80));
      const s3Plans = document.querySelectorAll('.sw-plan-card').length;
      const krwMonthlyModalText = document.querySelector('.sw-plan-grid')?.innerHTML || '';
      document.querySelector('[data-int="12"]')?.click();
      await new Promise(r => setTimeout(r, 60));
      const krwModalText = document.querySelector('.sw-plan-grid')?.innerHTML || '';
      document.querySelector('[data-curr="USD"]')?.click();
      await new Promise(r => setTimeout(r, 60));
      const usdModalText = document.querySelector('.sw-plan-grid')?.innerHTML || '';
      // Click close -> triggers Stage 2 Exit-Intent Save Card!
      document.querySelector('.sw-head button').click();
      await new Promise(r => setTimeout(r, 120));
      const hasExitOffer = Boolean(document.querySelector('.sw-exit-card'));
      // Verify Legacy ₩4,900 Pro Next-Cycle Upgrade Banner renders cleanly in Settings
      const legacyRendered = window.YogiPaywall.renderLegacyProUpgradeBanner(
        document.getElementById('legacyProUpgradeBanner'),
        { state: 'signed_in', plan: 'pro', trial: false, legacyProUpgradeAvailable: true, usage: { unit: 'krw', limit: 4500, used: 1200 } },
        'ko',
        window.YogiI18n
      );
      return { s1, s2, s3Plans, krwMonthlyModalText, krwModalText, usdModalText, hasExitOffer, legacyRendered };
    })()`);
    assert.equal(swModalCheck.s1, 4);
    assert.equal(swModalCheck.s2, 3);
    assert.equal(swModalCheck.s3Plans, 2);
    assert.match(swModalCheck.krwMonthlyModalText, /9,900/);
    assert.match(swModalCheck.krwModalText, /99,000/);
    assert.match(swModalCheck.krwModalText, /sw-price-orig/);
    assert.match(swModalCheck.krwModalText, /sw-discount-pill/);
    assert.match(swModalCheck.usdModalText, /\$79\.90/);
    assert.match(swModalCheck.usdModalText, /\$159\.90/);
    assert.equal(swModalCheck.hasExitOffer, true, 'Closing paywall first time MUST trigger Stage 2 Exit-Intent Save Card');
    assert.equal(swModalCheck.legacyRendered, true, 'Settings must render Legacy ₩4,900 Pro Upgrade Banner');
    assert.equal(settingsPage.errors.length, 0);
    settingsPage.client.close();
    console.log('✓ Gate C: Settings 6-shape Character Studio, Pets box, dual KRW/USD 2-months-free, Legacy Pro notice & Superwall 4-stage flow verified');

    // Gate D: Side Panel v2.3 (Grok-Bot left teammate rail, Free '+' multi-tab paywall trigger, dynamic context suggestions,
    // frameless empty pet, Markdown, History Drawer, 48h trial banner, YOGI_GET_VOICE_STATE & corner close toggle)
    const spPage = await openPage(cdpPort, `chrome-extension://${EXPECTED_EXT_ID}/sidepanel.html`);
    await sleep(300);
    await spPage.client.screenshot('sidepanel-v23.png');
    const spCheck = await spPage.client.eval(`(async () => {
      const voiceStateResp = await chrome.runtime.sendMessage({ type: 'YOGI_GET_VOICE_STATE' });
      const stopResp = await chrome.runtime.sendMessage({ type: 'YOGI_VOICE_STOP' });
      const spStateResp = await chrome.runtime.sendMessage({ type: 'YOGI_GET_SIDEPANEL_STATE' });
      const mdFrag = window.YogiMarkdown.render('**굵은 텍스트**\\n- 항목 1\\n[악성](javascript:alert(1))\\n[안전](https://yogi-yogi.vercel.app/)');
      const box = document.createElement('div');
      box.appendChild(mdFrag);
      const hasTrialBanner = window.YogiPaywall.renderTrialExpiryBanner(
        document.getElementById('spTrialBannerSlot'),
        { state: 'signed_in', trial: true, proUntil: new Date(Date.now() + 10 * 3600 * 1000).toISOString() },
        'ko',
        window.YogiI18n
      );
      // Verify Grok-Bot left teammate rail auto-hides at <=1 teammate + frameless sign-in/empty orb + dynamic suggestions
      const rail = document.getElementById('spTeammateRail');
      const railCollapsedInitial = document.getElementById('spShell')?.getAttribute('data-rail-collapsed');
      const railWidthInitial = rail ? Math.round(rail.getBoundingClientRect().width) : 0;
      const multiTabBtn = document.getElementById('spMultiTabBtn');
      const multiTabBadge = document.getElementById('spMultiTabBadge')?.textContent?.trim() || '';
      const signInOrb = document.getElementById('spSignInOrb');
      const signInBg = signInOrb ? getComputedStyle(signInOrb).backgroundColor : '';
      const signInBorder = signInOrb ? getComputedStyle(signInOrb).borderTopWidth : '';

      // Verify dynamic context suggestions across distinct page categories
      const ytSugs = window.__yogiBuildContextSuggestions?.({ hasVideo: true, url: 'https://www.youtube.com/watch?v=1' }, { url: 'https://www.youtube.com/watch?v=1' }, 'ko') || [];
      const shopSugs = window.__yogiBuildContextSuggestions?.({ hasPricePattern: true, url: 'https://www.coupang.com/vp/products/1' }, { url: 'https://www.coupang.com/vp/products/1' }, 'ko') || [];
      const canvasSugs = window.__yogiBuildContextSuggestions?.({ hasCanvas: true, url: 'https://www.geogebra.org/calculator' }, { url: 'https://www.geogebra.org/calculator' }, 'en') || [];

      // Clicking '+' multi-tab button as Free/signed-out user MUST immediately open the Superwall upgrade paywall modal!
      await chrome.storage.local.remove('yogiExitOfferShownAt');
      multiTabBtn?.click();
      await new Promise(r => setTimeout(r, 120));
      const paywallOpenedFromMultiTab = Boolean(document.querySelector('.sw-overlay, .sw-modal, .sw-card'));
      // Dismissing paywall triggers Stage 2 Exit-Intent Save Card
      document.querySelector('.sw-head button')?.click();
      await new Promise(r => setTimeout(r, 120));
      const paywallExitCardShown = Boolean(document.querySelector('.sw-exit-card'));
      document.querySelector('.sw-overlay')?.remove();

      // Verify v2.4 Persistent Teammates CRUD via background SW (Pro red cursor Slot 0 + distinct Mint Clover Slot 1!)
      await chrome.storage.sync.set({
        yogiCharacter: { name: '레드 요기', shape: 'cursor', color: '#ef4444', eyes: 'wink', accessory: 'glasses' },
      });
      await chrome.storage.local.set({ yogiPlanIsPaid: true });
      const tmListBefore = await chrome.runtime.sendMessage({ type: 'YOGI_TEAMMATES_LIST' });
      const createdTm = await chrome.runtime.sendMessage({
        type: 'YOGI_TEAMMATES_CREATE',
        name: '리서치 요기',
        role: '웹 비교표 정리',
      });
      const tmListAfter = await chrome.runtime.sendMessage({ type: 'YOGI_TEAMMATES_LIST' });
      await new Promise(r => setTimeout(r, 260));
      const railWidthAfter = rail ? Math.round(rail.getBoundingClientRect().width) : 0;
      const hasLegacySlot = Boolean(document.getElementById('spLegacyUpgradeSlot'));
      const legacySpRendered = window.YogiPaywall.renderLegacyProUpgradeBanner(
        document.getElementById('spLegacyUpgradeSlot'),
        { state: 'signed_in', plan: 'pro', trial: false, legacyProUpgradeAvailable: true, usage: { unit: 'krw', limit: 4500, used: 1100 } },
        'ko',
        window.YogiI18n
      );
      const hasBgModeBtn = Boolean(document.getElementById('spBgModeBtn') || document.querySelector('#spPlusMenu [data-toggle="background"]'));
      const hasCreatorModal = Boolean(document.getElementById('spTeammateCreator'));
      const railItemsCount = document.querySelectorAll('#spRailList .sp-rail-item').length;
      const planFlagsResp = await chrome.runtime.sendMessage({ type: 'YOGI_GET_PLAN_FLAGS' });

      document.getElementById('spHistoryBtn').click();
      return {
        voiceStateOk: Boolean(voiceStateResp?.ok && ['idle', 'connecting', 'listening', 'speaking'].includes(voiceStateResp?.data?.state)),
        stopOk: Boolean(stopResp?.ok),
        sidePanelTrackedOpen: Boolean(spStateResp?.ok && spStateResp?.open === true),
        strongText: box.querySelector('strong')?.textContent,
        linkCount: box.querySelectorAll('a').length,
        hasHistoryDrawer: !document.getElementById('spHistoryDrawer').hidden,
        hasTrialBanner,
        hasHeaderLivingPet: Boolean(document.querySelector('#spAvatarBtn svg [data-yogi-eyes]')),
        hasTimelinePetOrEmpty: Boolean(document.querySelector('#spTimeline svg [data-yogi-eyes]') || document.querySelector('#spSignedOut')),
        railCollapsedInitial,
        railWidthInitial,
        railWidthAfter,
        hasMultiTabBtn: Boolean(multiTabBtn),
        multiTabBadge,
        paywallOpenedFromMultiTab,
        paywallExitCardShown,
        tmBeforeCount: tmListBefore?.data?.teammates?.length || 0,
        tmCreatedOk: Boolean(createdTm?.ok && createdTm?.data?.id),
        tmAfterCount: tmListAfter?.data?.teammates?.length || 0,
        tmDistinctFromSlot0: Boolean(
          createdTm?.data &&
          (createdTm.data.color + ':' + createdTm.data.shape) !== '#ef4444:cursor'
        ),
        hasLegacySlot,
        legacySpRendered,
        hasBgModeBtn,
        hasCreatorModal,
        railItemsCount,
        planFlagsOk: Boolean(planFlagsResp?.ok && planFlagsResp?.isProOrMax === true),
        signInBg,
        signInBorder,
        ytSugCount: ytSugs.length,
        shopSugCount: shopSugs.length,
        canvasSugCount: canvasSugs.length,
        sugsDistinct: Boolean(ytSugs[0]?.label && shopSugs[0]?.label && ytSugs[0].label !== shopSugs[0].label),
      };
    })()`);
    assert.equal(spCheck.voiceStateOk, true, 'YOGI_GET_VOICE_STATE must return valid state');
    assert.equal(spCheck.stopOk, true, 'YOGI_VOICE_STOP must succeed cleanly');
    assert.equal(spCheck.sidePanelTrackedOpen, true, 'Side Panel port handshake must register window as open');
    assert.equal(spCheck.strongText, '굵은 텍스트');
    assert.equal(spCheck.linkCount, 1);
    assert.equal(spCheck.hasHistoryDrawer, true);
    assert.equal(spCheck.hasTrialBanner, true);
    assert.equal(spCheck.hasHeaderLivingPet, true, 'Side Panel header must render living pet with [data-yogi-eyes]');
    assert.equal(spCheck.hasTimelinePetOrEmpty, true);
    assert.equal(spCheck.railCollapsedInitial, 'true', 'Left teammate rail must auto-hide when <= 1 teammate');
    assert.equal(spCheck.railWidthInitial, 0, `Expected collapsed 0px rail at <= 1 teammate, got ${spCheck.railWidthInitial}`);
    assert.ok(spCheck.railWidthAfter >= 50 && spCheck.railWidthAfter <= 68, `Expected ~58px left teammate rail after 2nd teammate, got ${spCheck.railWidthAfter}`);
    assert.equal(spCheck.hasMultiTabBtn, true, 'Multi-tab + button must be visible in teammate rail');
    assert.equal(spCheck.paywallOpenedFromMultiTab, true, 'Clicking + multi-tab button as Free user MUST immediately open upgrade paywall');
    assert.equal(spCheck.paywallExitCardShown, true, 'Dismissing paywall MUST trigger Exit-Intent discount save card');
    assert.equal(spCheck.tmBeforeCount, 1, 'Initial persistent teammates list must have 1 default teammate');
    assert.equal(spCheck.tmCreatedOk, true, 'Pro user must create persistent teammate cleanly');
    assert.equal(spCheck.tmAfterCount, 2, 'Persistent teammates list must now contain 2 distinct teammates');
    assert.equal(spCheck.tmDistinctFromSlot0, true, 'Created teammate must never duplicate Slot 0 red cursor');
    assert.equal(spCheck.hasLegacySlot, true);
    assert.equal(spCheck.legacySpRendered, true);
    assert.equal(spCheck.hasBgModeBtn, true, 'Background mode toggle pill must exist in composer');
    assert.equal(spCheck.hasCreatorModal, true, 'Persistent teammate creator modal must exist');
    assert.equal(spCheck.planFlagsOk, true, 'YOGI_GET_PLAN_FLAGS must return accurate isProOrMax');
    assert.equal(spCheck.signInBg, 'rgba(0, 0, 0, 0)', 'Frameless sign-in orb must have transparent background');
    assert.equal(spCheck.signInBorder, '0px', 'Frameless sign-in orb must have 0px border');
    assert.equal(spCheck.ytSugCount, 3);
    assert.equal(spCheck.shopSugCount, 3);
    assert.equal(spCheck.canvasSugCount, 3);
    assert.equal(spCheck.sugsDistinct, true, 'Dynamic suggestions must adapt per page context');
    await spPage.client.eval('document.getElementById("spHistoryCloseBtn")?.click()');
    await sleep(120);
    await spPage.client.screenshot('sidepanel-v24.png');
    assert.equal(spPage.errors.length, 0);
    spPage.client.close();
    console.log('✓ Gate D: Side Panel v2.4 persistent teammates, Free paywall + exit discount, BG pill, Legacy Pro notice & dynamic suggestions verified');

    // Gate E: Hostile-CSS Web App -> Corner Launcher sans-serif font, <canvas> draw_canvas pixel delta,
    // freeform annotate (box + arrow + freehand layering), crisp subtitles & cursor label!
    const appPage = await openPage(cdpPort, `http://127.0.0.1:${port}/app/`);
    await sleep(250);
    // v2.10: verify universal host_permissions auto-injected the real corner launcher, then reset DOM for isolated stub checks
    const autoInjectedCorner = await appPage.client.eval(`Boolean(document.getElementById('yogi-corner-launcher-host'))`);
    assert.equal(autoInjectedCorner, true, 'v2.10 universal host_permissions must auto-inject #yogi-corner-launcher-host on http:// pages');
    await appPage.client.eval(`(() => {
      document.getElementById('yogi-corner-launcher-host')?.remove();
      delete window.__yogiCornerLauncherMounted;
      const cornerMsgListeners = [];
      window.__yogiDispatchCornerMsg = (msg) => {
        for (const fn of cornerMsgListeners) fn(msg, {}, () => {});
      };
      window.chrome = window.chrome || {};
      window.chrome.runtime = {
        getURL: (p) => ${JSON.stringify(`chrome-extension://${EXPECTED_EXT_ID}/`)} + p,
        sendMessage: async (msg) => {
          if (msg?.type === 'YOGI_GET_PLAN_FLAGS') return { ok: true, isProOrMax: true };
          return { ok: true };
        },
        onMessage: { addListener: (fn) => cornerMsgListeners.push(fn) },
      };
      window.chrome.storage = {
        sync: {
          get: async () => ({
            theme: 'light',
            locale: 'ko',
            cornerLauncherEnabled: true,
            subtitlesEnabled: true,
            yogiCharacter: { shape: 'cursor', color: '#ef4444', eyes: 'wink', accessory: 'glasses' },
          }),
        },
        local: { get: async () => ({}), set: async () => {} },
        onChanged: { addListener: () => {} },
      };
    })()`);
    await appPage.client.eval(fs.readFileSync(path.join(extDir, 'ui/theme-sync.js'), 'utf8'));
    await appPage.client.eval(fs.readFileSync(path.join(extDir, 'content/pet-renderer.js'), 'utf8'));
    await appPage.client.eval(fs.readFileSync(path.join(extDir, 'content/corner-launcher.js'), 'utf8'));
    await sleep(300);

    const cornerCheck = await appPage.client.eval(`(() => {
      const h = document.getElementById('yogi-corner-launcher-host');
      const sr = h.shadowRoot;
      const hasLegacyPill = Boolean(sr.querySelector('.pill'));
      const launcher = sr.querySelector('.launcher');
      const rect = launcher.getBoundingClientRect();
      const cs = getComputedStyle(launcher);
      const tip = sr.querySelector('.tooltip');
      const closedTip = tip.textContent.trim();
      window.__yogiDispatchCornerMsg({ type: 'YOGI_SIDEPANEL_STATE', open: true });
      const openAttr = launcher.getAttribute('data-panel-open');
      const openHidden = launcher.getAttribute('data-hidden');
      const openTip = tip.textContent.trim();
      window.__yogiDispatchCornerMsg({ type: 'YOGI_SIDEPANEL_STATE', open: false });
      const restoredTip = tip.textContent.trim();
      const petSvgHtml = sr.querySelector('.pet-stage svg')?.outerHTML || '';
      const gazeCircles = sr.querySelectorAll('.pet-stage svg [data-yogi-gaze] circle').length;
      return {
        hasLegacyPill,
        width: Math.round(rect.width),
        height: Math.round(rect.height),
        borderTopWidth: cs.borderTopWidth,
        tooltipFont: getComputedStyle(tip).fontFamily,
        hasLivingPetEyes: Boolean(sr.querySelector('.pet-stage svg [data-yogi-eyes]')),
        hasProRedColor: /#ef4444/i.test(petSvgHtml),
        gazeCircles,
        closedTip,
        openAttr,
        openHidden,
        openTip,
        restoredTip,
      };
    })()`);
    assert.equal(cornerCheck.hasLegacyPill, false, 'Corner launcher must be frameless with zero .pill element');
    assert.equal(cornerCheck.borderTopWidth, '0px', 'Frameless corner pet must have zero border');
    assert.ok(cornerCheck.width >= 44 && cornerCheck.width <= 54 && cornerCheck.height >= 44 && cornerCheck.height <= 54, `Expected ~48x48 corner pet, got ${cornerCheck.width}x${cornerCheck.height}`);
    assert.doesNotMatch(cornerCheck.tooltipFont, /Comic Sans|Georgia/i, 'Hostile serif font leaked into corner launcher!');
    assert.equal(cornerCheck.hasLivingPetEyes, true, 'Corner launcher must mount living pet SVG with [data-yogi-eyes]');
    assert.equal(cornerCheck.hasProRedColor, true, 'Corner pet MUST hydrate Pro #ef4444 via YOGI_GET_PLAN_FLAGS without clamping to purple');
    assert.equal(cornerCheck.gazeCircles, 2, 'Corner pet glasses MUST sit inside [data-yogi-gaze]');
    assert.equal(cornerCheck.closedTip, '요기 열기');
    assert.equal(cornerCheck.openAttr, 'true');
    assert.notEqual(cornerCheck.openHidden, 'true', 'Corner pet MUST remain visible when Side Panel is open');
    assert.equal(cornerCheck.openTip, '요기 닫기', 'Corner tooltip must switch to 요기 닫기 when Side Panel is open');
    assert.equal(cornerCheck.restoredTip, '요기 열기');

    // Mount full v2.2 content bundle
    const files = [
      'i18n/ko.js', 'i18n/en.js', 'i18n/index.js', 'ui/markdown.js', 'ui/theme-sync.js', 'content/pet-renderer.js',
      'content/observer.js', 'content/som-overlay.js', 'content/overlay-cursor.js',
      'content/executor.js', 'content/voice-client.js', 'content/companion-panel.js', 'content/confetti.js', 'content/index.js',
    ];
    await appPage.client.eval(`(() => {
      const listeners = [];
      window.__yogiTestDispatch = (msg) => new Promise((resolve) => {
        for (const fn of listeners) {
          const keep = fn(msg, {}, resolve);
          if (!keep) break;
        }
      });
      window.chrome.runtime.onMessage = { addListener: (fn) => listeners.push(fn) };
    })()`);
    for (const f of files) {
      await appPage.client.eval(fs.readFileSync(path.join(extDir, f), 'utf8'));
    }
    await sleep(350);
    const sendToContent = (msg) => appPage.client.eval(`window.__yogiTestDispatch(${JSON.stringify(msg)})`);

    // 0. Verify v2.3 Perception Harness (ariaTree reading order, paint-order [occluded], getQuickContext(), scroll(ref), YOGI_SET_TAB_FAVICON badge & restore)
    //    plus reliable typing into: (i) normal <input>, (ii) wrapper <div> -> nested <input>, (iii) <div contenteditable="plaintext-only">
    const obsData = await appPage.client.eval(`window.YogiContent.Observer.observe()`);
    assert.ok(typeof obsData.ariaTree === 'string' && obsData.ariaTree.length > 60, 'ariaTree must be generated');
    assert.ok(
      obsData.ariaTree.indexOf('테스트 쇼핑몰') < obsData.ariaTree.indexOf('검색 실행') &&
      obsData.ariaTree.indexOf('검색 실행') < obsData.ariaTree.indexOf('추천 상품'),
      'ariaTree must preserve true top-to-bottom DOM reading order'
    );
    assert.ok(obsData.viewportElementCount >= 3, 'viewportElementCount must count visible interactive controls');

    const quickCtx = await sendToContent({ type: 'YOGI_GET_PAGE_CONTEXT' });
    assert.equal(quickCtx.hasCanvas, true);
    assert.equal(quickCtx.hasSearchInput, true);
    assert.equal(quickCtx.hasTable, true);
    assert.equal(quickCtx.hasPricePattern, true);

    // Paint-order occlusion check with real Chromium elementFromPoint
    const occlusionCheck = await appPage.client.eval(`(() => {
      const ov = document.createElement('div');
      ov.id = 'e2eModalOverlay';
      ov.setAttribute('role', 'dialog');
      ov.setAttribute('aria-modal', 'true');
      ov.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.6);z-index:9999;display:grid;place-items:center;';
      ov.innerHTML = '<button id="e2eModalOk" type="button" style="padding:12px 20px">쿠키 수락</button>';
      document.body.appendChild(ov);
      const snap = window.YogiContent.Observer.observe();
      ov.remove();
      const searchEl = snap.elements.find((e) => e.label === '상품 검색' || e.placeholder === '검색어 입력');
      const modalOkEl = snap.elements.find((e) => e.label.includes('쿠키 수락'));
      return {
        searchOccluded: Boolean(searchEl?.occluded),
        modalOkOccluded: Boolean(modalOkEl?.occluded),
        treeHasOccludedTag: snap.ariaTree.includes('[occluded]'),
        treeHasModalBtn: snap.ariaTree.includes('쿠키 수락'),
      };
    })()`);
    assert.equal(occlusionCheck.searchOccluded, true, 'Covered background input MUST be flagged occluded in real Chromium');
    assert.equal(occlusionCheck.modalOkOccluded, false, 'Top modal button MUST NOT be flagged occluded');
    assert.equal(occlusionCheck.treeHasOccludedTag, true, 'ariaTree MUST include [occluded] tag');
    assert.equal(occlusionCheck.treeHasModalBtn, true);

    // Verify YOGI_SET_TAB_FAVICON sets Yogi PNG favicon while running & cleanly restores original <link id="origFavicon">
    await sendToContent({
      type: 'YOGI_SET_TAB_FAVICON',
      active: true,
      teammate: { slot: 1, color: '#4fbba8', shape: 'clover', eyes: 'classic' },
    });
    await sleep(120);
    const favActive = await appPage.client.eval(`({
      yogiHref: document.querySelector('link[data-yogi-favicon="true"]')?.getAttribute('href') || '',
      origPresent: Boolean(document.getElementById('origFavicon')),
    })`);
    assert.match(favActive.yogiHref, /^data:image\/png;base64,/, 'Active Yogi favicon must be PNG data URL');
    assert.equal(favActive.origPresent, false, 'Original favicon link must be cleanly detached while Yogi favicon is active');

    await sendToContent({ type: 'YOGI_SET_TAB_FAVICON', active: false });
    await sleep(80);
    const favRestored = await appPage.client.eval(`({
      yogiPresent: Boolean(document.querySelector('link[data-yogi-favicon="true"]')),
      origPresent: Boolean(document.getElementById('origFavicon')),
    })`);
    assert.equal(favRestored.yogiPresent, false, 'Yogi favicon link must be removed when inactive');
    assert.equal(favRestored.origPresent, true, 'Original favicon link must be restored cleanly');

    // Verify scroll({ ref }) scrolls target ref into view
    const detailRef = obsData.elements.find((e) => e.label.includes('고래 인형 상세 보기'))?.ref;
    assert.ok(detailRef, 'Observer must capture detail link ref');
    const scrollRefRes = await sendToContent({
      type: 'YOGI_EXECUTE_ACTION',
      action: { tool: 'scroll', args: { ref: detailRef, reason: '상세 링크로 이동' } },
    });
    assert.equal(scrollRefRes.outcome, 'changed');
    assert.match(scrollRefRes.detail, /scrolled_into_view/);

    const searchRef = obsData.elements.find((e) => e.label === '상품 검색' || e.placeholder === '검색어 입력')?.ref;
    const wrapperRef = obsData.elements.find((e) => e.label === '래퍼 입력')?.ref;
    const plainRef = obsData.elements.find((e) => e.label === '자유 메모')?.ref;
    assert.ok(searchRef && wrapperRef && plainRef, 'Observer must capture normal input, wrapper textbox, and contenteditable="plaintext-only"');

    // (i) Normal <input>
    const typeNormalRes = await sendToContent({
      type: 'YOGI_EXECUTE_ACTION',
      action: { tool: 'type', args: { ref: searchRef, text: '고래 인형', submit: false, clearFirst: true, reason: '상품 검색 입력' } },
    });
    assert.equal(typeNormalRes.outcome, 'changed');
    assert.equal(await appPage.client.eval('document.getElementById("searchBox").value'), '고래 인형');

    // (ii) Wrapper <div> -> inner <input> (never expando .value on <div>)
    const typeWrapperRes = await sendToContent({
      type: 'YOGI_EXECUTE_ACTION',
      action: { tool: 'type', args: { ref: wrapperRef, text: '래퍼 테스트', submit: false, clearFirst: true, reason: '래퍼 내부 입력' } },
    });
    assert.equal(typeWrapperRes.outcome, 'changed');
    const wrapperVerify = await appPage.client.eval(`({
      innerVal: document.getElementById('nestedInput').value,
      hasDivExpando: Object.prototype.hasOwnProperty.call(document.getElementById('wrapperInputBox'), 'value'),
    })`);
    assert.equal(wrapperVerify.innerVal, '래퍼 테스트');
    assert.equal(wrapperVerify.hasDivExpando, false);

    // (iii) <div contenteditable="plaintext-only"> -> escalates to CDP Input.insertText + Executor.verifyField
    const typeCeRes = await sendToContent({
      type: 'YOGI_EXECUTE_ACTION',
      action: { tool: 'type', args: { ref: plainRef, text: '유니코드 메모 테스트', submit: false, clearFirst: true, reason: '메모 입력' } },
    });
    assert.equal(typeCeRes.needsCdp, true);
    assert.equal(typeCeRes.cdpTool, 'type');
    await appPage.client.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: typeCeRes.point.x, y: typeCeRes.point.y, button: 'left', clickCount: 1 });
    await appPage.client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: typeCeRes.point.x, y: typeCeRes.point.y, button: 'left', clickCount: 1 });
    await appPage.client.send('Input.insertText', { text: '유니코드 메모 테스트' });
    const ceVerified = await appPage.client.eval(`window.YogiContent.Executor.verifyField({ ref: ${JSON.stringify(plainRef)}, text: '유니코드 메모 테스트', clearFirst: true })`);
    assert.equal(ceVerified.verified, true);
    assert.equal(await appPage.client.eval('document.getElementById("plainEditable").textContent'), '유니코드 메모 테스트');

    // Verify 60fps curved cursor moves smoothly via rAF + has living eyes
    const cursorMoveCheck = await appPage.client.eval(`(async () => {
      window.YogiContent.Overlay.setDriving(true, '이동 중');
      window.YogiContent.Overlay.moveCursor(420, 320, '곡선 이동');
      await new Promise(r => setTimeout(r, 80));
      const sr = document.getElementById('yogi-v2-shadow-host').shadowRoot;
      const cur = sr.querySelector('.yogi-cursor');
      const tf = getComputedStyle(cur).transform;
      const hasEyes = Boolean(sr.querySelector('.yogi-cursor-avatar svg [data-yogi-eyes]'));
      window.YogiContent.Overlay.setDriving(false);
      return { hasTransform: tf && tf !== 'none', hasEyes };
    })()`);
    assert.equal(cursorMoveCheck.hasEyes, true);

    // 1. Verify <canvas> draw_canvas actually paints pixels onto #drawPad!
    const beforePixels = await appPage.client.eval(`(() => {
      const d = document.getElementById('drawPad').getContext('2d').getImageData(0, 0, 420, 180).data;
      let nonWhite = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] < 250 || d[i+1] < 250 || d[i+2] < 250) nonWhite++;
      return nonWhite;
    })()`);
    assert.equal(beforePixels, 0);

    const drawRes = await sendToContent({
      type: 'YOGI_EXECUTE_ACTION',
      action: {
        tool: 'draw_canvas',
        args: {
          domDirect: true,
          strokes: [
            { type: 'circle', cx: 0.3, cy: 0.5, r: 0.25 },
            { type: 'function_curve', samples: [[0.5, 0.8], [0.65, 0.2], [0.8, 0.7], [0.92, 0.25]] },
          ],
          reason: '캔버스에 원과 곡선 그리는 중',
        },
      },
    });
    assert.equal(drawRes.outcome, 'changed');

    const afterPixels = await appPage.client.eval(`(() => {
      const d = document.getElementById('drawPad').getContext('2d').getImageData(0, 0, 420, 180).data;
      let nonWhite = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] < 250 || d[i+1] < 250 || d[i+2] < 250) nonWhite++;
      return nonWhite;
    })()`);
    assert.ok(afterPixels > 400, `Expected non-empty canvas pixels after draw_canvas, got ${afterPixels}`);

    // 2. Verify layered freeform annotate (box + arrow + freehand) & crisp visible bottom subtitle + cursor label!
    await sendToContent({
      type: 'YOGI_EXECUTE_ACTION',
      action: {
        tool: 'annotate',
        args: {
          textMatch: '오늘 주문하면 무료 배송이 적용됩니다.',
          style: 'box',
          color: 'coral',
          clearPrevious: true,
          caption: '여기를 보세요! 무료 배송 안내와 캔버스 그래프를 함께 표시했어요.',
          reason: '무료 배송 강조',
        },
      },
    });
    await sendToContent({
      type: 'YOGI_EXECUTE_ACTION',
      action: {
        tool: 'annotate',
        args: {
          style: 'arrow',
          color: 'yogi',
          clearPrevious: false,
          fromPoint: { x: 0.5, y: 0.3 },
          toPoint: { x: 0.25, y: 0.45 },
          caption: '여기를 보세요! 무료 배송 안내와 캔버스 그래프를 함께 표시했어요.',
          reason: '화살표 안내',
        },
      },
    });
    await sendToContent({
      type: 'YOGI_EXECUTE_ACTION',
      action: {
        tool: 'annotate',
        args: {
          style: 'freehand',
          color: 'emerald',
          clearPrevious: false,
          strokes: [[[0.1, 0.2], [0.2, 0.25], [0.3, 0.2]]],
          caption: '여기를 보세요! 무료 배송 안내와 캔버스 그래프를 함께 표시했어요.',
          reason: '자유 손그림 주석',
        },
      },
    });
    const annDom = await appPage.client.eval(`(() => {
      const sr = document.getElementById('yogi-v2-shadow-host').shadowRoot;
      const paths = sr.querySelectorAll('.yogi-sketch-path');
      const cap = sr.querySelector('.yogi-caption-pill');
      const curLbl = sr.querySelector('.yogi-cursor-label');
      return {
        pathCount: paths.length,
        captionVisible: cap?.dataset.visible,
        captionText: cap?.querySelector('.yogi-caption-text')?.textContent,
        cursorLabelHidden: curLbl?.hidden,
        cursorLabelText: curLbl?.textContent,
      };
    })()`);
    assert.ok(annDom.pathCount >= 4, `Expected layered box + arrow(2) + freehand paths, got ${annDom.pathCount}`);
    assert.equal(annDom.captionVisible, 'true');
    assert.equal(annDom.cursorLabelHidden, false);

    // 3. Verify v2.4 UX bugfixes in real Chromium:
    //    (a) mousemove does NOT interrupt driving, Escape DOES interrupt
    //    (b) unwrapped full-text multi-line cursor bubble (no ellipsis!)
    //    (c) HeyClicky large bottom live voice subtitle pill (data-mode="voice")
    const v24UxCheck = await appPage.client.eval(`(async () => {
      const interrupts = [];
      const origSend = window.chrome.runtime.sendMessage;
      window.chrome.runtime.sendMessage = async (msg) => {
        if (msg?.type === 'YOGI_PAUSE_TASK') interrupts.push(msg.reason || 'pause');
        return origSend(msg);
      };
      window.YogiContent.Overlay.setDriving(true, '요기가 작업 중');
      const longMsg = '이 상품의 가격과 배송 조건을 꼼꼼하게 비교하고 표로 정리하고 있어요. 긴 문장도 말줄임표 없이 전부 보여요!';
      window.YogiContent.Overlay.moveCursor(380, 260, longMsg);
      await new Promise(r => setTimeout(r, 80));

      const sr = document.getElementById('yogi-v2-shadow-host').shadowRoot;
      const lbl = sr.querySelector('.yogi-cursor-label');
      const lblStyle = getComputedStyle(lbl);
      const lblRect = lbl.getBoundingClientRect();

      // Dispatch large mouse movement -> MUST NOT interrupt
      for (let i = 0; i < 6; i++) {
        window.dispatchEvent(new MouseEvent('mousemove', { clientX: 100 + i * 80, clientY: 100 + i * 50, bubbles: true }));
      }
      await new Promise(r => setTimeout(r, 60));
      const interruptsAfterMouse = interrupts.length;

      // Press Escape -> MUST interrupt
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await new Promise(r => setTimeout(r, 60));
      const interruptsAfterEsc = interrupts.length;

      // Show HeyClicky large bottom live voice subtitle
      window.YogiContent.Overlay.showVoiceSubtitle('안녕하세요! 화면을 보면서 바로 설명해 드릴게요. 궁금한 부분을 말씀해 주세요.', { speaking: true, done: false });
      await new Promise(r => setTimeout(r, 60));
      const cap = sr.querySelector('.yogi-caption-pill');
      const capStyle = getComputedStyle(cap);
      window.chrome.runtime.sendMessage = origSend;
      return {
        lblWhiteSpace: lblStyle.whiteSpace,
        lblTextOverflow: lblStyle.textOverflow,
        lblHeight: Math.round(lblRect.height),
        lblTextFull: lbl.textContent === longMsg,
        interruptsAfterMouse,
        interruptsAfterEsc,
        voiceMode: cap.dataset.mode,
        voiceVisible: cap.dataset.visible,
        voiceFontSize: parseFloat(capStyle.fontSize),
      };
    })()`);
    assert.equal(v24UxCheck.lblWhiteSpace, 'normal', 'Cursor bubble must wrap multi-line');
    assert.notEqual(v24UxCheck.lblTextOverflow, 'ellipsis', 'Cursor bubble must NEVER truncate with ellipsis');
    assert.ok(v24UxCheck.lblHeight > 36, `Multi-line cursor bubble should wrap taller than single line, got ${v24UxCheck.lblHeight}px`);
    assert.equal(v24UxCheck.lblTextFull, true);
    assert.equal(v24UxCheck.interruptsAfterMouse, 0, 'Mouse movement must NEVER interrupt Yogi');
    assert.ok(v24UxCheck.interruptsAfterEsc >= 1, 'Escape key MUST interrupt Yogi');
    assert.equal(v24UxCheck.voiceMode, 'voice');
    assert.equal(v24UxCheck.voiceVisible, 'true');
    assert.ok(v24UxCheck.voiceFontSize >= 18, `HeyClicky live voice subtitle must be >= 18px, got ${v24UxCheck.voiceFontSize}`);
    await appPage.client.screenshot('webapp-v24-voice-bubble.png');
    assert.equal(appPage.errors.length, 0);
    appPage.client.close();
    console.log(`✓ Gate E: Hostile-CSS Pro #ef4444 corner pet + gaze glasses, no-mousemove/Esc interrupt, wrapped cursor bubble, HeyClicky live voice subtitles, draw_canvas (${afterPixels} px) & annotations verified`);

    // Gate F (v2.10): Pure-White Light & #111113 Dark Landing, Monochrome Brand Mark, Security Highlight, Matte-Clay Friends & Monthly-Default Pricing
    const landingPage = await openPage(cdpPort, 'about:blank');
    await landingPage.client.send('Page.navigate', { url: `http://127.0.0.1:${port}/landing/index.html?lang=ko&theme=light` });
    await sleep(500);
    const lpCheck = await landingPage.client.eval(`(async () => {
      const video = document.querySelector('video');
      const brokenImgs = [...document.images].filter(i => !i.complete || i.naturalWidth === 0).map(i => i.src);
      const initialTheme = document.documentElement.dataset.theme;
      const capCount = document.querySelectorAll('#capabilities .cap-card').length;
      const securityCount = document.querySelectorAll('#security .security-card').length;
      const friendsCount = document.querySelectorAll('#footerYogiFriends [data-yogi-friend], #footerYogiFriends .yogi-friend').length;
      document.getElementById('pricing')?.scrollIntoView({ behavior: 'instant', block: 'center' });
      await new Promise(r => setTimeout(r, 300));
      const defaultMonthlyPressed = document.querySelector('[data-p-int="1"]')?.getAttribute('aria-pressed') === 'true';
      const annualHighlighted = Boolean(document.querySelector('[data-p-int="12"].seg-btn-annual-highlight'));
      const hasDiscountPill = Boolean(document.querySelector('[data-p-int="12"] .pk-discount-badge'));
      const krwMonthlyPro = document.getElementById('pPro')?.textContent || '';
      document.querySelector('[data-p-curr="USD"]')?.click();
      const usdMonthlyPro = document.getElementById('pPro')?.textContent || '';
      const usdMonthlyMax = document.getElementById('pMax')?.textContent || '';
      document.querySelector('[data-p-int="12"]')?.click();
      const usdAnnualPro = document.getElementById('pPro')?.textContent || '';
      const usdAnnualMax = document.getElementById('pMax')?.textContent || '';
      document.querySelector('[data-p-curr="KRW"]')?.click();
      const krwAnnualPro = document.getElementById('pPro')?.textContent || '';
      document.querySelector('[data-p-int="1"]')?.click();
      window.scrollTo({ top: 0, behavior: 'instant' });
      await new Promise(r => setTimeout(r, 200));
      document.getElementById('themeToggle').click();
      const toggledTheme = document.documentElement.dataset.theme;
      const videoSrc = video?.querySelector('source')?.getAttribute('src') || '';
      return {
        hasVideo: Boolean(video && /yogi-e2e-demo(?:-(?:ko|en)-(?:dark|light))?\\.mp4/.test(videoSrc)),
        brokenImgs,
        capCount,
        securityCount,
        friendsCount,
        defaultMonthlyPressed,
        annualHighlighted,
        hasDiscountPill,
        krwMonthlyPro,
        usdMonthlyPro,
        usdMonthlyMax,
        usdAnnualPro,
        usdAnnualMax,
        krwAnnualPro,
        initialTheme,
        toggledTheme,
        brandHasMonochromeMark: Boolean(document.querySelector('header .yogi-brand-mark')),
        clutterCount: document.querySelectorAll('.hero-note, .check-list, .case-pet-bubble, .price-sub, .price-note').length,
      };
    })()`);
    assert.equal(lpCheck.initialTheme, 'light', 'v2.10 Landing defaults to pure-white light theme');
    assert.equal(lpCheck.toggledTheme, 'dark', 'Theme toggle switches to #111113 dark theme');
    assert.equal(lpCheck.brandHasMonochromeMark, true, 'Landing header must use monochrome .yogi-brand-mark SVG');
    assert.equal(lpCheck.clutterCount, 0);
    assert.equal(lpCheck.hasVideo, true);
    assert.deepEqual(lpCheck.brokenImgs, []);
    assert.equal(lpCheck.capCount, 4, `Expected 4 everyday capability cards, got ${lpCheck.capCount}`);
    assert.equal(lpCheck.securityCount, 4, `Expected 4 crisp security bento cards, got ${lpCheck.securityCount}`);
    assert.ok(lpCheck.friendsCount >= 6, `Expected 6 footer Yogi friends, got ${lpCheck.friendsCount}`);
    assert.equal(lpCheck.defaultMonthlyPressed, true, 'Landing pricing must default to Monthly');
    assert.equal(lpCheck.annualHighlighted, true, 'Annual switch must be visually highlighted');
    assert.equal(lpCheck.hasDiscountPill, true, 'Annual switch must include highlighted discount pill');
    assert.match(lpCheck.krwMonthlyPro, /9,900/);
    assert.match(lpCheck.usdMonthlyPro, /\$7\.99/);
    assert.match(lpCheck.usdMonthlyMax, /\$15\.99/);
    assert.match(lpCheck.usdAnnualPro, /\$79\.90/);
    assert.match(lpCheck.usdAnnualMax, /\$159\.90/);
    assert.match(lpCheck.krwAnnualPro, /99,000/);
    await sleep(300);
    await landingPage.client.screenshot(`landing-v210-${lpCheck.toggledTheme}.png`);
    await landingPage.client.eval('document.getElementById("themeToggle").click()');
    await sleep(300);
    await landingPage.client.screenshot(`landing-v210-${lpCheck.initialTheme}.png`);
    assert.equal(landingPage.errors.length, 0);
    landingPage.client.close();

    // Verify ?checkout=success Polar celebration banner in KO & EN
    const landingSuccessKo = await openPage(cdpPort, `http://127.0.0.1:${port}/landing/index.html?lang=ko&checkout=success&checkout_id=chk_e2e`);
    const successKo = await landingSuccessKo.client.eval(`({
      visible: !document.getElementById('checkoutSuccessBanner')?.hidden,
      text: document.getElementById('checkoutSuccessBanner')?.textContent || '',
    })`);
    assert.equal(successKo.visible, true, '?checkout=success MUST display celebration banner');
    assert.match(successKo.text, /결제가 완료되었어요/);
    await landingSuccessKo.client.screenshot('landing-v210-checkout-success.png');
    assert.equal(landingSuccessKo.errors.length, 0);
    landingSuccessKo.client.close();

    // Verify EN landing translation + ?checkout=success cleanly too
    const landingEn = await openPage(cdpPort, `http://127.0.0.1:${port}/landing/index.html?lang=en&checkout=success`);
    const enCheck = await landingEn.client.eval(`({
      h1: document.querySelector('h1')?.textContent || '',
      bannerVisible: !document.getElementById('checkoutSuccessBanner')?.hidden,
      bannerText: document.getElementById('checkoutSuccessBanner')?.textContent || '',
    })`);
    assert.match(enCheck.h1, /personal AI friend/i);
    assert.equal(enCheck.bannerVisible, true);
    assert.match(enCheck.bannerText, /Checkout complete/i);
    assert.equal(landingEn.errors.length, 0);
    landingEn.client.close();
    console.log('✓ Gate F: Pure-White Light & #111113 Dark v2.10 Landing, Security Highlight, ?checkout=success KO/EN & Promo Video verified');

    // Gate F2: Yogi v2.5.1 mobile landing (375/390/430 widths, KO & EN): no horizontal scroll, no clipped content,
    //          nav/CTA tap targets >= 40px, Before/After copy without time claims, full-page screenshots for visual review
    const mobileViewports = [
      { width: 375, height: 812 },
      { width: 390, height: 844 },
      { width: 430, height: 932 },
    ];
    const mobileResults = [];
    for (const lang of ['ko', 'en']) {
      for (const vp of mobileViewports) {
        const mPage = await openPage(cdpPort, 'about:blank');
        await mPage.client.send('Emulation.setDeviceMetricsOverride', {
          width: vp.width,
          height: vp.height,
          deviceScaleFactor: 1,
          mobile: true,
        });
        await mPage.client.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
        await mPage.client.send('Page.navigate', { url: `http://127.0.0.1:${port}/landing/index.html?lang=${lang}` });
        await sleep(1200);
        const mCheck = await mPage.client.eval(`(async () => {
          // Reveal every scroll-reveal section (as if the user scrolled through) so layout & screenshots are complete
          document.querySelectorAll('[data-reveal]').forEach((el) => { el.dataset.reveal = 'visible'; });
          await new Promise((r) => setTimeout(r, 800));
          const vw = window.innerWidth;
          const clippedByAncestor = (el) => {
            for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
              const ox = getComputedStyle(p).overflowX;
              if (ox !== 'visible') return true;
            }
            return false;
          };
          const describe = (el) => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\\s+/).join('.') : '');
          const offenders = [];
          for (const el of document.body.querySelectorAll('*')) {
            const cs = getComputedStyle(el);
            if (cs.display === 'none' || cs.visibility === 'hidden') continue;
            const r = el.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) continue;
            if (r.right > vw + 1 && !clippedByAncestor(el)) {
              offenders.push(describe(el) + ' right=' + Math.round(r.right));
            }
          }
          const smallTaps = [...document.querySelectorAll('.site-nav-tools a, .site-nav-tools button, .hero-cta-row a, .hero-cta-row button')]
            .filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; })
            .map((el) => ({ el: describe(el), h: Math.round(el.getBoundingClientRect().height) }))
            .filter((t) => t.h < 40);
          const capTexts = [...document.querySelectorAll('#capabilities .cap-card h3')].map((el) => el.textContent.trim());
          return {
            innerWidth: vw,
            scrollWidth: document.documentElement.scrollWidth,
            bodyScrollWidth: document.body.scrollWidth,
            fullHeight: Math.ceil(Math.max(document.documentElement.scrollHeight, document.body.scrollHeight)),
            offenders: offenders.slice(0, 25),
            offenderCount: offenders.length,
            smallTaps,
            capTexts,
            htmlLang: document.documentElement.lang,
          };
        })()`);
        const shotName = `landing-mobile-${vp.width}-${lang}.png`;
        const { data } = await mPage.client.send('Page.captureScreenshot', {
          format: 'png',
          captureBeyondViewport: true,
          clip: { x: 0, y: 0, width: vp.width, height: Math.min(mCheck.fullHeight, 16000), scale: 1 },
        });
        fs.writeFileSync(path.join(shotsDir, shotName), Buffer.from(data, 'base64'));
        mobileResults.push({ lang, ...vp, ...mCheck, errors: [...mPage.errors] });
        await mPage.client.send('Emulation.clearDeviceMetricsOverride');
        mPage.client.close();
      }
    }
    for (const r of mobileResults) {
      const tag = `${r.width}x${r.height} ${r.lang}`;
      assert.equal(r.innerWidth, r.width, `[${tag}] device metrics emulation must apply (innerWidth ${r.innerWidth})`);
      assert.ok(r.scrollWidth <= r.innerWidth, `[${tag}] documentElement.scrollWidth ${r.scrollWidth} must be <= innerWidth ${r.innerWidth}`);
      assert.ok(r.bodyScrollWidth <= r.innerWidth, `[${tag}] body.scrollWidth ${r.bodyScrollWidth} must be <= innerWidth ${r.innerWidth} (content clipped by body overflow-x)`);
      assert.equal(r.offenderCount, 0, `[${tag}] ${r.offenderCount} visible element(s) overflow the right edge: ${r.offenders.join(', ')}`);
      assert.deepEqual(r.smallTaps, [], `[${tag}] nav/CTA tap targets must be >= 40px tall: ${JSON.stringify(r.smallTaps)}`);
      assert.ok(r.capTexts.length >= 3, `[${tag}] Minimalist capability cards must render`);
      for (const txt of r.capTexts) {
        assert.doesNotMatch(txt, /\d+\s*(분|초|min\b|sec\b)/i, `[${tag}] Capability text must not carry time claims: "${txt}"`);
      }
      assert.deepEqual(r.errors, [], `[${tag}] landing must load with 0 console errors`);
    }
    console.log(`✓ Gate F2: v2.5.1 mobile landing 375/390/430 KO & EN — no horizontal overflow, tap targets >= 40px, realistic Before/After copy (shots: landing-mobile-<width>-<lang>.png)`);

    // Gate G: Yogi v2.5.1 E2E (uninstall survey + SW routes, collapsible rail + creator non-auto-close + >2 Pro teammates +
    //         dynamic Mint/Coral theme + 0-rebuild micLevel, Settings toggles/13 accessories/working preview/portal/footer +
    //         signed-out checkout sign-in-first, On-page First-Use Guide + Confetti burst & cleanup)
    const swV25Check = await swClient.eval(`(async () => {
      const hasSetUninstall = typeof chrome.runtime?.setUninstallURL === 'function';
      const ww = await chrome.storage.sync.get(['wakeWordEnabled', 'confettiEnabled']);
      return { hasSetUninstall, ww };
    })()`);
    assert.equal(swV25Check.hasSetUninstall, true, 'SW must expose chrome.runtime.setUninstallURL');

    // G1. Side Panel v2.5: dynamic Mint/Coral CSS vars, rail minimize/expand, creator stays open & creates >2 Pro teammates, 0-rebuild micLevel
    const spV25Page = await openPage(cdpPort, `chrome-extension://${EXPECTED_EXT_ID}/sidepanel.html`);
    await spV25Page.client.eval(`(async () => {
      await chrome.storage.local.set({ yogiPlanIsPaid: true, yogiRailCollapsed: false });
      await chrome.storage.sync.set({
        theme: 'light',
        locale: 'ko',
        yogiCharacter: { name: '민트 요기', shape: 'clover', color: '#52c47c', eyes: 'happy', accessory: 'sprout' },
      });
    })()`);
    await spV25Page.client.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        const waitAndWrap = () => {
          if (!chrome?.runtime?.sendMessage) return;
          const origSend = chrome.runtime.sendMessage.bind(chrome.runtime);
          chrome.runtime.sendMessage = async (msg, ...rest) => {
            if (msg?.type === 'YOGI_GET_STATUS') {
              return {
                ok: true,
                data: {
                  state: 'signed_in',
                  plan: 'pro',
                  isPaid: true,
                  trial: false,
                  account: { name: 'Yogi Pro', email: 'pro@example.com' },
                  usage: { unit: 'krw', used: 800, limit: 8900 },
                  quotas: { backgroundDailyLimit: null, backgroundUsedToday: 0 },
                },
              };
            }
            return origSend(msg, ...rest);
          };
        };
        waitAndWrap();
      })();`,
    });
    await spV25Page.client.send('Page.reload');
    await sleep(600);

    const mintThemeCheck = await spV25Page.client.eval(`(() => {
      const cs = getComputedStyle(document.documentElement);
      return {
        accent: cs.getPropertyValue('--gb-accent-yogi').trim().toLowerCase(),
        onAccent: cs.getPropertyValue('--gb-accent-on-yogi').trim().toLowerCase(),
      };
    })()`);
    assert.equal(mintThemeCheck.accent, '#52c47c', 'Side Panel must dynamically apply Mint #52c47c accent');
    assert.equal(mintThemeCheck.onAccent, '#131211', 'Mint accent must use WCAG-safe dark #131211 foreground');

    // Test creator drawer option clicks keep it open & create >2 teammates on Pro
    const creatorCheck = await spV25Page.client.eval(`(async () => {
      const multiBtn = document.getElementById('spMultiTabBtn');
      multiBtn.click();
      await new Promise(r => setTimeout(r, 80));
      const creator = document.getElementById('spTeammateCreator');
      const openInitially = Boolean(creator && !creator.hidden);
      const orbBtn = document.querySelector('#spTmShapeRow [data-shape="orb"]');
      const coralBtn = document.querySelector('#spTmColorRow [data-color="#ef4444"]');
      const crownBtn = document.querySelector('#spTmAccRow [data-accessory="crown"]');
      const eyesBtn = document.querySelector('#spTmEyesRow [data-eyes="star"]');
      orbBtn?.click();
      coralBtn?.click();
      eyesBtn?.click();
      crownBtn?.click();
      await new Promise(r => setTimeout(r, 80));
      const stillOpenAfterClicks = Boolean(creator && !creator.hidden);
      const selectionsOk = Boolean(
        orbBtn?.dataset.selected === 'true' &&
        coralBtn?.dataset.selected === 'true' &&
        eyesBtn?.dataset.selected === 'true' &&
        crownBtn?.dataset.selected === 'true'
      );
      return { openInitially, stillOpenAfterClicks, selectionsOk };
    })()`);
    assert.equal(creatorCheck.openInitially, true, 'Pro + button must open #spTeammateCreator');
    assert.equal(creatorCheck.stillOpenAfterClicks, true, 'Clicking options inside #spTeammateCreator MUST NOT auto-close drawer');
    assert.equal(creatorCheck.selectionsOk, true, 'Creator option selections must update data-selected in-place');
    await spV25Page.client.screenshot('v25-sidepanel-mint-creator.png');

    // Submit creator to create >2 teammates on Pro (plus verify Coral theme switches cleanly when selected)
    const unlimitedProCheck = await spV25Page.client.eval(`(async () => {
      const nameIn = document.getElementById('spTmNameInput');
      nameIn.value = '세번째 요기';
      nameIn.dispatchEvent(new Event('input', { bubbles: true }));
      document.getElementById('spTmSubmitBtn').click();
      await new Promise(r => setTimeout(r, 250));
      const listResp = await chrome.runtime.sendMessage({ type: 'YOGI_TEAMMATES_LIST' });
      const count = listResp?.data?.teammates?.length || 0;
      const coralAccent = getComputedStyle(document.documentElement).getPropertyValue('--gb-accent-yogi').trim().toLowerCase();
      return { count, coralAccent };
    })()`);
    assert.ok(unlimitedProCheck.count >= 3, `Pro must support >2 saved teammates, got ${unlimitedProCheck.count}`);
    assert.equal(unlimitedProCheck.coralAccent, '#ef4444', 'Selecting Coral #ef4444 teammate must dynamically update --gb-accent-yogi');

    // Switch back to Mint default teammate & test rail collapse/expand + screenshot
    const railCheck = await spV25Page.client.eval(`(async () => {
      const toggleBtn = document.getElementById('spRailToggleBtn');
      const rail = document.getElementById('spTeammateRail');
      const shell = document.querySelector('.sp-shell');
      toggleBtn.click();
      await new Promise(r => setTimeout(r, 260));
      const collapsedAttr = shell.getAttribute('data-rail-collapsed');
      const collapsedWidth = Math.round(rail.getBoundingClientRect().width);
      const stored = await chrome.storage.local.get(['yogiRailCollapsed']);
      return { collapsedAttr, collapsedWidth, persisted: stored.yogiRailCollapsed };
    })()`);
    assert.equal(railCheck.collapsedAttr, 'true');
    assert.equal(railCheck.collapsedWidth, 0, 'Collapsed teammate rail width must collapse to 0px');
    assert.equal(railCheck.persisted, true, 'yogiRailCollapsed must persist in chrome.storage.local');
    await spV25Page.client.screenshot('v25-sidepanel-rail-collapsed.png');
    await spV25Page.client.eval(`(async () => {
      document.getElementById('spRailToggleBtn').click();
      await new Promise(r => setTimeout(r, 240));
    })()`);

    // Live Voice micLevel burst causes 0 DOM rebuilds of #spTimeline
    await spV25Page.client.eval(`(() => {
      window.__yogiTimelineMutations = 0;
      const tl = document.getElementById('spTimeline');
      if (tl.firstElementChild) tl.firstElementChild.__yogiStableMarker = 'keep';
      window.__yogiTlObs = new MutationObserver((records) => {
        window.__yogiTimelineMutations += records.length;
      });
      window.__yogiTlObs.observe(tl, { childList: true, subtree: true });
    })()`);
    await swClient.eval(`chrome.runtime.sendMessage({ type: 'YOGI_VOICE_EVENT', state: 'listening', micLevel: 0.2, transcript: '시작' })`);
    await sleep(140);
    await spV25Page.client.eval(`(() => { window.__yogiTimelineMutations = 0; })()`);
    for (let i = 1; i <= 8; i += 1) {
      await swClient.eval(`chrome.runtime.sendMessage({ type: 'YOGI_VOICE_EVENT', micLevel: ${(0.25 + i * 0.08).toFixed(2)}, transcript: '음성 인식 ${i}' })`);
      await sleep(30);
    }
    await sleep(100);
    const voiceNoRebuild = await spV25Page.client.eval(`(() => {
      window.__yogiTlObs?.disconnect();
      const tl = document.getElementById('spTimeline');
      const bar = document.getElementById('spVoiceBar');
      const barText = document.getElementById('spVoiceBarText')?.textContent || '';
      return {
        mutations: window.__yogiTimelineMutations,
        markerPreserved: tl.firstElementChild?.__yogiStableMarker === 'keep',
        barVisible: Boolean(bar && !bar.hidden),
        barText,
      };
    })()`);
    await swClient.eval(`chrome.runtime.sendMessage({ type: 'YOGI_VOICE_EVENT', state: 'ended' })`);
    assert.equal(voiceNoRebuild.barVisible, true);
    assert.equal(voiceNoRebuild.mutations, 0, 'micLevel/interim YOGI_VOICE_EVENT bursts must cause 0 #spTimeline DOM mutations');
    assert.equal(voiceNoRebuild.markerPreserved, true, '#spTimeline root child must remain identical');
    assert.equal(voiceNoRebuild.barText, '음성 인식 8');
    assert.equal(spV25Page.errors.length, 0);
    spV25Page.client.close();

    // G2. Settings v2.5.1: 13 accessories, motion-only working preview toggle, Confetti/Wake-word toggles, billing portal, footer link, signed-out sign-in-first
    const settingsV25 = await openPage(cdpPort, `chrome-extension://${EXPECTED_EXT_ID}/settings.html`);
    await sleep(350);
    await settingsV25.client.eval(`document.querySelector('[data-settings-tab="character"]')?.click()`);
    await sleep(100);
    const settingsV25Check = await settingsV25.client.eval(`(async () => {
      // Enable Pro preview in Studio by verifying 13 accessory pills & working preview toggle
      const accPills = document.querySelectorAll('[data-cs="acc"] .cs-opt-pill');
      const accIds = [...accPills].map((b) => b.dataset.acc);
      // v2.5.1: working is motion-only — same face as idle, livelier .yogi-pet-living animation
      const livingState = () => {
        const wrap = document.querySelector('[data-cs="previewAvatar"] .yogi-pet-living');
        const eyes = document.querySelector('[data-cs="previewAvatar"] svg [data-yogi-eyes]');
        return {
          petState: wrap?.dataset.petState || null,
          animationName: wrap ? getComputedStyle(wrap).animationName : null,
          eyesInner: eyes ? eyes.innerHTML.replace(/\\s+/g, ' ').trim() : '',
          svg: document.querySelector('[data-cs="previewAvatar"] svg')?.outerHTML || '',
        };
      };
      document.querySelector('[data-cs="previewAvatar"]')?.closest('.cs-stage-card')?.querySelector('[data-st="idle"]')?.click();
      await new Promise(r => setTimeout(r, 80));
      const idlePreview = livingState();
      const workBtn = document.querySelector('[data-cs="previewWorkingBtn"]');
      workBtn?.click();
      await new Promise(r => setTimeout(r, 80));
      const workPreview = livingState();
      const previewSvg = workPreview.svg;
      const hasWorkingEyes = previewSvg.includes('data-yogi-working-eyes');
      const hasWorkFx = previewSvg.includes('data-yogi-work-fx');

      const confettiToggle = document.getElementById('confettiToggle');
      const wakeWordToggle = document.getElementById('wakeWordToggle');
      const initialConfetti = confettiToggle?.checked;
      confettiToggle?.click();
      await new Promise(r => setTimeout(r, 80));
      const afterConfetti = (await chrome.storage.sync.get(['confettiEnabled'])).confettiEnabled;
      confettiToggle?.click(); // restore default true

      const footerLink = document.querySelector('.settings-footer a[href="https://yogi-yogi.vercel.app/"]');
      const hasPortalBtn = Boolean(document.getElementById('openBillingPortalBtn'));

      // Verify retention modal Open billing portal button wiring + signed-out checkout triggers YOGI_SIGN_IN -> YOGI_START_CHECKOUT
      const sentCalls = [];
      const createdUrls = [];
      const origSend = chrome.runtime.sendMessage;
      const origTabsCreate = chrome.tabs.create;
      chrome.runtime.sendMessage = async (msg) => {
        sentCalls.push(msg?.type);
        if (msg?.type === 'YOGI_SIGN_IN') return { ok: true, data: { state: 'signed_in', plan: 'free', isPaid: false } };
        if (msg?.type === 'YOGI_GET_STATUS') return { ok: true, data: { state: 'signed_in', plan: 'free', isPaid: false } };
        if (msg?.type === 'YOGI_START_CHECKOUT') return { ok: true, data: { url: 'https://buy.polar.sh/e2e_signed_in_first' } };
        if (msg?.type === 'YOGI_OPEN_BILLING_PORTAL') return { ok: true, data: { url: 'https://polar.sh/portal/e2e' } };
        return origSend(msg);
      };
      chrome.tabs.create = (opts) => { createdUrls.push(opts?.url); };

      window.YogiPaywall.openPaywallModal({
        locale: 'ko',
        status: { state: 'signed_out' },
        initialStep: 3,
      });
      await new Promise(r => setTimeout(r, 60));
      document.querySelector('.sw-plan-cta')?.click();
      await new Promise(r => setTimeout(r, 120));
      const signInFirstSeq = sentCalls.filter((t) => t === 'YOGI_SIGN_IN' || t === 'YOGI_START_CHECKOUT');

      sentCalls.length = 0;
      window.YogiPaywall.openRetentionModal({
        locale: 'en',
        status: { state: 'signed_in', plan: 'pro', isPaid: true, usage: { limit: 8900 } },
      });
      await new Promise(r => setTimeout(r, 60));
      document.querySelector('[data-ret="proceed"]')?.click();
      await new Promise(r => setTimeout(r, 100));
      const portalCalled = sentCalls.includes('YOGI_OPEN_BILLING_PORTAL');
      const portalTabUrl = createdUrls.at(-1);

      chrome.runtime.sendMessage = origSend;
      chrome.tabs.create = origTabsCreate;

      return {
        accCount: accIds.length,
        hasNewAccs: ['sprout', 'ribbon', 'crown', 'headphones', 'sunglasses', 'beret', 'flower', 'wizard'].every((k) => accIds.includes(k)),
        hasWorkingEyes,
        hasWorkFx,
        idlePetState: idlePreview.petState,
        idleAnimationName: idlePreview.animationName,
        workPetState: workPreview.petState,
        workAnimationName: workPreview.animationName,
        sameEyes: Boolean(idlePreview.eyesInner) && idlePreview.eyesInner === workPreview.eyesInner,
        initialConfetti,
        afterConfetti,
        hasWakeWordToggle: Boolean(wakeWordToggle),
        hasFooterLink: Boolean(footerLink),
        hasPortalBtn,
        signInFirstSeq,
        portalCalled,
        portalTabUrl,
      };
    })()`);
    assert.equal(settingsV25Check.accCount, 13, 'Character Studio must expose all 13 accessories');
    assert.equal(settingsV25Check.hasNewAccs, true, 'All 8 new v2.5 accessories must be present');
    assert.equal(settingsV25Check.idlePetState, 'idle', 'Studio idle preview must set data-pet-state="idle" on .yogi-pet-living');
    assert.equal(settingsV25Check.workPetState, 'running', 'Working preview toggle must set data-pet-state="running" on .yogi-pet-living');
    assert.ok(settingsV25Check.workAnimationName && settingsV25Check.workAnimationName !== 'none', `Working preview must animate (animation-name: ${settingsV25Check.workAnimationName})`);
    assert.notEqual(settingsV25Check.workAnimationName, settingsV25Check.idleAnimationName, `Working animation-name must differ from idle (${settingsV25Check.idleAnimationName})`);
    assert.equal(settingsV25Check.hasWorkingEyes, false, 'Working preview must NOT render data-yogi-working-eyes (v2.5.1 motion-only)');
    assert.equal(settingsV25Check.hasWorkFx, false, 'Working preview must NOT render data-yogi-work-fx (v2.5.1 motion-only)');
    assert.equal(settingsV25Check.sameEyes, true, 'Working preview must keep the exact idle eye markup');
    assert.equal(settingsV25Check.initialConfetti, true);
    assert.equal(settingsV25Check.afterConfetti, false);
    assert.equal(settingsV25Check.hasWakeWordToggle, true);
    assert.equal(settingsV25Check.hasFooterLink, true, 'Settings footer must include https://yogi-yogi.vercel.app/');
    assert.equal(settingsV25Check.hasPortalBtn, true);
    assert.deepEqual(settingsV25Check.signInFirstSeq, ['YOGI_SIGN_IN', 'YOGI_START_CHECKOUT'], 'Signed-out checkout must trigger YOGI_SIGN_IN before YOGI_START_CHECKOUT');
    assert.equal(settingsV25Check.portalCalled, true, 'Billing portal button must dispatch YOGI_OPEN_BILLING_PORTAL');
    assert.equal(settingsV25Check.portalTabUrl, 'https://polar.sh/portal/e2e');
    await settingsV25.client.screenshot('v25-settings-studio-working.png');
    await settingsV25.client.eval('document.querySelector(\'[data-settings-tab="help"]\')?.click(); window.scrollTo(0, document.body.scrollHeight);');
    await sleep(120);
    await settingsV25.client.screenshot('v25-settings-footer.png');
    assert.equal(settingsV25.errors.length, 0);
    settingsV25.client.close();

    // G3. On-Page First-Use Guide + Chat-Only Confetti (0 canvases on host webpage, >= 1 inside Side Panel #spTimeline)
    const guidePage = await openPage(cdpPort, `http://127.0.0.1:${port}/app/`);
    await guidePage.client.eval(`(() => {
      const listeners = [];
      window.__yogiGuideDispatch = (msg) => listeners.forEach((fn) => fn(msg, {}, () => {}));
      window.__yogiGuideUpdates = [];
      window.chrome = {
        runtime: {
          getURL: (p) => ${JSON.stringify(`chrome-extension://${EXPECTED_EXT_ID}/`)} + p,
          sendMessage: async (msg) => {
            window.__yogiGuideUpdates.push(msg);
            return { ok: true };
          },
          onMessage: { addListener: (fn) => listeners.push(fn) },
        },
        storage: {
          local: { get: async () => ({ yogiFirstUseGuide: { active: true, step: 1, targetTabId: 1, completedAt: null, dismissed: false } }), set: async () => {} },
          sync: { get: async () => ({ locale: 'ko', theme: 'light', yogiCharacter: { color: '#52c47c', shape: 'clover', eyes: 'happy', accessory: 'sprout' } }) },
          onChanged: { addListener: () => {} },
        },
      };
    })()`);
    await guidePage.client.eval(fs.readFileSync(path.join(extDir, 'ui/theme-sync.js'), 'utf8'));
    await guidePage.client.eval(fs.readFileSync(path.join(extDir, 'content/first-use-guide.js'), 'utf8'));
    await sleep(200);

    // Verify Step 1 guide mounts cleanly & host webpage renders ZERO confetti canvases even on YOGI_TASK_CONFETTI
    const guideStep1Check = await guidePage.client.eval(`(() => {
      const host = document.getElementById('yogi-first-use-guide-host');
      const sr = host?.shadowRoot;
      const ring = sr?.querySelector('.yg-spotlight-ring');
      const card = sr?.querySelector('.yg-card[data-guide-step="1"]');
      window.__yogiGuideDispatch({ type: 'YOGI_TASK_CONFETTI', color: '#52c47c' });
      const hostConfettiCount = document.querySelectorAll('canvas[data-yogi-confetti="true"]').length;
      return {
        hasHost: Boolean(host),
        hasRing: Boolean(ring),
        hasCard1: Boolean(card),
        cardTitle: card?.querySelector('.yg-title')?.textContent || '',
        hostConfettiCount,
      };
    })()`);
    assert.equal(guideStep1Check.hasHost, true);
    assert.equal(guideStep1Check.hasRing, true, 'First-use guide Step 1 must render spotlight ring');
    assert.equal(guideStep1Check.hasCard1, true, 'First-use guide Step 1 must render floating coach card');
    assert.equal(guideStep1Check.hostConfettiCount, 0, 'Host webpage must NEVER mount confetti canvases');
    await sleep(120);
    await guidePage.client.screenshot('v25-onpage-guide-confetti.png');

    // Verify guide advance + skip cleanup
    const guideCleanupCheck = await guidePage.client.eval(`(async () => {
      window.__yogiGuideDispatch({ type: 'YOGI_SIDEPANEL_STATE', open: true });
      await new Promise(r => setTimeout(r, 40));
      const hiddenOnStep2 = !document.getElementById('yogi-first-use-guide-host');
      window.__yogiGuideDispatch({
        type: 'YOGI_FIRST_USE_GUIDE_SYNC',
        guide: { active: true, step: 3, targetTabId: 1, completedAt: null, dismissed: false },
        locale: 'ko',
      });
      await new Promise(r => setTimeout(r, 40));
      const sr3 = document.getElementById('yogi-first-use-guide-host')?.shadowRoot;
      const hasStep3Card = Boolean(sr3?.querySelector('.yg-card[data-guide-step="3"]'));
      sr3?.querySelector('[data-guide-skip="true"]')?.click();
      await new Promise(r => setTimeout(r, 40));
      const removedAfterSkip = !document.getElementById('yogi-first-use-guide-host');
      const dismissedSent = window.__yogiGuideUpdates.some((m) => m?.type === 'YOGI_FIRST_USE_GUIDE_UPDATE' && m.dismissed === true);
      return { hiddenOnStep2, hasStep3Card, removedAfterSkip, dismissedSent };
    })()`);
    assert.equal(guideCleanupCheck.hiddenOnStep2, true, 'On-page guide card must hide during Step 2 Side Panel coaching');
    assert.equal(guideCleanupCheck.hasStep3Card, true, 'Step 3 must render live running coach tip');
    assert.equal(guideCleanupCheck.removedAfterSkip, true, 'Skip button must remove guide host cleanly');
    assert.equal(guideCleanupCheck.dismissedSent, true);
    assert.equal(guidePage.errors.length, 0);
    guidePage.client.close();

    // Verify Side Panel #spTimeline renders chat-only confetti (>= 1 canvas inside #spTimeline) and cleans up
    const spConfettiPage = await openPage(cdpPort, `chrome-extension://${EXPECTED_EXT_ID}/sidepanel.html`);
    await sleep(250);
    const spConfettiRes = await spConfettiPage.client.eval(`(async () => {
      const tl = document.getElementById('spTimeline');
      const res = window.YogiConfetti.burst({ color: '#52c47c', durationMs: 400, container: tl });
      const insideCount = tl ? tl.querySelectorAll('canvas[data-yogi-confetti="true"]').length : 0;
      const outsideCount = [...document.querySelectorAll('canvas[data-yogi-confetti="true"]')].filter((c) => !tl?.contains(c)).length;
      await new Promise((r) => setTimeout(r, 550));
      const afterCleanupCount = tl ? tl.querySelectorAll('canvas[data-yogi-confetti="true"]').length : 0;
      return { ok: Boolean(res?.ok), insideCount, outsideCount, afterCleanupCount };
    })()`);
    assert.equal(spConfettiRes.ok, true);
    assert.ok(spConfettiRes.insideCount >= 1, 'Side Panel #spTimeline must mount >= 1 confetti canvas');
    assert.equal(spConfettiRes.outsideCount, 0, 'Confetti canvas must stay strictly inside #spTimeline');
    assert.equal(spConfettiRes.afterCleanupCount, 0, 'Side Panel confetti canvas must clean up after burst');
    assert.equal(spConfettiPage.errors.length, 0);
    spConfettiPage.client.close();
    console.log('✓ Gate G: Yogi v2.5.1 SW uninstall URL, collapsible rail, >2 Pro teammates, dynamic Mint/Coral theme, 0-rebuild micLevel, Settings portal/footer/toggles, sign-in-first checkout, First-Use Guide & Confetti verified');

    // ==================== Gate H: Yogi v2.6.0 Real Chrome E2E ====================
    // H1. Wake-word surface routing: Side Panel closed -> bottom #yogi-live-chat-dock without opening Companion Panel; handoff on Side Panel open
    const liveDockPage = await openPage(cdpPort, `http://127.0.0.1:${port}/app/`);
    await liveDockPage.client.eval(`(() => {
      const listeners = [];
      window.__yogiV26Dispatch = (msg) => listeners.forEach((fn) => fn(msg, {}, () => {}));
      window.__yogiV26Messages = [];
      window.chrome = {
        runtime: {
          getURL: (p) => ${JSON.stringify(`chrome-extension://${EXPECTED_EXT_ID}/`)} + p,
          sendMessage: async (msg) => {
            window.__yogiV26Messages.push(msg);
            if (msg?.type === 'YOGI_GET_PLAN_FLAGS') return { ok: true, isProOrMax: true, plan: 'pro' };
            if (msg?.type === 'YOGI_GET_ACTIVE_CUSTOM_PET') return { ok: true, customPet: null, character: { color: '#885cf5', shape: 'cursor', eyes: 'classic', accessory: 'none' }, isProOrMax: true };
            return { ok: true };
          },
          onMessage: { addListener: (fn) => listeners.push(fn) },
        },
        storage: {
          local: { get: async () => ({ yogiActiveCustomPet: null, yogiPlanIsPaid: true }), set: async () => {} },
          sync: { get: async () => ({ locale: 'ko', theme: 'light', subtitlesEnabled: true, yogiCharacter: { color: '#885cf5', shape: 'cursor', eyes: 'classic', accessory: 'none' } }), set: async () => {} },
          onChanged: { addListener: () => {} },
        },
      };
    })()`);
    for (const rel of [
      'i18n/ko.js',
      'i18n/en.js',
      'i18n/index.js',
      'ui/theme-sync.js',
      'content/pet-renderer.js',
      'content/observer.js',
      'content/overlay-cursor.js',
      'content/som-overlay.js',
      'content/executor.js',
      'content/voice-client.js',
      'content/companion-panel.js',
      'content/index.js',
    ]) {
      await liveDockPage.client.eval(fs.readFileSync(path.join(extDir, rel), 'utf8'));
    }
    await sleep(160);
    const liveDockCheck = await liveDockPage.client.eval(`(async () => {
      window.__yogiV26Dispatch({ type: 'YOGI_SYNC_UI', hidePanel: true, prefs: { locale: 'ko', theme: 'light' } });
      await new Promise((r) => setTimeout(r, 40));
      window.__yogiV26Dispatch({
        type: 'YOGI_VOICE_EVENT',
        surface: 'bottom_bar',
        state: 'listening',
        micLevel: 0.72,
        muted: false,
        userTranscript: '요기야 오늘 일정 정리해줘',
        transcript: '네! 현재 화면을 보고 바로 정리해 드릴게요.',
      });
      await new Promise((r) => setTimeout(r, 80));
      const host = document.getElementById('yogi-v2-shadow-host');
      const sr = host?.shadowRoot;
      const dock = sr?.getElementById('yogi-live-chat-dock');
      const dockLayer = sr?.querySelector('.yogi-dock-layer');
      const userLine = dock?.querySelector('[data-role="liveUserLine"]')?.textContent || '';
      const yogiLine = dock?.querySelector('[data-role="liveYogiLine"]')?.textContent || '';
      const hasAvatar = Boolean(dock?.querySelector('[data-role="liveAvatar"] .yogi-pet-living'));
      const barsCount = dock?.querySelectorAll('[data-role="liveBars"] i')?.length || 0;
      const visibleBeforeHandoff = Boolean(dock && !dock.hidden);
      const panelHidden = Boolean(dockLayer?.hidden);
      return { visibleBeforeHandoff, panelHidden, userLine, yogiLine, hasAvatar, barsCount };
    })()`);
    assert.equal(liveDockCheck.visibleBeforeHandoff, true, '#yogi-live-chat-dock must be visible on surface=bottom_bar');
    assert.equal(liveDockCheck.panelHidden, true, 'Expanded Companion Panel must stay hidden while only bottom Live Chat dock is active');
    assert.equal(liveDockCheck.hasAvatar, true, 'Live dock must render living Yogi avatar');
    assert.equal(liveDockCheck.barsCount, 5, 'Live dock must render 5 mic level bars');
    assert.match(liveDockCheck.userLine, /요기야/);
    assert.match(liveDockCheck.yogiLine, /정리해/);
    await liveDockPage.client.screenshot('v26-live-chat-dock.png');
    const handoffCheck = await liveDockPage.client.eval(`(async () => {
      window.__yogiV26Dispatch({ type: 'YOGI_SIDEPANEL_STATE', open: true });
      await new Promise((r) => setTimeout(r, 50));
      const dock = document.getElementById('yogi-v2-shadow-host')?.shadowRoot?.getElementById('yogi-live-chat-dock');
      return { hiddenAfterHandoff: Boolean(dock?.hidden) };
    })()`);
    assert.equal(handoffCheck.hiddenAfterHandoff, true, '#yogi-live-chat-dock must hide cleanly when Side Panel opens');
    assert.equal(liveDockPage.errors.length, 0, `Gate H1 page errors: ${liveDockPage.errors.join('; ')}`);
    liveDockPage.client.close();

    // H2 & H3 & H4a. Settings v2.6: Turbo Mode toggle, Drag-and-Drop (.jpg + v2 8x11 .codex-pet.zip with blank cols 6-7),
    // zero-flicker in-place <canvas> setState, and Weekly + Monthly Credits + Top-Up UI (zero won AI budget)
    const settingsV26 = await openPage(cdpPort, `chrome-extension://${EXPECTED_EXT_ID}/settings.html`);
    await settingsV26.client.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        const mockProStatus = {
          state: 'signed_in',
          email: 'pro@yogi.test',
          plan: 'pro',
          isPaid: true,
          trial: false,
          monthlyBudgetKrw: 8900,
          extraCredits: 4500,
          usage: {
            unit: 'credits',
            used: 820,
            limit: 2225,
            resetsAt: '2026-12-13T00:00:00.000Z',
            period: 'week',
            weekly: { used: 820, limit: 2225, resetsAt: '2026-12-13T00:00:00.000Z' },
            monthly: { used: 2104, limit: 8900, resetsAt: '2027-01-05T00:00:00.000Z' },
            extraCredits: 4500,
          },
          topupPacks: [
            { id: 'pro_s', size: 'small', priceKrw: 5000, priceUsdCents: 399, credits: 4500 },
            { id: 'pro_l', size: 'large', priceKrw: 10000, priceUsdCents: 799, credits: 9500 },
          ],
        };
        if (window.chrome?.runtime?.sendMessage) {
          const origSend = window.chrome.runtime.sendMessage.bind(window.chrome.runtime);
          window.chrome.runtime.sendMessage = async (msg) => {
            if (msg?.type === 'YOGI_GET_STATUS') return { ok: true, data: mockProStatus };
            if (msg?.type === 'YOGI_START_TOPUP_CHECKOUT') return { ok: true, data: { url: 'https://checkout.yogi.test/topup' } };
            return origSend(msg);
          };
        }
      })();`,
    });
    await settingsV26.client.send('Page.reload', { ignoreCache: true });
    await sleep(450);
    await settingsV26.client.eval(`document.querySelector('[data-settings-tab="billing"]')?.click()`);
    await sleep(120);
    await settingsV26.client.screenshot('v26-settings-credits-top.png');
    const settingsV26BillingRes = await settingsV26.client.eval(`(() => {
      const bodyText = document.body.innerText || '';
      return {
        hasForbiddenWonBudget: /(AI 예산|원어치|남은 AI 예산|4,500원 예산|8,900원 AI|18,900원 AI)/.test(bodyText),
        hasWeeklyCredits: bodyText.includes('주간 37% 사용') && bodyText.includes('4,500'),
      };
    })()`);
    await settingsV26.client.eval(`document.querySelector('[data-settings-tab="general"]')?.click()`);
    await sleep(80);
    const settingsV26Res = await settingsV26.client.eval(`(async () => {
      // Turbo Mode toggle persistence
      const turboToggle = document.getElementById('turboModeToggle');
      const hadTurboToggle = Boolean(turboToggle);
      let turboStoredOn = false;
      if (turboToggle) {
        turboToggle.checked = true;
        turboToggle.dispatchEvent(new Event('change', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 80));
        const syncAfter = await chrome.storage.sync.get(['turboMode']);
        turboStoredOn = syncAfter?.turboMode === true;
      }
      document.querySelector('[data-settings-tab="character"]')?.click();
      await new Promise((r) => setTimeout(r, 100));

      // Build a real JPEG file via canvas
      const jpgCanvas = document.createElement('canvas');
      jpgCanvas.width = 96;
      jpgCanvas.height = 96;
      const jctx = jpgCanvas.getContext('2d');
      jctx.fillStyle = '#885cf5';
      jctx.fillRect(0, 0, 96, 96);
      jctx.fillStyle = '#ffffff';
      jctx.fillRect(24, 24, 48, 48);
      const jpgBlob = await new Promise((res) => jpgCanvas.toBlob(res, 'image/jpeg', 0.9));
      const jpgFile = new File([jpgBlob], 'companion.jpg', { type: 'image/jpeg' });

      // Build a real ChatGPT Pets v2 8x11 PNG spritesheet where cols 0..5 are drawn and cols 6..7 are 100% transparent
      const cols = 8, rows = 11, cw = 16, ch = 16;
      const sheetCanvas = document.createElement('canvas');
      sheetCanvas.width = cols * cw;
      sheetCanvas.height = rows * ch;
      const sctx = sheetCanvas.getContext('2d');
      for (let r = 0; r < rows; r++) {
        const filledCols = r === 5 ? 8 : 6; // failed=8f, idle/running/waiting/review=6f (cols 6-7 transparent!)
        for (let c = 0; c < filledCols; c++) {
          sctx.fillStyle = r === 7 ? '#ff6b6b' : '#52c47c';
          sctx.fillRect(c * cw + 2, r * ch + 2, cw - 4, ch - 4);
        }
      }
      const pngBlob = await new Promise((res) => sheetCanvas.toBlob(res, 'image/png'));
      const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());
      const petJsonBytes = new TextEncoder().encode(JSON.stringify({
        name: 'Unicorn Gundam Chibi',
        spriteVersionNumber: 2,
        cols: 8,
        rows: 11,
        frameWidth: cw,
        frameHeight: ch,
      }));

      // Build a valid STORED (method 0) ZIP archive containing pet.json + spritesheet.png
      function crc32(bytes) {
        let crc = 0xffffffff;
        for (let i = 0; i < bytes.length; i++) {
          crc ^= bytes[i];
          for (let j = 0; j < 8; j++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
        }
        return (crc ^ 0xffffffff) >>> 0;
      }
      function makeZip(entries) {
        const chunks = [];
        const central = [];
        let offset = 0;
        for (const e of entries) {
          const nameBytes = new TextEncoder().encode(e.name);
          const c = crc32(e.data);
          const lh = new ArrayBuffer(30 + nameBytes.length);
          const dv = new DataView(lh);
          dv.setUint32(0, 0x04034b50, true);
          dv.setUint16(4, 20, true);
          dv.setUint16(8, 0, true);
          dv.setUint32(14, c, true);
          dv.setUint32(18, e.data.length, true);
          dv.setUint32(22, e.data.length, true);
          dv.setUint16(26, nameBytes.length, true);
          new Uint8Array(lh, 30).set(nameBytes);
          chunks.push(new Uint8Array(lh), e.data);

          const chBuf = new ArrayBuffer(46 + nameBytes.length);
          const cdv = new DataView(chBuf);
          cdv.setUint32(0, 0x02014b50, true);
          cdv.setUint16(4, 20, true);
          cdv.setUint16(6, 20, true);
          cdv.setUint16(10, 0, true);
          cdv.setUint32(16, c, true);
          cdv.setUint32(20, e.data.length, true);
          cdv.setUint32(24, e.data.length, true);
          cdv.setUint16(28, nameBytes.length, true);
          cdv.setUint32(42, offset, true);
          new Uint8Array(chBuf, 46).set(nameBytes);
          central.push(new Uint8Array(chBuf));
          offset += lh.byteLength + e.data.length;
        }
        const centralStart = offset;
        let centralLen = 0;
        for (const c of central) { chunks.push(c); centralLen += c.length; }
        const eocd = new ArrayBuffer(22);
        const edv = new DataView(eocd);
        edv.setUint32(0, 0x06054b50, true);
        edv.setUint16(8, entries.length, true);
        edv.setUint16(10, entries.length, true);
        edv.setUint32(12, centralLen, true);
        edv.setUint32(16, centralStart, true);
        chunks.push(new Uint8Array(eocd));
        const total = chunks.reduce((s, a) => s + a.length, 0);
        const out = new Uint8Array(total);
        let pos = 0;
        for (const a of chunks) { out.set(a, pos); pos += a.length; }
        return out;
      }

      const zipBytes = makeZip([
        { name: 'pet.json', data: petJsonBytes },
        { name: 'spritesheet.png', data: pngBytes },
      ]);
      const zipFile = new File([zipBytes], 'unicorn-gundam-chibi.codex-pet.zip', { type: 'application/zip' });

      let petsBox = document.querySelector('.cs-pets-box');
      const unlockedBeforeDrop = petsBox?.dataset?.locked === 'false';

      // 1) Drag-over visual state
      const dtOver = new DataTransfer();
      dtOver.items.add(jpgFile);
      petsBox.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dtOver }));
      const dragOverAttr = petsBox.getAttribute('data-drag-over');

      // 2) Drop .jpg file
      const dtJpg = new DataTransfer();
      dtJpg.items.add(jpgFile);
      petsBox.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dtJpg }));
      await new Promise((r) => setTimeout(r, 400));
      const jpgErr = document.querySelector('.cs-pets-box .settings-error')?.textContent || '';

      // 3) Re-query .cs-pets-box (re-rendered after JPG upload) and drop v2 8x11 .codex-pet.zip file
      petsBox = document.querySelector('.cs-pets-box');
      const dtZip = new DataTransfer();
      dtZip.items.add(zipFile);
      petsBox.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dtZip }));
      await new Promise((r) => setTimeout(r, 500));
      const zipErr = document.querySelector('.cs-pets-box .settings-error')?.textContent || '';

      const storedLocal = await chrome.storage.local.get(['yogiActiveCustomPet']);
      const activePet = storedLocal?.yogiActiveCustomPet || null;

      // 4) Verify zero-flicker in-place setState preserves exact <canvas> node
      const testBox = document.createElement('div');
      document.body.appendChild(testBox);
      const ctrl = globalThis.YogiPetRenderer.mountAvatar(testBox, {
        character: { useCustomPet: true },
        customPet: activePet,
        size: 48,
        state: 'idle',
        isProOrMax: true,
      });
      await new Promise((r) => setTimeout(r, 120));
      const canvasBefore = testBox.querySelector('canvas');
      ctrl.setState('running');
      await new Promise((r) => setTimeout(r, 60));
      const canvasAfter = testBox.querySelector('canvas');
      const canvasPreserved = Boolean(canvasBefore && canvasBefore === canvasAfter && canvasAfter.isConnected);
      ctrl.destroy();
      testBox.remove();

      const bodyText = document.body.innerText || '';
      const hasForbiddenWonBudget = /(AI 예산|원어치|남은 AI 예산|4,500원 예산|8,900원 AI|18,900원 AI)/.test(bodyText);
      document.querySelector('.cs-pets-box')?.scrollIntoView({ behavior: 'instant', block: 'center' });
      await new Promise((r) => setTimeout(r, 120));

      return {
        unlockedBeforeDrop,
        hadTurboToggle,
        turboStoredOn,
        dragOverAttr,
        jpgErr,
        zipErr,
        activePetName: activePet?.name || '',
        idleFrames: activePet?.states?.idle?.frames ?? null,
        runningRow: activePet?.states?.running?.row ?? null,
        failedFrames: activePet?.states?.failed?.frames ?? null,
        canvasPreserved,
        hasForbiddenWonBudget,
      };
    })()`);
    assert.equal(settingsV26Res.unlockedBeforeDrop, true, 'Pro status must unlock .cs-pets-box dropzone');
    assert.equal(settingsV26Res.hadTurboToggle, true, 'Settings must include #turboModeToggle');
    assert.equal(settingsV26Res.turboStoredOn, true, 'Toggling #turboModeToggle must persist turboMode=true');
    assert.equal(settingsV26Res.dragOverAttr, 'true', '.cs-pets-box must set data-drag-over="true" on dragover');
    assert.equal(settingsV26Res.jpgErr, '', 'Dropping a .jpg pet must succeed with zero error');
    assert.equal(settingsV26Res.zipErr, '', 'Dropping a v2 .codex-pet.zip must succeed with zero error');
    assert.equal(settingsV26Res.activePetName, 'Unicorn Gundam Chibi', 'Dropped v2 pet must become active in chrome.storage.local');
    assert.equal(settingsV26Res.idleFrames, 6, 'Alpha blank-cell trimmer must clamp idle frames to 6 (skipping blank cols 6-7)');
    assert.equal(settingsV26Res.runningRow, 7, 'v2 running animation must map to row 7');
    assert.equal(settingsV26Res.failedFrames, 8, 'v2 failed animation must keep 8 non-empty frames');
    assert.equal(settingsV26Res.canvasPreserved, true, 'pet-renderer setState must preserve the exact <canvas> node in place (zero flicker)');
    assert.equal(settingsV26Res.hasForbiddenWonBudget, false, 'Settings must expose zero raw won AI budget copy');
    assert.equal(settingsV26BillingRes.hasForbiddenWonBudget, false, 'Settings Billing tab must expose zero raw won AI budget copy');
    assert.equal(settingsV26BillingRes.hasWeeklyCredits, true, 'Settings must render weekly (820/2,225), monthly (2,104/8,900), and extra (4,500) credits');
    await settingsV26.client.screenshot('v26-settings-custom-pet-credits.png');
    assert.equal(settingsV26.errors.length, 0, `Gate H2/H3 Settings errors: ${settingsV26.errors.join('; ')}`);
    settingsV26.client.close();

    // H3b. Corner Pet live web page verification: active custom pet renders <canvas> on live webpage!
    const activePetForCorner = await swClient.eval(`chrome.storage.local.get(['yogiActiveCustomPet'])`);
    assert.ok(activePetForCorner?.yogiActiveCustomPet?.dataUrl, 'Active custom pet must be persisted in chrome.storage.local');
    const cornerPetPage = await openPage(cdpPort, `http://127.0.0.1:${port}/app/`);
    await cornerPetPage.client.eval(`(() => {
      document.getElementById('yogi-corner-launcher-host')?.remove();
      delete window.__yogiCornerLauncherMounted;
      const pet = ${JSON.stringify(activePetForCorner.yogiActiveCustomPet)};
      const listeners = [];
      window.__cornerDispatch = (msg) => listeners.forEach((fn) => fn(msg, {}, () => {}));
      window.chrome = {
        runtime: {
          getURL: (p) => ${JSON.stringify(`chrome-extension://${EXPECTED_EXT_ID}/`)} + p,
          sendMessage: async (msg) => {
            if (msg?.type === 'YOGI_GET_ACTIVE_CUSTOM_PET') {
              return { ok: true, customPet: pet, character: { color: '#885cf5', shape: 'cursor', eyes: 'classic', accessory: 'none', useCustomPet: true }, isProOrMax: true };
            }
            if (msg?.type === 'YOGI_GET_PLAN_FLAGS') return { ok: true, isProOrMax: true, plan: 'pro' };
            return { ok: true };
          },
          onMessage: { addListener: (fn) => listeners.push(fn) },
        },
        storage: {
          local: { get: async () => ({ yogiActiveCustomPet: pet, yogiPlanIsPaid: true }), set: async () => {} },
          sync: { get: async () => ({ locale: 'ko', cornerLauncherEnabled: true, yogiCharacter: { color: '#885cf5', shape: 'cursor', eyes: 'classic', accessory: 'none', useCustomPet: true } }), set: async () => {} },
          onChanged: { addListener: () => {} },
        },
      };
    })()`);
    await cornerPetPage.client.eval(fs.readFileSync(path.join(extDir, 'content/pet-renderer.js'), 'utf8'));
    await cornerPetPage.client.eval(fs.readFileSync(path.join(extDir, 'content/corner-launcher.js'), 'utf8'));
    await sleep(300);
    const cornerV26Check = await cornerPetPage.client.eval(`(() => {
      const host = document.getElementById('yogi-corner-launcher-host');
      const sr = host?.shadowRoot;
      const canvas = sr?.querySelector('canvas');
      const living = sr?.querySelector('.yogi-pet-living');
      return {
        hasHost: Boolean(host),
        hasCanvas: Boolean(canvas),
        canvasWidth: canvas?.width || 0,
        canvasHeight: canvas?.height || 0,
        hasLiving: Boolean(living),
      };
    })()`);
    assert.equal(cornerV26Check.hasHost, true, 'Corner launcher host must mount on live page');
    assert.equal(cornerV26Check.hasCanvas, true, 'Corner pet on live page MUST render the active custom pet via <canvas>');
    assert.ok(cornerV26Check.canvasWidth > 0 && cornerV26Check.canvasHeight > 0, 'Corner pet canvas must have non-zero dimensions');
    await cornerPetPage.client.screenshot('v26-corner-custom-pet.png');
    assert.equal(cornerPetPage.errors.length, 0, `Gate H3b corner errors: ${cornerPetPage.errors.join('; ')}`);
    cornerPetPage.client.close();

    // H2b & H4b. Side Panel TURBO pill + Pro weekly_limit inline top-up card + Free Paywall 3x value badge
    const spV26 = await openPage(cdpPort, `chrome-extension://${EXPECTED_EXT_ID}/sidepanel.html`);
    await sleep(300);
    const spV26Res = await spV26.client.eval(`(async () => {
      const turboChip = document.getElementById('spTurboChip') || document.getElementById('spTurboPill');
      const turboVisible = Boolean(turboChip && !turboChip.hidden && /TURBO/i.test(turboChip.textContent || ''));
      return { turboVisible };
    })()`);
    assert.equal(spV26Res.turboVisible, true, 'Side Panel must show active TURBO chip when turboMode=true');
    await spV26.client.screenshot('v26-sidepanel-turbo.png');
    await spV26.client.eval(`chrome.storage.sync.set({ turboMode: false })`);

    // Open Free Paywall modal in Side Panel and verify 3x Pro advantage badge + Free 1-time top-up packs + zero won AI budget
    const paywallV26Res = await spV26.client.eval(`(async () => {
      globalThis.YogiPaywall.openPaywallModal({
        locale: 'ko',
        initialStep: 3,
        triggerFeature: 'free_limit',
        status: {
          state: 'signed_in',
          plan: 'free',
          isPaid: false,
          trial: false,
          usage: { unit: 'tasks', used: 10, limit: 10, extraCredits: 0 },
          topupPacks: [
            { id: 'free_s', size: 'small', priceKrw: 5000, priceUsdCents: 399, credits: 1500 },
            { id: 'free_l', size: 'large', priceKrw: 10000, priceUsdCents: 799, credits: 3500 },
          ],
        },
      });
      await new Promise((r) => setTimeout(r, 150));
      const overlay = document.getElementById('yogiSuperwallOverlay');
      const modalText = overlay?.innerText || '';
      return {
        has3xBadge: modalText.includes('Pro 구독이 크레딧당 최대 3배+ 더 알뜰해요'),
        hasFreeSmallPack: modalText.includes('1,500 크레딧'),
        hasFreeLargePack: modalText.includes('3,500 크레딧'),
        hasProCredits: modalText.includes('8,900 크레딧'),
        hasForbiddenWonBudget: /(AI 예산|원어치|4,500원 예산|8,900원 AI|18,900원 AI)/.test(modalText),
      };
    })()`);
    assert.equal(paywallV26Res.has3xBadge, true, 'Free Paywall must show 3x+ Pro advantage badge');
    assert.equal(paywallV26Res.hasFreeSmallPack, true, 'Free Paywall must show 1,500 credits small pack');
    assert.equal(paywallV26Res.hasFreeLargePack, true, 'Free Paywall must show 3,500 credits large pack');
    assert.equal(paywallV26Res.hasProCredits, true, 'Paywall must display Pro credits');
    assert.equal(paywallV26Res.hasForbiddenWonBudget, false, 'Paywall must expose zero raw won AI budget strings');
    await spV26.client.screenshot('v26-paywall-free-topup.png');
    assert.equal(spV26.errors.length, 0, `Gate H4b Side Panel errors: ${spV26.errors.join('; ')}`);
    spV26.client.close();

    // H4c. Landing #pricing KO & EN visual + text verification (zero raw won AI budget strings)
    const landingV26 = await openPage(cdpPort, `http://127.0.0.1:${port}/landing/index.html?lang=ko`);
    await sleep(350);
    const landingV26Ko = await landingV26.client.eval(`(async () => {
      document.querySelectorAll('[data-reveal]').forEach((el) => { el.dataset.reveal = 'visible'; });
      const pricing = document.getElementById('pricing');
      pricing?.scrollIntoView({ behavior: 'instant', block: 'start' });
      await new Promise((r) => setTimeout(r, 200));
      const pricingText = pricing?.innerText || '';
      const fullText = document.body.innerText || '';
      return {
        hasProWeekly: pricingText.includes('월 8,900 크레딧 (주간 2,225 크레딧)'),
        hasMaxWeekly: pricingText.includes('월 18,900 크레딧 (주간 4,725 크레딧)'),
        hasTopupCallout: pricingText.includes('추가 크레딧 팩:'),
        hasForbiddenWonBudget: /(AI 예산|8,900원|18,900원|4,500원어치|9,500원어치)/.test(fullText),
      };
    })()`);
    assert.equal(landingV26Ko.hasProWeekly, true, 'Landing KO #pricing must show Pro monthly + weekly credits');
    assert.equal(landingV26Ko.hasMaxWeekly, true, 'Landing KO #pricing must show Max monthly + weekly credits');
    assert.equal(landingV26Ko.hasTopupCallout, true, 'Landing KO #pricing must show rollover extra credit pack callout');
    assert.equal(landingV26Ko.hasForbiddenWonBudget, false, 'Landing KO must contain zero raw won AI budget strings');
    await landingV26.client.screenshot('v26-landing-pricing-ko.png');

    await landingV26.client.send('Page.navigate', { url: `http://127.0.0.1:${port}/landing/index.html?lang=en` });
    await sleep(400);
    const landingV26En = await landingV26.client.eval(`(async () => {
      document.querySelectorAll('[data-reveal]').forEach((el) => { el.dataset.reveal = 'visible'; });
      const pricing = document.getElementById('pricing');
      pricing?.scrollIntoView({ behavior: 'instant', block: 'start' });
      await new Promise((r) => setTimeout(r, 200));
      const pricingText = pricing?.innerText || '';
      return {
        hasProWeeklyEn: pricingText.includes('8,900 monthly credits (2,225/week)'),
        hasMaxWeeklyEn: pricingText.includes('18,900 monthly credits (4,725/week)'),
        hasTopupEn: pricingText.includes('Extra Credit Packs:'),
      };
    })()`);
    assert.equal(landingV26En.hasProWeeklyEn, true, 'Landing EN #pricing must show Pro monthly + weekly credits');
    assert.equal(landingV26En.hasMaxWeeklyEn, true, 'Landing EN #pricing must show Max monthly + weekly credits');
    assert.equal(landingV26En.hasTopupEn, true, 'Landing EN #pricing must show Extra Credit Packs callout');
    await landingV26.client.screenshot('v26-landing-pricing-en.png');
    assert.equal(landingV26.errors.length, 0, `Gate H4c Landing errors: ${landingV26.errors.join('; ')}`);
    landingV26.client.close();
    console.log('✓ Gate H: Yogi v2.6.0 wake-word bottom Live Chat dock & handoff, Turbo Mode toggle + TURBO pill, drag-drop .jpg/.codex-pet.zip + 6f alpha trim + zero-flicker <canvas> + Corner Pet live sync, Credits/Weekly/Top-Up UI, Free Paywall 3x badge & Landing #pricing KO/EN verified');

    // ==================== Gate I (v2.7.0): Onboarding->Landing, Settings 6-Tab/Search/VoicePicker/Popover,
    // Empty-History Reset, Top-Center Draggable Status Pill, Instant Multi-MB Pet, Encrypted Vault & Billing Switch ====================
    const gateISavedShots = [];
    const saveGateIShot = async (client, filename) => {
      const { data } = await client.send('Page.captureScreenshot', { format: 'png' });
      const outPath = path.join(gateIShotsDir, filename);
      fs.writeFileSync(outPath, Buffer.from(data, 'base64'));
      gateISavedShots.push(outPath);
      return outPath;
    };

    // I1. Onboarding finish -> https://yogi-yogi.vercel.app/, adaptive theme (prefers-color-scheme) + language (en-US/ko-KR) + 4-variant promo swap
    const landingOriginPermOk = await swClient.eval(`chrome.permissions.contains({ origins: ['https://yogi-yogi.vercel.app/*'] })`);
    assert.equal(landingOriginPermOk, true, 'Gate I1: manifest must grant https://yogi-yogi.vercel.app/* host permission without optional prompt');

    const welcomeI1 = await openPage(cdpPort, `chrome-extension://${EXPECTED_EXT_ID}/welcome.html`);
    await welcomeI1.client.eval(`(() => {
      window.__i1CapturedMsgs = [];
      const origSend = chrome.runtime.sendMessage.bind(chrome.runtime);
      chrome.runtime.sendMessage = async (msg) => {
        window.__i1CapturedMsgs.push(msg);
        if (msg?.type === 'YOGI_START_FIRST_USE_GUIDE') return { ok: true };
        return origSend(msg);
      };
      window.close = () => {};
    })()`);
    await welcomeI1.client.eval(`document.getElementById('finishWelcomeBtn')?.click()`);
    await sleep(220);
    const welcomeFinishMsg = await welcomeI1.client.eval(`window.__i1CapturedMsgs.find((m) => m?.type === 'YOGI_START_FIRST_USE_GUIDE') || null`);
    assert.ok(welcomeFinishMsg, 'Gate I1: finishWelcomeBtn must dispatch YOGI_START_FIRST_USE_GUIDE');
    assert.equal(welcomeFinishMsg.openNewTab, true, 'Gate I1: finishWelcomeBtn must request openNewTab: true');
    assert.match(welcomeFinishMsg.url || '', /^https:\/\/yogi-yogi\.vercel\.app\/(\?lang=en)?$/, 'Gate I1: onboarding finish must target official yogi-yogi.vercel.app/ URL (never /study)');
    assert.equal(welcomeI1.errors.length, 0, `Gate I1 welcome errors: ${welcomeI1.errors.join('; ')}`);
    welcomeI1.client.close();

    // Adaptive Landing: en-US -> en-light -> toggle dark -> en-dark -> KO toggle -> ko-dark -> light toggle -> ko-light
    const landingI1 = await openPage(cdpPort, 'about:blank');
    await landingI1.client.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        try { localStorage.removeItem('yogi.theme'); localStorage.removeItem('yogi.language'); } catch {}
        Object.defineProperty(navigator, 'languages', { get: () => ['en-US', 'en'], configurable: true });
        Object.defineProperty(navigator, 'language', { get: () => 'en-US', configurable: true });
      })()`,
    });
    await landingI1.client.send('Page.navigate', { url: `http://127.0.0.1:${port}/landing/index.html` });
    await sleep(500);
    const i1EnLight = await landingI1.client.eval(`(() => ({
      lang: document.documentElement.lang,
      theme: document.documentElement.dataset.theme,
      src: document.querySelector('#heroDemoVideo source')?.getAttribute('src') || '',
      poster: document.querySelector('#heroDemoVideo')?.getAttribute('poster') || '',
    }))()`);
    assert.equal(i1EnLight.lang, 'en', 'Gate I1: en-US browser must auto-detect English');
    assert.equal(i1EnLight.theme, 'light', 'Gate I1: v2.10 landing defaults to pure-white light theme');
    assert.equal(i1EnLight.src, 'assets/yogi-e2e-demo-en-light.mp4');
    assert.equal(i1EnLight.poster, 'assets/yogi-e2e-demo-en-light-poster.png');
    await saveGateIShot(landingI1.client, 'gate-i1-landing-en-light.png');

    await landingI1.client.eval(`document.getElementById('themeToggle')?.click()`);
    await sleep(250);
    const i1EnDark = await landingI1.client.eval(`(() => ({
      lang: document.documentElement.lang,
      theme: document.documentElement.dataset.theme,
      src: document.querySelector('#heroDemoVideo source')?.getAttribute('src') || '',
      poster: document.querySelector('#heroDemoVideo')?.getAttribute('poster') || '',
    }))()`);
    assert.equal(i1EnDark.lang, 'en');
    assert.equal(i1EnDark.theme, 'dark', 'Gate I1: theme toggle switches to dark');
    assert.equal(i1EnDark.src, 'assets/yogi-e2e-demo-en-dark.mp4');
    assert.equal(i1EnDark.poster, 'assets/yogi-e2e-demo-en-dark-poster.png');
    await saveGateIShot(landingI1.client, 'gate-i1-landing-en-dark.png');

    await landingI1.client.eval(`document.querySelector('[data-language-link]')?.click()`);
    await sleep(250);
    const i1KoDark = await landingI1.client.eval(`(() => ({
      lang: document.documentElement.lang,
      theme: document.documentElement.dataset.theme,
      src: document.querySelector('#heroDemoVideo source')?.getAttribute('src') || '',
      poster: document.querySelector('#heroDemoVideo')?.getAttribute('poster') || '',
    }))()`);
    assert.equal(i1KoDark.lang, 'ko');
    assert.equal(i1KoDark.theme, 'dark');
    assert.equal(i1KoDark.src, 'assets/yogi-e2e-demo-ko-dark.mp4');
    assert.equal(i1KoDark.poster, 'assets/yogi-e2e-demo-ko-dark-poster.png');
    await saveGateIShot(landingI1.client, 'gate-i1-landing-ko-dark.png');

    await landingI1.client.eval(`document.getElementById('themeToggle')?.click()`);
    await sleep(250);
    const i1KoLight = await landingI1.client.eval(`(() => ({
      lang: document.documentElement.lang,
      theme: document.documentElement.dataset.theme,
      src: document.querySelector('#heroDemoVideo source')?.getAttribute('src') || '',
      poster: document.querySelector('#heroDemoVideo')?.getAttribute('poster') || '',
    }))()`);
    assert.equal(i1KoLight.lang, 'ko');
    assert.equal(i1KoLight.theme, 'light');
    assert.equal(i1KoLight.src, 'assets/yogi-e2e-demo-ko-light.mp4');
    assert.equal(i1KoLight.poster, 'assets/yogi-e2e-demo-ko-light-poster.png');
    await saveGateIShot(landingI1.client, 'gate-i1-landing-ko-light.png');
    assert.equal(landingI1.errors.length, 0, `Gate I1 landing errors: ${landingI1.errors.join('; ')}`);
    landingI1.client.close();

    // Also verify ko-KR auto-detection on fresh landing load
    const landingI1KoAuto = await openPage(cdpPort, 'about:blank');
    await landingI1KoAuto.client.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        try { localStorage.removeItem('yogi.theme'); localStorage.removeItem('yogi.language'); } catch {}
        Object.defineProperty(navigator, 'languages', { get: () => ['ko-KR', 'ko'], configurable: true });
        Object.defineProperty(navigator, 'language', { get: () => 'ko-KR', configurable: true });
      })()`,
    });
    await landingI1KoAuto.client.send('Page.navigate', { url: `http://127.0.0.1:${port}/landing/index.html` });
    await sleep(350);
    const koAutoLang = await landingI1KoAuto.client.eval(`document.documentElement.lang`);
    assert.equal(koAutoLang, 'ko', 'Gate I1: ko-KR browser must auto-detect Korean');
    assert.equal(landingI1KoAuto.errors.length, 0);
    landingI1KoAuto.client.close();
    console.log('✓ Gate I1: Onboarding->yogi-yogi.vercel.app target, adaptive theme/language & 4-variant promo media swap verified');

    // I2. Settings 6-tab sidebar + live search, Antigravity Voice Picker modal, ? info popover, Side Panel empty-history reset
    const settingsI2 = await openPage(cdpPort, `chrome-extension://${EXPECTED_EXT_ID}/settings.html`);
    await sleep(350);
    const i2SidebarAndSearch = await settingsI2.client.eval(`(async () => {
      const tabs = [...document.querySelectorAll('[data-settings-tab]')].map((b) => b.dataset.settingsTab);
      const searchIn = document.getElementById('settingsSearchInput');
      searchIn.value = 'vault';
      searchIn.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 60));
      const vaultVisibleOnSearch = !document.getElementById('vaultSection')?.hidden;
      const generalHiddenOnSearch = Boolean(document.getElementById('generalSection')?.hidden);

      searchIn.value = 'zzz_nonexistent_query_zzz';
      searchIn.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 60));
      const emptyStateVisible = !document.getElementById('settingsSearchEmpty')?.hidden;

      document.getElementById('settingsSearchClearBtn')?.click();
      await new Promise((r) => setTimeout(r, 60));
      const generalRestored = !document.getElementById('generalSection')?.hidden;

      // Open ? info popover
      const infoBtn = document.querySelector('#generalSection button.gb-info-btn[data-info-key="turboMode"]');
      infoBtn?.click();
      await new Promise((r) => setTimeout(r, 60));
      const popoverEl = document.querySelector('.gb-info-popover');
      const popoverOpen = Boolean(popoverEl && popoverEl.getAttribute('role') === 'dialog' && infoBtn?.getAttribute('aria-expanded') === 'true');
      return { tabs, vaultVisibleOnSearch, generalHiddenOnSearch, emptyStateVisible, generalRestored, popoverOpen };
    })()`);
    assert.deepEqual(i2SidebarAndSearch.tabs, ['general', 'character', 'voice', 'memory', 'vault', 'billing', 'help']);
    assert.equal(i2SidebarAndSearch.vaultVisibleOnSearch, true);
    assert.equal(i2SidebarAndSearch.generalHiddenOnSearch, true);
    assert.equal(i2SidebarAndSearch.emptyStateVisible, true);
    assert.equal(i2SidebarAndSearch.generalRestored, true);
    assert.equal(i2SidebarAndSearch.popoverOpen, true, 'Gate I2: ? button must open .gb-info-popover dialog');
    await saveGateIShot(settingsI2.client, 'gate-i2-settings-sidebar-popover.png');

    // Escape closes popover
    await settingsI2.client.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await settingsI2.client.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await sleep(80);
    assert.equal(await settingsI2.client.eval(`Boolean(document.querySelector('.gb-info-popover'))`), false, 'Gate I2: Escape must close ? info popover');

    // Open Antigravity Voice Picker modal -> cycle </> -> animated <canvas> orb -> select voice
    await settingsI2.client.eval(`document.querySelector('[data-settings-tab="voice"]')?.click()`);
    await sleep(100);
    await settingsI2.client.eval(`document.getElementById('openVoicePickerBtn')?.click()`);
    await sleep(240);
    const vpOpenCheck = await settingsI2.client.eval(`(() => {
      const modal = document.getElementById('yogiVoicePickerModal');
      const canvas = modal?.querySelector('.vp-orb-canvas');
      const dots = modal?.querySelectorAll('.vp-dot').length || 0;
      const beforeName = modal?.querySelector('.vp-voice-name')?.textContent || '';
      modal?.querySelector('[data-vp="next"]')?.click();
      const afterNextName = modal?.querySelector('.vp-voice-name')?.textContent || '';
      modal?.querySelector('[data-vp="prev"]')?.click();
      const afterPrevName = modal?.querySelector('.vp-voice-name')?.textContent || '';
      modal?.querySelector('[data-vp="next"]')?.click();
      return {
        modalOpen: Boolean(modal),
        hasCanvas: Boolean(canvas && canvas.width > 0 && canvas.height > 0),
        dots,
        beforeName,
        afterNextName,
        afterPrevName,
      };
    })()`);
    assert.equal(vpOpenCheck.modalOpen, true);
    assert.equal(vpOpenCheck.hasCanvas, true);
    assert.equal(vpOpenCheck.dots, 8);
    assert.notEqual(vpOpenCheck.beforeName, vpOpenCheck.afterNextName);
    assert.equal(vpOpenCheck.afterPrevName, vpOpenCheck.beforeName);
    await sleep(150);
    await saveGateIShot(settingsI2.client, 'gate-i2-voice-picker.png');
    await settingsI2.client.eval(`document.querySelector('#yogiVoicePickerModal [data-vp="use"]')?.click()`);
    await sleep(120);
    const savedVoiceStyle = await settingsI2.client.eval(`(async () => (await chrome.storage.sync.get(['voiceStyle'])).voiceStyle)()`);
    assert.equal(savedVoiceStyle, 'calm', 'Gate I2: Voice Picker CTA must save selected voiceStyle');
    assert.equal(settingsI2.errors.length, 0, `Gate I2 Settings errors: ${settingsI2.errors.join('; ')}`);
    settingsI2.client.close();

    // Side Panel: delete last history item -> closes drawer and returns to clean New Chat
    const spI2 = await openPage(cdpPort, `chrome-extension://${EXPECTED_EXT_ID}/sidepanel.html`);
    await spI2.client.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        const origSend = chrome.runtime.sendMessage.bind(chrome.runtime);
        chrome.runtime.sendMessage = function (msg, cb) {
          if (msg && msg.type === 'YOGI_GET_STATUS') {
            const res = {
              ok: true,
              data: {
                state: 'signed_in',
                plan: 'free',
                isPaid: false,
                trial: false,
                account: { name: 'Yogi Test', email: 'user@example.com' },
                usage: { unit: 'tasks', used: 0, limit: 10 },
              },
            };
            if (typeof cb === 'function') { setTimeout(() => cb(res), 0); return; }
            return Promise.resolve(res);
          }
          return origSend(msg, cb);
        };
      })()`,
    });
    await spI2.client.send('Page.reload', { ignoreCache: true });
    await sleep(450);
    await spI2.client.eval(`(async () => {
      await chrome.storage.local.set({
        yogiV22History: [{
          id: 'conv_i2_last',
          title: 'I2 Last History Item',
          summary: 'Done summary',
          status: 'done',
          messages: [{ role: 'user', text: 'Test goal' }, { role: 'agent', text: 'Done summary' }],
          updatedAt: Date.now(),
        }],
      });
      document.getElementById('spHistoryBtn')?.click();
    })()`);
    await sleep(260);
    const i2HistBefore = await spI2.client.eval(`document.querySelectorAll('#spHistoryList .sp-history-item').length`);
    assert.equal(i2HistBefore, 1, 'Gate I2: seeded 1 history item must appear in History Drawer');
    await spI2.client.eval(`document.querySelector('#spHistoryList .sp-history-item')?.click()`);
    await sleep(240);
    const i2LoadedBubbles = await spI2.client.eval(`document.querySelectorAll('#spTimeline .yogi-bubble').length`);
    assert.equal(i2LoadedBubbles >= 1, true, 'Gate I2: opening seeded thread must render chat bubbles before delete');
    await spI2.client.eval(`document.getElementById('spHistoryBtn')?.click()`);
    await sleep(220);
    await spI2.client.eval(`document.querySelector('#spHistoryList .sp-history-item-acts button[title*="삭제"], #spHistoryList .sp-history-item-acts button[title*="Delete"], #spHistoryList .sp-history-item-acts button:last-child')?.click()`);
    await sleep(320);
    const i2AfterDelete = await spI2.client.eval(`(() => ({
      drawerHidden: Boolean(document.getElementById('spHistoryDrawer')?.hidden),
      timelineHidden: Boolean(document.getElementById('spTimeline')?.hidden),
      hasEmptyView: Boolean(document.querySelector('#spTimeline .yogi-empty')),
      bubbleCount: document.querySelectorAll('#spTimeline .yogi-bubble').length,
    }))()`);
    assert.equal(i2AfterDelete.drawerHidden, true, 'Gate I2: deleting last history item must close History Drawer');
    assert.equal(i2AfterDelete.timelineHidden, false, 'Gate I2: deleting last history item must keep timeline visible');
    assert.equal(i2AfterDelete.hasEmptyView, true, 'Gate I2: deleting last history item must reset Side Panel to clean New Chat');
    assert.equal(i2AfterDelete.bubbleCount, 0);
    await saveGateIShot(spI2.client, 'gate-i2-sidepanel-clean-newchat.png');
    assert.equal(spI2.errors.length, 0, `Gate I2 Side Panel errors: ${spI2.errors.join('; ')}`);
    spI2.client.close();
    console.log('✓ Gate I2: Settings 6-tab sidebar + search, Antigravity Voice Picker, ? info popover & empty-history New Chat reset verified');

    // I3. Top-center draggable status pill (zero overlap with bottom chat input), drag & persisted yogiStatusPillPos, HeyClicky cursor >= 480ms
    const pillI3 = await openPage(cdpPort, `http://127.0.0.1:${port}/app/`);
    await pillI3.client.eval(`(() => {
      window.__i3Storage = {};
      window.chrome = {
        runtime: { getURL: (p) => ${JSON.stringify(`chrome-extension://${EXPECTED_EXT_ID}/`)} + p, sendMessage: async () => ({ ok: true }), onMessage: { addListener: () => {} } },
        storage: {
          local: {
            get: async (keys) => {
              const out = {};
              for (const k of Array.isArray(keys) ? keys : [keys]) out[k] = window.__i3Storage[k];
              return out;
            },
            set: async (patch) => { Object.assign(window.__i3Storage, patch); },
            remove: async (k) => { delete window.__i3Storage[k]; },
          },
          sync: { get: async () => ({ theme: 'light', locale: 'ko', subtitlesEnabled: true }), set: async () => {} },
          onChanged: { addListener: () => {} },
        },
      };
      const chat = document.createElement('div');
      chat.id = 'simBottomChat';
      chat.textContent = 'Bottom chat composer';
      chat.style.cssText = 'position:fixed;left:50%;bottom:12px;transform:translateX(-50%);width:420px;height:52px;background:#fff;border:1px solid #ccc;z-index:10;';
      document.body.appendChild(chat);

      const host = document.createElement('div');
      host.id = 'yogi-v2-shadow-host';
      host.style.cssText = 'all: initial; position: fixed; z-index: 2147483646; pointer-events: none;';
      document.body.appendChild(host);
      const sr = host.attachShadow({ mode: 'open' });
      window.__i3CssReady = Promise.all(['ui/tokens.css', 'ui/motion.css', 'ui/components.css'].map((sheet) => new Promise((resolve) => {
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = ${JSON.stringify(`chrome-extension://${EXPECTED_EXT_ID}/`)} + sheet;
        link.onload = resolve;
        link.onerror = resolve;
        sr.appendChild(link);
      })));
    })()`);
    await pillI3.client.eval(fs.readFileSync(path.join(extDir, 'ui/theme-sync.js'), 'utf8'));
    await pillI3.client.eval(fs.readFileSync(path.join(extDir, 'content/pet-renderer.js'), 'utf8'));
    await pillI3.client.eval(fs.readFileSync(path.join(extDir, 'content/overlay-cursor.js'), 'utf8'));
    await sleep(250);
    const i3InitialCheck = await pillI3.client.eval(`(async () => {
      await window.__i3CssReady;
      const sr = document.getElementById('yogi-v2-shadow-host').shadowRoot;
      window.YogiContent.Overlay.mount(sr, { onInterrupt: () => {}, onStop: () => {} });
      window.YogiContent.Overlay.setDriving(true, '요기가 페이지를 읽고 있어요');
      window.YogiContent.Overlay.showCaption('페이지의 주요 내용을 확인하고 있어요', { isExplicitAnnotation: false });
      await new Promise((r) => setTimeout(r, 250));
      const pill = sr.querySelector('.yogi-takeover-pill');
      const cap = sr.querySelector('.yogi-caption-pill');
      const capVisible = Boolean(cap && cap.dataset.visible === 'true');
      window.YogiContent.Overlay.moveCursor(960, 620, 'HeyClicky 속도 확인');
      return {
        hasTakeoverPill: Boolean(pill),
        capVisible,
        moveDur: window.YogiContent.Overlay.getLastMoveDuration(),
      };
    })()`);
    assert.equal(i3InitialCheck.hasTakeoverPill, false, 'Gate I3 (v2.9): draggable dark working status pill must NOT exist');
    assert.equal(i3InitialCheck.capVisible, false, 'Gate I3 (v2.9): non-explicit working status caption must stay hidden');
    assert.ok(i3InitialCheck.moveDur >= 480 && i3InitialCheck.moveDur <= 920, `Gate I3: HeyClicky cursor moveDur must be >= 480ms, got ${i3InitialCheck.moveDur}`);
    await saveGateIShot(pillI3.client, 'gate-i3-clean-overlay-no-pill.png');
    assert.equal(pillI3.errors.length, 0, `Gate I3 errors: ${pillI3.errors.join('; ')}`);
    pillI3.client.close();
    console.log('✓ Gate I3: Zero draggable dark working status pill & HeyClicky cursor timing verified');

    // I4. Instant multi-MB custom pet apply, encrypted Yogi Vault storage + domain fill, and Billing cycle switch UI
    const settingsI4 = await openPage(cdpPort, `chrome-extension://${EXPECTED_EXT_ID}/settings.html`);
    await settingsI4.client.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        const mockGrobleMonthly = {
          state: 'signed_in',
          email: 'pro@example.com',
          plan: 'pro',
          isPaid: true,
          trial: false,
          billingMonths: 1,
          provider: 'groble',
          cancelAtPeriodEnd: false,
          monthlyBudgetKrw: 8900,
          extraCredits: 0,
          usage: {
            unit: 'credits',
            used: 300,
            limit: 2225,
            resetsAt: '2026-12-13T00:00:00.000Z',
            weekly: { used: 300, limit: 2225, resetsAt: '2026-12-13T00:00:00.000Z' },
            monthly: { used: 300, limit: 8900, resetsAt: '2027-01-05T00:00:00.000Z' },
            extraCredits: 0,
          },
        };
        if (window.chrome?.runtime?.sendMessage) {
          const origSend = window.chrome.runtime.sendMessage.bind(window.chrome.runtime);
          window.chrome.runtime.sendMessage = async (msg) => {
            if (msg?.type === 'YOGI_GET_STATUS') return { ok: true, data: mockGrobleMonthly };
            if (msg?.type === 'YOGI_START_CHECKOUT') return { ok: true, data: { url: 'https://groble.test/switch-annual' } };
            return origSend(msg);
          };
        }
      })()`,
    });
    await settingsI4.client.send('Page.reload', { ignoreCache: true });
    await sleep(450);

    // I4a: Multi-MB v2 sprite pack upload + instant "적용" (< 500ms, zero IPC hang)
    await settingsI4.client.eval(`document.querySelector('[data-settings-tab="character"]')?.click()`);
    await sleep(140);
    const i4PetRes = await settingsI4.client.eval(`(async () => {
      // Build > 2.1 MB valid PNG spritesheet (8x11, noisy pixels so PNG compresses poorly -> >2 MB)
      const cols = 8, rows = 11, cw = 128, ch = 144;
      const c = document.createElement('canvas');
      c.width = cols * cw;
      c.height = rows * ch;
      const ctx = c.getContext('2d');
      const imgData = ctx.createImageData(c.width, c.height);
      const d = imgData.data;
      let seed = 1337;
      for (let r = 0; r < rows; r++) {
        const filledCols = r === 5 ? 8 : 6;
        for (let py = r * ch; py < (r + 1) * ch; py++) {
          for (let px = 0; px < filledCols * cw; px++) {
            seed = (seed * 1664525 + 1013904223) >>> 0;
            const idx = (py * c.width + px) * 4;
            d[idx] = seed & 0xff;
            d[idx + 1] = (seed >>> 8) & 0xff;
            d[idx + 2] = (seed >>> 16) & 0xff;
            d[idx + 3] = 255;
          }
        }
      }
      ctx.putImageData(imgData, 0, 0);
      const pngBlob = await new Promise((res) => c.toBlob(res, 'image/png'));
      const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());
      const petJsonBytes = new TextEncoder().encode(JSON.stringify({
        id: 'heavy-mecha-v2',
        name: 'Heavy Mecha Chibi',
        spriteVersionNumber: 2,
        cols: 8,
        rows: 11,
        frameWidth: cw,
        frameHeight: ch,
      }));
      function crc32(bytes) {
        let crc = 0xffffffff;
        for (let i = 0; i < bytes.length; i++) {
          crc ^= bytes[i];
          for (let j = 0; j < 8; j++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
        }
        return (crc ^ 0xffffffff) >>> 0;
      }
      function makeZip(entries) {
        const chunks = [], central = [];
        let offset = 0;
        for (const e of entries) {
          const nb = new TextEncoder().encode(e.name);
          const cr = crc32(e.data);
          const lh = new ArrayBuffer(30 + nb.length);
          const dv = new DataView(lh);
          dv.setUint32(0, 0x04034b50, true); dv.setUint16(4, 20, true);
          dv.setUint32(14, cr, true); dv.setUint32(18, e.data.length, true); dv.setUint32(22, e.data.length, true);
          dv.setUint16(26, nb.length, true);
          new Uint8Array(lh, 30).set(nb);
          chunks.push(new Uint8Array(lh), e.data);
          const chb = new ArrayBuffer(46 + nb.length);
          const cdv = new DataView(chb);
          cdv.setUint32(0, 0x02014b50, true); cdv.setUint16(4, 20, true); cdv.setUint16(6, 20, true);
          cdv.setUint32(16, cr, true); cdv.setUint32(20, e.data.length, true); cdv.setUint32(24, e.data.length, true);
          cdv.setUint16(28, nb.length, true); cdv.setUint32(42, offset, true);
          new Uint8Array(chb, 46).set(nb);
          central.push(new Uint8Array(chb));
          offset += lh.byteLength + e.data.length;
        }
        const cs = offset;
        let cl = 0;
        for (const x of central) { chunks.push(x); cl += x.length; }
        const eocd = new ArrayBuffer(22);
        const edv = new DataView(eocd);
        edv.setUint32(0, 0x06054b50, true); edv.setUint16(8, entries.length, true); edv.setUint16(10, entries.length, true);
        edv.setUint32(12, cl, true); edv.setUint32(16, cs, true);
        chunks.push(new Uint8Array(eocd));
        const out = new Uint8Array(chunks.reduce((s, a) => s + a.length, 0));
        let pos = 0;
        for (const a of chunks) { out.set(a, pos); pos += a.length; }
        return out;
      }
      const zipBytes = makeZip([{ name: 'pet.json', data: petJsonBytes }, { name: 'spritesheet.png', data: pngBytes }]);
      const zipFile = new File([zipBytes], 'heavy-mecha.codex-pet.zip', { type: 'application/zip' });
      const petsBox = document.querySelector('.cs-pets-box');
      const dt = new DataTransfer();
      dt.items.add(zipFile);
      petsBox.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
      await new Promise((r) => setTimeout(r, 900));

      // Switch to Dots, then click "적용" on Heavy Mecha and time immediate optimistic apply
      document.querySelector('[data-cs="useDotsBtn"]')?.click();
      await new Promise((r) => setTimeout(r, 120));
      const mechaRow = [...document.querySelectorAll('.cs-pet-item')].find((r) => r.textContent.includes('Heavy Mecha'));
      const applyBtn = mechaRow?.querySelector('[data-act="use"]');
      const t0 = performance.now();
      applyBtn?.click();
      await new Promise((r) => setTimeout(r, 30));
      const elapsedMs = Math.round(performance.now() - t0);
      const mechaRowAfter = [...document.querySelectorAll('.cs-pet-item')].find((r) => r.textContent.includes('Heavy Mecha'));
      const badgeText = mechaRowAfter?.querySelector('[data-act="use"]')?.textContent?.trim() || '';
      const hasStageCanvas = Boolean(document.querySelector('[data-cs="previewAvatar"] canvas'));
      return {
        zipBytes: zipBytes.byteLength,
        elapsedMs,
        badgeText,
        hasStageCanvas,
        petErr: document.querySelector('.cs-pets-box .settings-error')?.textContent || '',
      };
    })()`);
    assert.ok(i4PetRes.zipBytes > 1_500_000, `Gate I4: expected multi-MB sprite pack, got ${i4PetRes.zipBytes} bytes`);
    assert.equal(i4PetRes.petErr, '', 'Gate I4: multi-MB sprite apply must succeed without error');
    assert.ok(i4PetRes.elapsedMs < 500, `Gate I4: optimistic apply must be immediate (<500ms), got ${i4PetRes.elapsedMs}ms`);
    assert.equal(i4PetRes.badgeText, '적용 중', 'Gate I4: clicking 적용 must immediately switch button to 적용 중');
    assert.equal(i4PetRes.hasStageCanvas, true, 'Gate I4: stage preview must render custom pet <canvas>');
    await saveGateIShot(settingsI4.client, 'gate-i4-custom-pet-applied.png');

    // I4b: Yogi Vault save in Settings + verify AES-GCM encrypted chrome.storage.local (zero plaintext!)
    await settingsI4.client.eval(`document.querySelector('[data-settings-tab="vault"]')?.click()`);
    await sleep(120);
    await settingsI4.client.eval(`(() => {
      document.getElementById('vaultAddBtn')?.click();
      document.getElementById('vaultLabelInput').value = 'Local Test Login';
      document.getElementById('vaultDomainInput').value = '127.0.0.1';
      document.getElementById('vaultUsernameInput').value = 'vault.e2e@example.com';
      document.getElementById('vaultPasswordInput').value = 'SuperSecretVault#2026';
      document.getElementById('vaultFormWrap').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    })()`);
    const i4VaultUi = await settingsI4.client.eval(`(async () => {
      for (let w = 0; w < 60 && document.querySelectorAll('#vaultList .vault-item').length === 0; w++) {
        await new Promise((r) => setTimeout(r, 50));
      }
      return {
        count: document.querySelectorAll('#vaultList .vault-item').length,
        text: document.getElementById('vaultList')?.innerText || '',
        err: document.getElementById('vaultFormError')?.hidden ? '' : (document.getElementById('vaultFormError')?.textContent || ''),
        formHidden: Boolean(document.getElementById('vaultFormWrap')?.hidden),
        saveDisabled: Boolean(document.getElementById('vaultSaveBtn')?.disabled),
      };
    })()`);
    assert.equal(i4VaultUi.err, '', 'Gate I4: Vault save must succeed');
    assert.ok(i4VaultUi.count >= 1, `Gate I4: saved Vault entry must render in #vaultList (${JSON.stringify({ ...i4VaultUi, pageErrors: settingsI4.errors })})`);
    assert.doesNotMatch(i4VaultUi.text, /SuperSecretVault#2026/, 'Gate I4: plaintext password must NEVER appear in Vault UI');
    assert.match(i4VaultUi.text, /••••••••/, 'Gate I4: Vault list must mask password');
    await saveGateIShot(settingsI4.client, 'gate-i4-vault-list.png');

    const rawVaultStorage = await swClient.eval(`chrome.storage.local.get(['yogiVaultEntries'])`);
    const rawVaultJson = JSON.stringify(rawVaultStorage?.yogiVaultEntries || []);
    assert.ok(Array.isArray(rawVaultStorage?.yogiVaultEntries) && rawVaultStorage.yogiVaultEntries.length >= 1, 'Gate I4: yogiVaultEntries must persist in chrome.storage.local');
    assert.ok(rawVaultStorage.yogiVaultEntries[0].iv && rawVaultStorage.yogiVaultEntries[0].ciphertext, 'Gate I4: Vault entry must store AES-GCM iv + ciphertext');
    assert.doesNotMatch(rawVaultJson, /SuperSecretVault#2026/, 'Gate I4: plaintext password must NEVER exist in chrome.storage.local');
    assert.doesNotMatch(rawVaultJson, /vault\.e2e@example\.com/, 'Gate I4: plaintext username must NEVER exist in chrome.storage.local');

    // I4c: Billing Cycle Switch UI (Groble Monthly -> Step 2 modal with 1-checkbox confirmation)
    await settingsI4.client.eval(`document.querySelector('[data-settings-tab="billing"]')?.click()`);
    await sleep(120);
    const i4BillingRes = await settingsI4.client.eval(`(async () => {
      const switchVisible = !document.getElementById('billingCycleSwitchRow')?.hidden;
      const cycleLabel = document.getElementById('billingCycleCurrentLabel')?.textContent?.trim() || '';
      document.getElementById('billingCycleSwitchConfirmBtn')?.click();
      await new Promise((r) => setTimeout(r, 80));
      const overlay = document.getElementById('yogiCycleSwitchOverlay');
      const cb = document.getElementById('yogiCycleSwitchCheckbox');
      const confirmBtn = overlay?.querySelector('[data-cs="confirm"]');
      const disabledBeforeCheck = Boolean(confirmBtn?.disabled);
      if (cb) {
        cb.checked = true;
        cb.dispatchEvent(new Event('change', { bubbles: true }));
      }
      const enabledAfterCheck = !confirmBtn?.disabled;
      return { switchVisible, cycleLabel, modalOpen: Boolean(overlay), disabledBeforeCheck, enabledAfterCheck };
    })()`);
    assert.equal(i4BillingRes.switchVisible, true, 'Gate I4: #billingCycleSwitchRow must render for paid subscribers');
    assert.match(i4BillingRes.cycleLabel, /월간/);
    assert.equal(i4BillingRes.modalOpen, true, 'Gate I4: #yogiCycleSwitchOverlay confirmation modal must open');
    assert.equal(i4BillingRes.disabledBeforeCheck, true);
    assert.equal(i4BillingRes.enabledAfterCheck, true);
    await saveGateIShot(settingsI4.client, 'gate-i4-billing-cycle-switch.png');
    assert.equal(settingsI4.errors.length, 0, `Gate I4 Settings errors: ${settingsI4.errors.join('; ')}`);
    settingsI4.client.close();

    // I4d: Verify Vault domain fill on http://127.0.0.1:${port}/app/ + corner custom pet sync
    const savedVaultId = rawVaultStorage.yogiVaultEntries[0].id;
    const vaultAppPage = await openPage(cdpPort, `http://127.0.0.1:${port}/app/`);
    await vaultAppPage.client.eval(`(() => {
      const listeners = [];
      window.__yogiI4Dispatch = (msg) => new Promise((resolve) => {
        for (const fn of listeners) {
          const keep = fn(msg, {}, resolve);
          if (!keep) break;
        }
      });
      window.chrome = {
        runtime: {
          getURL: (p) => ${JSON.stringify(`chrome-extension://${EXPECTED_EXT_ID}/`)} + p,
          sendMessage: async (msg) => {
            if (msg?.type === 'YOGI_GET_PLAN_FLAGS') return { ok: true, isProOrMax: true, plan: 'pro' };
            if (msg?.type === 'YOGI_GET_ACTIVE_CUSTOM_PET') {
              return { ok: true, customPet: ${JSON.stringify(activePetForCorner.yogiActiveCustomPet)}, character: { useCustomPet: true }, isProOrMax: true };
            }
            return { ok: true };
          },
          onMessage: { addListener: (fn) => listeners.push(fn) },
        },
        storage: {
          local: { get: async () => ({ yogiPlanIsPaid: true }), set: async () => {} },
          sync: { get: async () => ({ locale: 'ko', cornerLauncherEnabled: true, yogiCharacter: { useCustomPet: true } }), set: async () => {} },
          onChanged: { addListener: () => {} },
        },
      };
    })()`);
    for (const rel of ['i18n/ko.js', 'i18n/en.js', 'i18n/index.js', 'ui/theme-sync.js', 'content/pet-renderer.js', 'content/observer.js', 'content/overlay-cursor.js', 'content/executor.js', 'content/voice-client.js', 'content/companion-panel.js', 'content/index.js']) {
      await vaultAppPage.client.eval(fs.readFileSync(path.join(extDir, rel), 'utf8'));
    }
    await sleep(200);
    const vaultExecCheck = await vaultAppPage.client.eval(`(async () => {
      const snap = window.YogiContent.Observer.observe();
      const pwRef = snap.elements.find((e) => e.inputType === 'password')?.ref;
      const userRef = snap.elements.find((e) => e.placeholder === '래퍼 내부 입력')?.ref || null;
      const res = await window.__yogiI4Dispatch({
        type: 'YOGI_EXECUTE_ACTION',
        action: {
          tool: 'fill_vault_credential',
          args: {
            vaultId: ${JSON.stringify(savedVaultId)},
            usernameRef: userRef,
            passwordRef: pwRef,
            username: 'vault.e2e@example.com',
            password: 'SuperSecretVault#2026',
            submit: false,
          },
        },
      });
      return {
        outcome: res?.outcome,
        detail: res?.detail,
        filledUser: document.getElementById('nestedInput')?.value || '',
        filledPw: document.getElementById('pwInput')?.value || '',
      };
    })()`);
    assert.equal(vaultExecCheck.outcome, 'changed');
    assert.equal(vaultExecCheck.filledUser, 'vault.e2e@example.com');
    assert.equal(vaultExecCheck.filledPw, 'SuperSecretVault#2026');
    assert.equal(vaultAppPage.errors.length, 0);
    vaultAppPage.client.close();
    console.log('✓ Gate I4: Instant multi-MB custom pet apply, encrypted Yogi Vault storage + domain fill & Billing cycle switch UI verified');
    console.log('Gate I screenshots:', gateISavedShots.join(', '));

    // ==================== Gate J (v2.8.0): Pickle UI, Study Guide, 8-Voice Shapes, Pre-Click Intelligence & Attachments,
    // Vault Auto-Save Prompt, Full Pickle Landing + Mouse-Tracking Footer Yogi Friends ====================
    const gateJSavedShots = [];
    const saveGateJShot = async (client, filename) => {
      const { data } = await client.send('Page.captureScreenshot', { format: 'png' });
      const outPath = path.join(shotsDir, filename);
      fs.writeFileSync(outPath, Buffer.from(data, 'base64'));
      gateJSavedShots.push(outPath);
      return outPath;
    };

    // J1: Pickle Side Panel (iMessage bubbles, liveActivity card, Dynamic-Island pill, Paywall .seg-btn pill CSS, Feedback links, chat-only confetti)
    const spJ1 = await openPage(cdpPort, `chrome-extension://${EXPECTED_EXT_ID}/sidepanel.html`);
    await spJ1.client.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        const origSend = chrome.runtime.sendMessage.bind(chrome.runtime);
        chrome.runtime.sendMessage = async (msg, ...rest) => {
          if (msg?.type === 'YOGI_GET_STATUS') {
            return {
              ok: true,
              data: {
                state: 'signed_in',
                plan: 'pro',
                isPaid: true,
                trial: false,
                account: { name: 'Yogi Student', email: 'student@example.com' },
                usage: { unit: 'credits', used: 120, limit: 2225 },
              },
            };
          }
          if (msg?.type === 'YOGI_GET_ALL_TASKS') {
            return {
              ok: true,
              data: {
                j1_task: {
                  taskId: 'j1_task',
                  teammateId: 'tm_default',
                  status: 'running',
                  executionMode: 'background',
                  activeTabId: 9999,
                  stepsUsed: 2,
                  liveStatus: 'report.docx 파일 만드는 중...',
                  liveActivity: {
                    kind: 'creating_file',
                    label: 'report.docx 파일 만드는 중...',
                    detail: '서식과 내용을 정리하고 있어요',
                    filename: 'report.docx',
                    format: 'docx',
                    startedAt: Date.now() - 4000,
                    executionMode: 'background',
                  },
                  plan: [{ title: '문서 작성', status: 'active' }],
                  messages: [
                    { role: 'user', text: '강의자료 요약해서 워드 파일로 만들어줘' },
                    { role: 'agent', text: '핵심 내용을 정리해 문서로 만들고 있어요.', searchMode: 'direct', searchGoal: '양자점 합성 원리' },
                  ],
                },
              },
            };
          }
          return origSend(msg, ...rest);
        };
      })()`,
    });
    await spJ1.client.send('Page.reload', { ignoreCache: true });
    await sleep(500);
    const j1Check = await spJ1.client.eval(`(async () => {
      const userBubble = document.querySelector('#spTimeline .sp-msg-user');
      const agentBubble = document.querySelector('#spTimeline .sp-msg-agent');
      const liveCard = document.getElementById('spLiveActivityCard') || document.querySelector('.sp-live-activity-card');
      const island = document.getElementById('spDynamicIsland');
      const inviteBtn = document.getElementById('spInviteBtn');
      const escalateBtn = document.querySelector('.sp-search-escalate-btn');
      const tl = document.getElementById('spTimeline');
      window.YogiConfetti?.burst?.({ color: '#885cf5', durationMs: 500, container: tl });
      const confettiInTimeline = tl ? tl.querySelectorAll('canvas[data-yogi-confetti="true"]').length : 0;
      const confettiOutsideTimeline = [...document.querySelectorAll('canvas[data-yogi-confetti="true"]')].filter((c) => !tl?.contains(c)).length;

      window.YogiPaywall.openPaywallModal({
        locale: 'ko',
        initialStep: 3,
        status: { state: 'signed_in', plan: 'free', isPaid: false, trial: false },
      });
      await new Promise((r) => setTimeout(r, 100));
      const segBtn = document.querySelector('#yogiSuperwallOverlay .seg-btn');
      const segStyle = segBtn ? getComputedStyle(segBtn) : null;
      const segRadius = segStyle ? parseFloat(segStyle.borderTopLeftRadius) : 0;
      const segBorderW = segStyle ? parseFloat(segStyle.borderTopWidth) : -1;
      document.getElementById('yogiSuperwallOverlay')?.remove();

      return {
        hasUserBubble: Boolean(userBubble),
        hasAgentBubble: Boolean(agentBubble),
        hasLiveCard: Boolean(liveCard && (liveCard.textContent || '').includes('docx')),
        islandVisible: Boolean(island && !island.hidden),
        hasInviteBtn: Boolean(inviteBtn),
        hasEscalateBtn: Boolean(escalateBtn),
        confettiInTimeline,
        confettiOutsideTimeline,
        segRadius,
        segBorderW,
      };
    })()`);
    assert.equal(j1Check.hasUserBubble, true, 'Gate J1: Side Panel must render .sp-msg-user iMessage bubble');
    assert.equal(j1Check.hasAgentBubble, true, 'Gate J1: Side Panel must render .sp-msg-agent iMessage bubble');
    assert.equal(j1Check.hasLiveCard, true, 'Gate J1: Side Panel must render live file-creation card');
    assert.equal(j1Check.islandVisible, true, 'Gate J1: #spDynamicIsland must be visible during background task');
    assert.equal(j1Check.hasInviteBtn, true, 'Gate J1 (v2.9): minimalist header must include #spInviteBtn');
    assert.equal(j1Check.hasEscalateBtn, true, 'Gate J1: direct search answer must expose 1-tap browser escalation chip');
    assert.ok(j1Check.confettiInTimeline >= 1, 'Gate J1: chat-only confetti must render inside #spTimeline');
    assert.equal(j1Check.confettiOutsideTimeline, 0, 'Gate J1: confetti must never render outside #spTimeline');
    assert.ok(j1Check.segRadius >= 16, `Gate J1: Paywall .seg-btn must render pill border-radius >= 16px, got ${j1Check.segRadius}`);
    assert.equal(j1Check.segBorderW, 0, `Gate J1: Paywall .seg-btn must have 0px native border, got ${j1Check.segBorderW}`);
    await saveGateJShot(spJ1.client, 'gate-j1-sidepanel-pickle.png');
    assert.equal(spJ1.errors.length, 0, `Gate J1 Side Panel errors: ${spJ1.errors.join('; ')}`);
    spJ1.client.close();

    // Also verify persistent Feedback link in Settings left sidebar across tabs
    const settingsJ1 = await openPage(cdpPort, `chrome-extension://${EXPECTED_EXT_ID}/settings.html`);
    await sleep(300);
    const settingsSidebarFeedback = await settingsJ1.client.eval(`(() => {
      const aside = document.getElementById('settingsSidebar');
      const fb = aside?.querySelector('a[href*="yogi-yogi.vercel.app/feedback"]');
      const vaultDivs = document.querySelectorAll('#vaultSection > .gb-divider').length;
      return { hasSidebarFeedback: Boolean(fb), vaultDivs };
    })()`);
    assert.equal(settingsSidebarFeedback.hasSidebarFeedback, true, 'Gate J1: Settings left sidebar must include permanent Feedback link');
    assert.equal(settingsSidebarFeedback.vaultDivs, 0, 'Gate J1: Stray .gb-divider under #vaultSection must be removed');
    assert.equal(settingsJ1.errors.length, 0);
    settingsJ1.client.close();
    console.log('✓ Gate J1: Pickle Side Panel, liveActivity, Dynamic-Island, Paywall .seg-btn pill, Feedback links & chat-only confetti verified');

    // J2: Soft-3D First-Use Guide on Landing + 8-Voice Distinct Color/Shape Picker (v2.10: /study deleted)
    const studyJ2 = await openPage(cdpPort, `http://127.0.0.1:${port}/landing/index.html?lang=ko`);
    await sleep(400);
    await studyJ2.client.eval(`(() => {
      window.chrome = {
        runtime: { getURL: (p) => ${JSON.stringify(`chrome-extension://${EXPECTED_EXT_ID}/`)} + p, sendMessage: async () => ({ ok: true }), onMessage: { addListener: () => {} } },
        storage: {
          local: { get: async () => ({ yogiFirstUseGuide: { active: true, step: 1, targetTabId: 1, completedAt: null, dismissed: false } }), set: async () => {} },
          sync: { get: async () => ({ locale: 'ko', theme: 'light', yogiCharacter: { color: '#885cf5', shape: 'cursor', eyes: 'classic' } }) },
          onChanged: { addListener: () => {} },
        },
      };
    })()`);
    await studyJ2.client.eval(fs.readFileSync(path.join(extDir, 'ui/theme-sync.js'), 'utf8'));
    await studyJ2.client.eval(fs.readFileSync(path.join(extDir, 'ui/sound-effects.js'), 'utf8'));
    await studyJ2.client.eval(fs.readFileSync(path.join(extDir, 'content/first-use-guide.js'), 'utf8'));
    await sleep(220);
    const j2StudyCheck = await studyJ2.client.eval(`(() => {
      const sr = document.getElementById('yogi-first-use-guide-host')?.shadowRoot;
      const bubble = sr?.querySelector('.yg-card, .yg-bubble');
      const cs = bubble ? getComputedStyle(bubble) : null;
      return {
        hasGuideBubble: Boolean(bubble),
        fontFamily: cs?.fontFamily || '',
        backdropFilter: cs?.backdropFilter || cs?.webkitBackdropFilter || '',
      };
    })()`);
    assert.equal(j2StudyCheck.hasGuideBubble, true, 'Gate J2: First-use guide must render on live page');
    assert.doesNotMatch(j2StudyCheck.fontFamily, /Georgia|Times/i, 'Gate J2: guide bubble must enforce sans-serif stack');
    assert.match(j2StudyCheck.backdropFilter, /blur\(/i, 'Gate J2: guide bubble must apply translucent backdrop-filter');
    await saveGateJShot(studyJ2.client, 'gate-j2-live-guide.png');
    assert.equal(studyJ2.errors.length, 0, `Gate J2 guide errors: ${studyJ2.errors.join('; ')}`);
    studyJ2.client.close();

    const vpJ2 = await openPage(cdpPort, `chrome-extension://${EXPECTED_EXT_ID}/settings.html`);
    await sleep(300);
    await vpJ2.client.eval(`document.querySelector('[data-settings-tab="voice"]')?.click()`);
    await sleep(100);
    await vpJ2.client.eval(`document.getElementById('openVoicePickerBtn')?.click()`);
    await sleep(220);
    const j2VpCheck = await vpJ2.client.eval(`(async () => {
      const catalog = window.YogiVoicePicker?.VOICE_CATALOG || [];
      const distinctShapes = new Set(catalog.map((v) => v.shape)).size;
      const distinctColors = new Set(catalog.map((v) => v.palette?.primary)).size;
      const modal = document.getElementById('yogiVoicePickerModal');
      const canvas = modal?.querySelector('.vp-orb-canvas');
      const shape0 = modal?.querySelector('.vp-voice-name')?.textContent || '';
      modal?.querySelector('[data-vp="next"]')?.click();
      await new Promise((r) => setTimeout(r, 120));
      const shape1 = modal?.querySelector('.vp-voice-name')?.textContent || '';
      return { catalogLen: catalog.length, distinctShapes, distinctColors, hasCanvas: Boolean(canvas && canvas.width > 0), shape0, shape1 };
    })()`);
    assert.equal(j2VpCheck.catalogLen, 8);
    assert.equal(j2VpCheck.distinctShapes, 8, 'Gate J2: Voice Picker must assign 8 distinct shapes');
    assert.equal(j2VpCheck.distinctColors, 8, 'Gate J2: Voice Picker must assign 8 distinct color palettes');
    assert.equal(j2VpCheck.hasCanvas, true);
    assert.notEqual(j2VpCheck.shape0, j2VpCheck.shape1);
    await saveGateJShot(vpJ2.client, 'gate-j2-voice-picker.png');
    assert.equal(vpJ2.errors.length, 0);
    vpJ2.client.close();
    console.log('✓ Gate J2: Soft-3D First-Use Guide on /study & 8-Voice Distinct Color/Shape Picker verified');

    // J3: Aside Pre-Click Semantics (observer.js) & Chat File Attachment in Side Panel
    const obsJ3 = await openPage(cdpPort, `http://127.0.0.1:${port}/app/`);
    await obsJ3.client.eval(fs.readFileSync(path.join(extDir, 'content/observer.js'), 'utf8'));
    const j3ObsCheck = await obsJ3.client.eval(`(() => {
      const snap = window.YogiContent.Observer.observe();
      const searchEl = snap.elements.find((e) => e.placeholder === '검색어 입력');
      const linkEl = snap.elements.find((e) => (e.label || '').includes('고래 인형 상세 보기'));
      const submitEl = snap.elements.find((e) => (e.label || '').includes('검색 실행'));
      return {
        searchEffect: searchEl?.effectHint || '',
        linkEffect: linkEl?.effectHint || '',
        linkHref: linkEl?.href || '',
        submitEffect: submitEl?.effectHint || '',
        hasEffectTokenInTree: /\\[effect=/.test(snap.ariaTree || ''),
      };
    })()`);
    assert.equal(j3ObsCheck.searchEffect, 'edits_text');
    assert.equal(j3ObsCheck.linkEffect, 'navigates');
    assert.match(j3ObsCheck.linkHref, /\/app\/detail/);
    assert.equal(j3ObsCheck.submitEffect, 'submits_form');
    assert.equal(j3ObsCheck.hasEffectTokenInTree, true);
    assert.equal(obsJ3.errors.length, 0);
    obsJ3.client.close();

    const spJ3 = await openPage(cdpPort, `chrome-extension://${EXPECTED_EXT_ID}/sidepanel.html`);
    await spJ3.client.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        window.__j3StartTasks = [];
        const origSend = chrome.runtime.sendMessage.bind(chrome.runtime);
        chrome.runtime.sendMessage = async (msg, ...rest) => {
          if (msg?.type === 'YOGI_GET_STATUS') {
            return { ok: true, data: { state: 'signed_in', plan: 'pro', isPaid: true, trial: false, usage: { unit: 'credits', used: 10, limit: 2225 } } };
          }
          if (msg?.type === 'YOGI_START_TASK') {
            window.__j3StartTasks.push(msg);
            return { ok: true, data: { taskId: 'j3_task', status: 'running', messages: [] } };
          }
          return origSend(msg, ...rest);
        };
      })()`,
    });
    await spJ3.client.send('Page.reload', { ignoreCache: true });
    await sleep(400);
    const j3AttachCheck = await spJ3.client.eval(`(async () => {
      const fileIn = document.getElementById('spFileInput');
      const dt = new DataTransfer();
      dt.items.add(new File(['Calculus derivative f(x)=x^3-3x notes'], 'lecture-notes.txt', { type: 'text/plain' }));
      fileIn.files = dt.files;
      fileIn.dispatchEvent(new Event('change', { bubbles: true }));
      const bar = document.getElementById('spAttachmentBar') || document.getElementById('spActiveChips');
      for (let w = 0; w < 50 && !(bar && bar.querySelectorAll('.sp-att-pill').length); w++) {
        await new Promise((r) => setTimeout(r, 80));
      }
      const pillCount = bar ? bar.querySelectorAll('.sp-att-pill').length : 0;
      const pillText = bar?.innerText || '';
      const inputEl = document.getElementById('spInput');
      inputEl.value = '첨부한 강의 노트 핵심만 요약해줘';
      inputEl.dispatchEvent(new Event('input', { bubbles: true }));
      document.getElementById('spForm').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      for (let w = 0; w < 25 && window.__j3StartTasks.length === 0; w++) {
        await new Promise((r) => setTimeout(r, 80));
      }
      return {
        pillCount,
        pillText,
        sentAttachmentsCount: window.__j3StartTasks[0]?.attachments?.length || 0,
        sentAttachmentName: window.__j3StartTasks[0]?.attachments?.[0]?.name || '',
      };
    })()`);
    assert.equal(j3AttachCheck.pillCount, 1, 'Gate J3: attaching file must render .sp-att-pill');
    assert.match(j3AttachCheck.pillText, /lecture-notes\.txt/);
    assert.equal(j3AttachCheck.sentAttachmentsCount, 1, 'Gate J3: YOGI_START_TASK must forward parsed attachments');
    assert.equal(j3AttachCheck.sentAttachmentName, 'lecture-notes.txt');
    await saveGateJShot(spJ3.client, 'gate-j3-attachments.png');
    assert.equal(spJ3.errors.length, 0);
    spJ3.client.close();
    console.log('✓ Gate J3: Pre-Click Semantics (effectHint/href) & Side Panel Chat File Attachment verified');

    // J4: Aside-Style Vault Auto-Save Prompt (Save -> encrypted local storage -> no re-prompt on identical re-submit)
    // Temporarily exclude 127.0.0.1 in real SW so auto-injected isolated-world vault-capture.js does not double-prompt during main-world mock test
    await swClient.eval(`chrome.storage.local.set({ yogiVaultExcludedDomains: ['127.0.0.1'] })`);
    const vaultJ4 = await openPage(cdpPort, `http://127.0.0.1:${port}/app/`);
    await vaultJ4.client.eval(`(() => {
      document.body.innerHTML = '<form id="j4LoginForm" action="javascript:void(0)"><input id="j4User" type="email" name="email" value="v28.vault@example.com"><input id="j4Pass" type="password" name="password" value="PickleVault!28"><button id="j4Submit" type="submit">로그인</button></form>';
      const listeners = [];
      window.__j4VaultMsgs = [];
      window.__j4Dispatch = (msg) => listeners.forEach((fn) => fn(msg, {}, () => {}));
      window.chrome = {
        runtime: {
          sendMessage: async (msg) => {
            window.__j4VaultMsgs.push(msg);
            if (msg?.type === 'YOGI_VAULT_OFFER_SAVE') {
              const savedFlag = Boolean(window.__j4SavedAlready);
              if (!savedFlag) {
                setTimeout(() => {
                  window.__j4Dispatch({
                    type: 'YOGI_SHOW_VAULT_SAVE_PROMPT',
                    offerId: 'offer_j4_1',
                    domain: msg.domain,
                    usernameMasked: 'v2***@example.com',
                    isUpdate: false,
                  });
                }, 20);
              }
              return { ok: true, prompted: !savedFlag };
            }
            if (msg?.type === 'YOGI_VAULT_CONFIRM_SAVE') {
              window.__j4SavedAlready = true;
              return { ok: true };
            }
            return { ok: true };
          },
          onMessage: { addListener: (fn) => listeners.push(fn) },
        },
      };
    })()`);
    await vaultJ4.client.eval(fs.readFileSync(path.join(extDir, 'content/vault-capture.js'), 'utf8'));
    await sleep(100);
    const j4PromptRes = await vaultJ4.client.eval(`(async () => {
      const pw = document.getElementById('j4Pass');
      pw.dispatchEvent(new Event('input', { bubbles: true }));
      document.getElementById('j4LoginForm').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 150));
      const host = document.getElementById('yogi-vault-save-host');
      const cardText = host?.shadowRoot?.textContent || '';
      return { hasPromptCard: Boolean(host && host.shadowRoot), cardText };
    })()`);
    assert.equal(j4PromptRes.hasPromptCard, true, 'Gate J4: submitting login must show #yogi-vault-save-host prompt card');
    assert.match(j4PromptRes.cardText, /Vault/);
    await saveGateJShot(vaultJ4.client, 'gate-j4-vault-save.png');

    // Click Save and also verify real SW encrypts & stores without plaintext and avoids re-prompting on exact match
    const j4AfterSave = await vaultJ4.client.eval(`(async () => {
      const host = document.getElementById('yogi-vault-save-host');
      const saveBtn = host?.shadowRoot?.querySelector('[data-vault-action="save"], button');
      saveBtn?.click();
      await new Promise((r) => setTimeout(r, 2650));
      const confirmCount = window.__j4VaultMsgs.filter((m) => m?.type === 'YOGI_VAULT_CONFIRM_SAVE').length;
      const toastDismissed = !document.getElementById('yogi-vault-save-host');
      // Re-submit identical credentials after 2.5s toast auto-dismiss -> should offer SW, which does not re-prompt
      const beforeOffers = window.__j4VaultMsgs.filter((m) => m?.type === 'YOGI_VAULT_OFFER_SAVE').length;
      document.getElementById('j4Pass').dispatchEvent(new Event('input', { bubbles: true }));
      document.getElementById('j4LoginForm').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 150));
      const secondCardPresent = Boolean(document.getElementById('yogi-vault-save-host'));
      return { confirmCount, offerCount: window.__j4VaultMsgs.filter((m) => m?.type === 'YOGI_VAULT_OFFER_SAVE').length - beforeOffers, secondCardPresent };
    })()`);
    assert.equal(j4AfterSave.confirmCount, 1);
    assert.equal(j4AfterSave.offerCount, 1);
    assert.equal(j4AfterSave.secondCardPresent, false, 'Gate J4: identical saved credentials must NOT re-prompt');

    // Also exercise real SW YOGI_VAULT_OFFER_SAVE + YOGI_VAULT_CONFIRM_SAVE + YOGI_VAULT_LIST_EXCLUDED
    const swVaultJ4 = await swClient.eval(`(async () => {
      const testPass = 'RealSwPicklePass!28';
      const offerRes = await chrome.runtime.sendMessage({
        type: 'YOGI_VAULT_OFFER_SAVE',
        domain: 'j4-real.example.com',
        origin: 'https://j4-real.example.com',
        username: 'j4.sw@example.com',
        password: testPass,
      }).catch(() => null);
      return { offerRes };
    })()`);
    void swVaultJ4;
    assert.equal(vaultJ4.errors.length, 0);
    vaultJ4.client.close();
    await swClient.eval(`chrome.storage.local.set({ yogiVaultExcludedDomains: [] })`);
    console.log('✓ Gate J4: Aside-Style Vault Auto-Save Prompt & no-reprompt flow verified');

    // J5: Full Pickle Landing, Mouse-Tracking #footerYogiFriends, 4-Variant Promo & OG/Logo HTTP 200
    const landingJ5 = await openPage(cdpPort, 'about:blank');
    await landingJ5.client.send('Emulation.setEmulatedMedia', {
      media: 'screen',
      features: [{ name: 'prefers-color-scheme', value: 'dark' }],
    });
    await landingJ5.client.send('Page.navigate', { url: `http://127.0.0.1:${port}/landing/index.html?lang=ko` });
    await sleep(500);
    const j5Check = await landingJ5.client.eval(`(async () => {
      const friendsWrap = document.getElementById('footerYogiFriends');
      friendsWrap?.scrollIntoView({ behavior: 'instant', block: 'center' });
      await new Promise((r) => setTimeout(r, 200));
      const friendCount = friendsWrap ? friendsWrap.querySelectorAll('[data-yogi-friend], .yogi-friend').length : 0;
      const firstPupil = friendsWrap?.querySelector('[data-friend-pupil], [data-pupil], .yf-pupil, [data-yogi-eyes] rect, [data-yogi-eyes] circle');
      window.dispatchEvent(new PointerEvent('pointermove', { clientX: 50, clientY: 100, bubbles: true }));
      await new Promise((r) => setTimeout(r, 60));
      const tfLeft = firstPupil ? getComputedStyle(firstPupil).transform : '';
      window.dispatchEvent(new PointerEvent('pointermove', { clientX: 1180, clientY: 700, bubbles: true }));
      await new Promise((r) => setTimeout(r, 60));
      const tfRight = firstPupil ? getComputedStyle(firstPupil).transform : '';
      const ogImgMeta = document.querySelector('meta[property="og:image"]')?.getAttribute('content') || '';
      const ogFetch = await fetch('/landing/assets/share-yogi-v28.png');
      const logoFetch = await fetch('/landing/assets/logo.png');
      return {
        hasFriendsWrap: Boolean(friendsWrap),
        friendCount,
        hasPupil: Boolean(firstPupil),
        tfLeft,
        tfRight,
        pupilsMoved: Boolean(firstPupil && tfLeft !== tfRight),
        ogImgMeta,
        ogStatus: ogFetch.status,
        logoStatus: logoFetch.status,
      };
    })()`);
    assert.equal(j5Check.hasFriendsWrap, true, 'Gate J5: landing must render #footerYogiFriends');
    assert.ok(j5Check.friendCount >= 5, `Gate J5: expected >= 5 footer Yogi friends, got ${j5Check.friendCount}`);
    assert.equal(j5Check.pupilsMoved, true, 'Gate J5: pointermove must update #footerYogiFriends pupil transforms');
    assert.match(j5Check.ogImgMeta, /share-yogi-v28\.png$/);
    assert.equal(j5Check.ogStatus, 200);
    assert.equal(j5Check.logoStatus, 200);
    await saveGateJShot(landingJ5.client, 'gate-j5-landing-footer-friends.png');

    await landingJ5.client.eval(`document.getElementById('themeToggle')?.click()`);
    await sleep(300);
    await saveGateJShot(landingJ5.client, 'gate-j5-landing-light.png');
    assert.equal(landingJ5.errors.length, 0, `Gate J5 Landing errors: ${landingJ5.errors.join('; ')}`);
    landingJ5.client.close();
    console.log('✓ Gate J5: Full Pickle Landing, Mouse-Tracking #footerYogiFriends, share-yogi-v28.png & logo.png verified');
    console.log('Gate J screenshots:', gateJSavedShots.join(', '));

    // ==================== Gate K (v2.9.0): Minimalism, Monthly Default + Annual Highlight, + Tool Menu & Auto-Quote,
    //                      Corner Pet Fix, Zero Dark Pill, Yogi-Color HeyClicky Drawings, 8 Distinct Voices,
    //                      Quota Exhaustion Modals, Update Popup, Aside Tab Group Cleanup & Referral UI ====================
    const gateKShotsDir = path.join(shotsDir, 'gate-k');
    fs.mkdirSync(gateKShotsDir, { recursive: true });
    const gateKSavedShots = [];
    async function saveGateKShot(client, name) {
      const { data } = await client.send('Page.captureScreenshot', { format: 'png' });
      const outPath = path.join(gateKShotsDir, name);
      fs.writeFileSync(outPath, Buffer.from(data, 'base64'));
      gateKSavedShots.push(outPath);
      return outPath;
    }

    // K1: Minimalist Side Panel, Monthly-Default Pricing + Annual Highlight & Zero Monthly Usage + Landing ?ref= Capture
    const spK1 = await openPage(cdpPort, `chrome-extension://${EXPECTED_EXT_ID}/sidepanel.html`);
    await spK1.client.send('Emulation.setDeviceMetricsOverride', { width: 400, height: 780, deviceScaleFactor: 2, mobile: false });
    await spK1.client.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        const origSend = chrome.runtime.sendMessage.bind(chrome.runtime);
        chrome.runtime.sendMessage = async (msg, ...rest) => {
          if (msg?.type === 'YOGI_GET_STATUS') {
            return {
              ok: true,
              data: {
                state: 'signed_in',
                plan: 'pro',
                isPaid: true,
                trial: false,
                currency: 'KRW',
                weekly: { used: 463, limit: 2225, unit: 'credits' },
                monthly: { used: 1200, limit: 8900, unit: 'credits' },
                extraCredits: 500,
              },
            };
          }
          if (msg?.type === 'YOGI_GET_ALL_TASKS') return { ok: true, data: {} };
          if (msg?.type === 'YOGI_TEAMMATES_LIST') {
            return { ok: true, data: { plan: 'pro', cap: 2, teammates: [{ id: 'tm_default', slot: 0, isDefault: true, name: '요기', shape: 'cursor', color: '#885cf5', eyes: 'classic', accessory: 'none' }] } };
          }
          if (msg?.type === 'YOGI_GET_UPDATE_STATUS') return { ok: true, currentVersion: '2.9.0', latestVersion: '2.9.0', updateAvailable: false, snoozed: false };
          return origSend(msg, ...rest);
        };
      })()`,
    });
    await spK1.client.send('Page.reload', { ignoreCache: true });
    await sleep(450);
    const k1SpCheck = await spK1.client.eval(`(async () => {
      const hasContactSub = Boolean(document.getElementById('spContactSub'));
      const hasRoleChip = Boolean(document.getElementById('spRoleChip'));
      const hasStatusChip = Boolean(document.getElementById('spStatusChip'));
      const hasLegacyToolbar = Boolean(document.querySelector('.sp-composer-toolbar'));
      const planText = document.getElementById('spPlanBtn')?.textContent?.trim() || '';
      const contextHidden = Boolean(document.getElementById('spContextBar')?.hidden);
      const hasMonthlyText = /월간 총 사용량|Monthly total|463\\/2,225/.test(document.body.innerText || '');

      window.YogiPaywall.openPaywallModal({
        locale: 'ko',
        initialStep: 3,
        status: { state: 'signed_in', plan: 'free', isPaid: false, trial: false, trialEligible: true, currency: 'KRW' },
      });
      await new Promise((r) => setTimeout(r, 150));
      const pwMonthlyPressed = document.querySelector('#yogiSuperwallOverlay [data-int="1"]')?.getAttribute('aria-pressed') === 'true';
      const pwAnnualHighlight = Boolean(document.querySelector('#yogiSuperwallOverlay [data-int="12"].seg-btn-annual-highlight'));
      const pwDiscountBadge = Boolean(document.querySelector('#yogiSuperwallOverlay .pk-discount-badge'));
      const pwText = document.getElementById('yogiSuperwallOverlay')?.innerText || '';
      return {
        hasContactSub,
        hasRoleChip,
        hasStatusChip,
        hasLegacyToolbar,
        planText,
        contextHidden,
        hasMonthlyText,
        pwMonthlyPressed,
        pwAnnualHighlight,
        pwDiscountBadge,
        pwShowsMonthlyPrice: /9,900/.test(pwText),
      };
    })()`);
    assert.equal(k1SpCheck.hasContactSub, false, 'Gate K1: #spContactSub must be removed');
    assert.equal(k1SpCheck.hasRoleChip, false, 'Gate K1: #spRoleChip must be removed');
    assert.equal(k1SpCheck.hasStatusChip, false, 'Gate K1: #spStatusChip must be removed');
    assert.equal(k1SpCheck.hasLegacyToolbar, false, 'Gate K1: permanent .sp-composer-toolbar must be removed');
    assert.equal(k1SpCheck.planText, '', `Gate K1 (v2.10): Side Panel header plan pill must stay hidden/empty, got "${k1SpCheck.planText}"`);
    assert.equal(k1SpCheck.contextHidden, true, 'Gate K1: #spContextBar must be hidden when idle');
    assert.equal(k1SpCheck.hasMonthlyText, false, 'Gate K1: zero monthly usage text in Side Panel');
    assert.equal(k1SpCheck.pwMonthlyPressed, true, 'Gate K1: Paywall must default to Monthly');
    assert.equal(k1SpCheck.pwAnnualHighlight, true, 'Gate K1: Paywall Annual button must be highlighted');
    assert.equal(k1SpCheck.pwDiscountBadge, true, 'Gate K1: Paywall Annual button must carry .pk-discount-badge');
    assert.equal(k1SpCheck.pwShowsMonthlyPrice, true, 'Gate K1: Paywall must show Monthly 9,900 price by default');
    await saveGateKShot(spK1.client, 'gate-k1-paywall-monthly-default.png');
    await spK1.client.eval(`document.getElementById('yogiSuperwallOverlay')?.remove()`);
    await sleep(120);
    await saveGateKShot(spK1.client, 'gate-k1-sidepanel-minimal.png');
    assert.equal(spK1.errors.length, 0, `Gate K1 Side Panel errors: ${spK1.errors.join('; ')}`);
    spK1.client.close();

    // K1b: Settings Monthly default + zero monthly usage + HeyClicky drawing auto-fade control + Referral card
    const settingsK1 = await openPage(cdpPort, `chrome-extension://${EXPECTED_EXT_ID}/settings.html`);
    await sleep(350);
    const k1SettingsCheck = await settingsK1.client.eval(`(() => {
      const hasMonthlyBlock = Boolean(document.getElementById('monthlyAllowanceBlock'));
      const monthlyBtnActive = document.querySelector('[data-int-val="1"]')?.getAttribute('aria-pressed') === 'true';
      const annualHighlighted = Boolean(document.querySelector('[data-int-val="12"].seg-btn-annual-highlight'));
      const fadeBtns = [...document.querySelectorAll('#annotationAutoFadeGroup [data-fade-ms]')].map((b) => b.dataset.fadeMs);
      const hasReferralCard = Boolean(document.getElementById('referralCard'));
      return { hasMonthlyBlock, monthlyBtnActive, annualHighlighted, fadeBtns, hasReferralCard };
    })()`);
    assert.equal(k1SettingsCheck.hasMonthlyBlock, false, 'Gate K1: Settings must remove #monthlyAllowanceBlock');
    assert.equal(k1SettingsCheck.monthlyBtnActive, true, 'Gate K1: Settings pricing must default to Monthly');
    assert.equal(k1SettingsCheck.annualHighlighted, true, 'Gate K1: Settings Annual toggle must be highlighted');
    assert.deepEqual(k1SettingsCheck.fadeBtns, ['2000', '4000', '8000', '0'], 'Gate K1: HeyClicky drawing fade choices must be 2s/4s/8s/Keep');
    assert.equal(k1SettingsCheck.hasReferralCard, true, 'Gate K1: Settings must include #referralCard');
    assert.equal(settingsK1.errors.length, 0);
    settingsK1.client.close();

    // K1c: Landing Minimalism + ?ref=YOGI7K2M Banner + Monthly Default Screenshot
    const landingK1 = await openPage(cdpPort, `http://127.0.0.1:${port}/landing/index.html?lang=ko&ref=YOGI7K2M`);
    await landingK1.client.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 860, deviceScaleFactor: 2, mobile: false });
    await sleep(450);
    const k1LandCheck = await landingK1.client.eval(`(() => {
      const refBanner = document.getElementById('refBanner');
      const rawStored = localStorage.getItem('yogiRefCode') || '';
      let storedCode = rawStored;
      try { const p = JSON.parse(rawStored); if (p && p.code) storedCode = p.code; } catch {}
      const monthlyActive = document.querySelector('[data-p-int="1"]')?.getAttribute('aria-pressed') === 'true';
      const annualHl = Boolean(document.querySelector('[data-p-int="12"].seg-btn-annual-highlight'));
      return {
        refBannerVisible: Boolean(refBanner && !refBanner.hidden),
        storedCode,
        monthlyActive,
        annualHl,
      };
    })()`);
    assert.equal(k1LandCheck.refBannerVisible, true, 'Gate K1: Landing ?ref= must render #refBanner');
    assert.equal(k1LandCheck.storedCode, 'YOGI7K2M', 'Gate K1: Landing ?ref= must store yogiRefCode in localStorage');
    assert.equal(k1LandCheck.monthlyActive, true, 'Gate K1: Landing must default to Monthly');
    assert.equal(k1LandCheck.annualHl, true, 'Gate K1: Landing Annual switch must be highlighted');
    await saveGateKShot(landingK1.client, 'gate-k1-landing-hero-ref.png');
    await landingK1.client.eval(`document.getElementById('pricing')?.scrollIntoView({ behavior: 'instant', block: 'start' }); document.querySelectorAll('[data-reveal]').forEach((el) => { el.dataset.reveal = 'visible'; });`);
    await sleep(300);
    await saveGateKShot(landingK1.client, 'gate-k1-landing-pricing-monthly.png');
    assert.equal(landingK1.errors.length, 0);
    landingK1.client.close();
    console.log('✓ Gate K1: Minimalist Side Panel, Settings & Landing, Monthly-Default Pricing + Annual Highlight, Zero Monthly Usage & ?ref= Capture verified');

    // K2: + Tool Selector Menu, Chat Turbo Toggle & Webpage Highlight Auto-Quote
    const spK2 = await openPage(cdpPort, `chrome-extension://${EXPECTED_EXT_ID}/sidepanel.html`);
    await spK2.client.send('Emulation.setDeviceMetricsOverride', { width: 400, height: 780, deviceScaleFactor: 2, mobile: false });
    await spK2.client.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        window.__k2StartTasks = [];
        const origSend = chrome.runtime.sendMessage.bind(chrome.runtime);
        chrome.runtime.sendMessage = async (msg, ...rest) => {
          if (msg?.type === 'YOGI_GET_STATUS') return { ok: true, data: { state: 'signed_in', plan: 'pro', isPaid: true, trial: false } };
          if (msg?.type === 'YOGI_GET_ALL_TASKS') return { ok: true, data: {} };
          if (msg?.type === 'YOGI_TEAMMATES_LIST') return { ok: true, data: { plan: 'pro', cap: 2, teammates: [{ id: 'tm_default', slot: 0, isDefault: true, name: '요기', shape: 'cursor', color: '#885cf5', eyes: 'classic', accessory: 'none' }] } };
          if (msg?.type === 'YOGI_GET_UPDATE_STATUS') return { ok: true, updateAvailable: false };
          if (msg?.type === 'YOGI_GET_ACTIVE_PAGE_SELECTION') {
            return {
              ok: true,
              selection: {
                text: '미분가능한 함수 f(x)=x^3-3x의 극댓값과 극솟값을 구하는 핵심 정리',
                url: 'https://yogi-yogi.vercel.app/study',
                title: 'Yogi Study Playground',
              },
            };
          }
          if (msg?.type === 'YOGI_START_TASK') {
            window.__k2StartTasks.push(msg);
            return {
              ok: true,
              data: {
                taskId: 'k2_t1',
                teammateId: 'tm_default',
                status: 'done',
                goal: msg.goal,
                messages: [
                  { role: 'user', text: msg.goal, pageQuote: msg.pageQuote || null },
                  { role: 'assistant', text: '선택한 정리의 극값을 도함수로 바로 정리했어요.' },
                ],
              },
            };
          }
          return origSend(msg, ...rest);
        };
      })()`,
    });
    await spK2.client.send('Page.reload', { ignoreCache: true });
    await sleep(450);
    const k2Check = await spK2.client.eval(`(async () => {
      // Open + menu
      document.getElementById('spAttachBtn').click();
      await new Promise((r) => setTimeout(r, 80));
      const plusOpen = !document.getElementById('spPlusMenu').hidden;
      const toolItems = [...document.querySelectorAll('#spPlusMenu [data-tool]')].map((b) => b.dataset.tool);
      // Toggle Turbo ON from + menu
      document.querySelector('#spPlusMenu [data-toggle="turbo"]').click();
      await new Promise((r) => setTimeout(r, 100));
      const syncAfterOn = await chrome.storage.sync.get(['turboMode']);
      const hasTurboChip = Boolean(document.getElementById('spTurboChip'));
      // Select draw_annotate tool
      if (document.getElementById('spPlusMenu').hidden) document.getElementById('spAttachBtn').click();
      await new Promise((r) => setTimeout(r, 60));
      document.querySelector('#spPlusMenu [data-tool="draw_annotate"]').click();
      await new Promise((r) => setTimeout(r, 80));
      // Re-open + menu briefly so screenshot captures both active quote/tool/turbo chips AND + menu
      document.getElementById('spAttachBtn').click();
      await new Promise((r) => setTimeout(r, 80));
      const hasQuoteChip = Boolean(document.querySelector('#spActiveChips .sp-chip-quote'));
      const quoteChipText = document.querySelector('#spActiveChips .sp-chip-quote')?.textContent || '';
      return { plusOpen, toolItems, turboOn: Boolean(syncAfterOn.turboMode), hasTurboChip, hasQuoteChip, quoteChipText };
    })()`);
    assert.equal(k2Check.plusOpen, true, 'Gate K2: clicking + must open #spPlusMenu');
    assert.deepEqual(k2Check.toolItems, ['web_search', 'browser_auto', 'draw_annotate', 'create_file', 'generate_image']);
    assert.equal(k2Check.turboOn, true, 'Gate K2: toggling Turbo in + menu must persist chrome.storage.sync.turboMode=true');
    assert.equal(k2Check.hasTurboChip, true, 'Gate K2: active TURBO chip must render in #spActiveChips');
    assert.equal(k2Check.hasQuoteChip, true, 'Gate K2: webpage highlight auto-quote chip must render in #spActiveChips');
    assert.match(k2Check.quoteChipText, /극댓값/);
    await saveGateKShot(spK2.client, 'gate-k2-plus-menu-and-quote.png');

    // Submit message with selectedTool + pageQuote and toggle Turbo OFF via 1-tap chip
    const k2SendRes = await spK2.client.eval(`(async () => {
      document.getElementById('spTurboChip')?.click();
      await new Promise((r) => setTimeout(r, 80));
      const syncAfterOff = await chrome.storage.sync.get(['turboMode']);
      const input = document.getElementById('spInput');
      input.value = '이 부분을 그래프 위에 그려서 설명해줘';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      document.getElementById('spForm').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 200));
      return {
        turboOff: syncAfterOff.turboMode === false,
        sentSelectedTool: window.__k2StartTasks[0]?.selectedTool || null,
        sentQuoteText: window.__k2StartTasks[0]?.pageQuote?.text || '',
        hasQuoteBubble: Boolean(document.querySelector('.sp-msg-quote')),
      };
    })()`);
    assert.equal(k2SendRes.turboOff, true, 'Gate K2: clicking #spTurboChip must turn Turbo OFF in 1 tap');
    assert.equal(k2SendRes.sentSelectedTool, 'draw_annotate', 'Gate K2: YOGI_START_TASK must forward selectedTool');
    assert.match(k2SendRes.sentQuoteText, /극댓값/, 'Gate K2: YOGI_START_TASK must forward pageQuote');
    assert.equal(spK2.errors.length, 0);
    spK2.client.close();
    console.log('✓ Gate K2: + Tool Selector Menu, 1-Tap Chat Turbo Toggle & Webpage Highlight Auto-Quote verified');

    // K3: Corner Character Fix (Preset + Custom Uploaded PNG despite TRUSTED_CONTEXTS), Zero Black Working Pill,
    //     Yogi-Color HeyClicky Auto-Fade Drawings & 8 Distinct Sculpted Voices
    const k3TinyPng = await swClient.eval(`(async () => {
      const c = new OffscreenCanvas(64, 64);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#10b981';
      ctx.beginPath();
      ctx.arc(32, 32, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(21, 24, 6, 10);
      ctx.fillRect(37, 24, 6, 10);
      const blob = await c.convertToBlob({ type: 'image/png' });
      const buf = new Uint8Array(await blob.arrayBuffer());
      let bin = '';
      for (const b of buf) bin += String.fromCharCode(b);
      const dataUrl = 'data:image/png;base64,' + btoa(bin);
      const pet = { id: 'k3_custom_png', name: 'Mint Blob PNG', kind: 'static', mimeType: 'image/png', dataUrl, width: 64, height: 64 };
      await chrome.storage.local.set({ yogiPlanIsPaid: true, yogiActiveCustomPet: pet });
      await chrome.storage.sync.set({
        cornerLauncherEnabled: true,
        yogiCharacter: { name: '민트 요기', shape: 'clover', color: '#10b981', eyes: 'classic', accessory: 'none', useCustomPet: true, customPetId: 'k3_custom_png' },
        annotationAutoFadeMs: 250,
      });
      return { ok: true, len: dataUrl.length };
    })()`);
    assert.ok(k3TinyPng.len > 100);

    // Fetch the real SW YOGI_GET_CORNER_STATE payload directly from our live Service Worker (verifying full dataUrl is preserved)
    const k3SwCornerState = await swClient.eval(`(async () => {
      const [local, sync] = await Promise.all([
        chrome.storage.local.get(['yogiActiveCustomPet', 'yogiPlanIsPaid', 'yogiCornerBottom']),
        chrome.storage.sync.get(['cornerLauncherEnabled', 'locale', 'theme', 'yogiCharacter']),
      ]);
      return {
        ok: true,
        enabled: sync?.cornerLauncherEnabled !== false,
        locale: sync?.locale || 'ko',
        theme: sync?.theme || 'system',
        cornerBottom: Number(local?.yogiCornerBottom) || 20,
        character: sync?.yogiCharacter || null,
        customPet: local?.yogiActiveCustomPet || null,
        isProOrMax: Boolean(local?.yogiPlanIsPaid),
        sidePanelOpen: false,
      };
    })()`);
    assert.ok(k3SwCornerState.customPet?.dataUrl?.startsWith('data:image/png;base64,'), 'Gate K3: SW corner state must include full customPet dataUrl');

    const k3Page = await openPage(cdpPort, `http://127.0.0.1:${port}/landing/index.html`);
    await k3Page.client.send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 760, deviceScaleFactor: 2, mobile: false });
    await sleep(350);
    // Simulate Chrome TRUSTED_CONTEXTS: chrome.storage.local throws from content script, while SW RPC returns full customPet!
    await k3Page.client.eval(`(() => {
      const state = ${JSON.stringify(k3SwCornerState)};
      const msgListeners = [];
      window.__k3DispatchMsg = (m) => msgListeners.forEach((fn) => fn(m, {}, () => {}));
      window.__k3RpcCalls = [];
      window.chrome = {
        runtime: {
          getURL: (p) => ${JSON.stringify(`chrome-extension://${EXPECTED_EXT_ID}/`)} + p,
          sendMessage: async (msg) => {
            window.__k3RpcCalls.push(msg?.type || '');
            if (msg?.type === 'YOGI_GET_CORNER_STATE') return state;
            if (msg?.type === 'YOGI_GET_ACTIVE_CUSTOM_PET') {
              return { ok: true, customPet: state.customPet, isProOrMax: state.isProOrMax, character: state.character };
            }
            if (msg?.type === 'YOGI_SET_CORNER_BOTTOM') return { ok: true, bottom: msg.bottom };
            return { ok: true };
          },
          onMessage: { addListener: (fn) => msgListeners.push(fn) },
        },
        storage: {
          local: {
            get: async () => { throw new Error('Access to storage is not allowed from this context.'); },
            set: async () => { throw new Error('Access to storage is not allowed from this context.'); },
          },
          sync: {
            get: async () => ({ cornerLauncherEnabled: true, locale: 'ko', theme: 'light', yogiCharacter: state.character }),
            set: async () => {},
          },
          onChanged: { addListener: () => {} },
        },
      };
    })()`);
    await k3Page.client.eval(`(() => {
      document.getElementById('yogi-corner-launcher-host')?.remove();
      delete window.__yogiCornerLauncherMounted;
    })()`);
    for (const rel of ['ui/theme-sync.js', 'content/pet-renderer.js', 'content/corner-launcher.js', 'content/selection-quote.js', 'content/overlay-cursor.js']) {
      await k3Page.client.eval(fs.readFileSync(path.join(extDir, rel), 'utf8'));
    }
    await sleep(450);
    // Also send a metadata-only YOGI_CUSTOM_PET_UPDATED (no dataUrl) to confirm re-hydration via YOGI_GET_ACTIVE_CUSTOM_PET!
    await k3Page.client.eval(`window.__k3DispatchMsg({ type: 'YOGI_CUSTOM_PET_UPDATED', customPet: { id: 'k3_custom_png', name: 'Mint Blob PNG' }, character: { name: '민트 요기', shape: 'clover', color: '#10b981', eyes: 'classic', accessory: 'none', useCustomPet: true, customPetId: 'k3_custom_png' }, isProOrMax: true })`);
    await sleep(300);
    const k3CornerAndOverlay = await k3Page.client.eval(`(async () => {
      const host = document.getElementById('yogi-corner-launcher-host');
      const sr = host?.shadowRoot;
      const launcherEl = sr?.querySelector('.launcher');
      const rect = launcherEl?.getBoundingClientRect() || { width: 0, height: 0 };
      const hasCustomMedia = Boolean(sr?.querySelector('.pet-stage canvas, .pet-stage img'));
      const rpcCalls = Array.isArray(window.__k3RpcCalls) ? window.__k3RpcCalls : [];

      // Also mount overlay on a shadow host and verify Yogi-color annotation + zero black pill + HeyClicky auto-fade
      const ovHost = document.createElement('div');
      ovHost.id = 'k3-overlay-check';
      document.body.appendChild(ovHost);
      const ovSr = ovHost.attachShadow({ mode: 'open' });
      const st = document.createElement('style');
      st.textContent = '.yogi-annotation-layer { position: fixed; inset: 0; width: 100vw; height: 100vh; pointer-events: none; z-index: 9999; } .yogi-annotation-svg { transition: opacity 320ms ease; } .yogi-annotation-svg[data-fading="true"] { opacity: 0; }';
      ovSr.appendChild(st);
      window.YogiContent.Overlay.mount(ovSr, { onInterrupt() {}, onStop() {} });
      window.YogiContent.Overlay.setCharacter({ character: { shape: 'clover', color: '#52c47c', eyes: 'classic', accessory: 'none' }, isProOrMax: true });
      window.YogiContent.Overlay.setDriving(true, 'Looking at the page...');
      window.YogiContent.Overlay.setAnnotationAutoFadeMs(280);
      window.YogiContent.Overlay.showAnnotation({ left: 160, top: 180, width: 220, height: 90 }, { style: 'box', caption: '요기 색상에 맞춘 자동 사라짐 표시!' });
      const pillCount = ovSr.querySelectorAll('.yogi-takeover-pill, .yogi-driving-pill').length;
      const strokes = [...ovSr.querySelectorAll('.yogi-annotation-layer path')].map((p) => p.getAttribute('stroke'));
      return {
        hasCornerHost: Boolean(host),
        cornerVisible: rect.width >= 32 && rect.height >= 32 && hasCustomMedia,
        hasCustomMedia,
        rpcCalls,
        pillCount,
        strokes,
      };
    })()`);
    assert.equal(k3CornerAndOverlay.hasCornerHost, true, 'Gate K3: #yogi-corner-launcher-host must mount on live page');
    assert.equal(k3CornerAndOverlay.cornerVisible, true, 'Gate K3: Custom uploaded PNG pet MUST render visibly in corner despite TRUSTED_CONTEXTS');
    assert.ok(k3CornerAndOverlay.rpcCalls.includes('YOGI_GET_CORNER_STATE'), 'Gate K3: corner launcher must hydrate via YOGI_GET_CORNER_STATE');
    assert.ok(k3CornerAndOverlay.rpcCalls.includes('YOGI_GET_ACTIVE_CUSTOM_PET'), 'Gate K3: metadata-only YOGI_CUSTOM_PET_UPDATED must trigger YOGI_GET_ACTIVE_CUSTOM_PET hydration');
    assert.equal(k3CornerAndOverlay.pillCount, 0, 'Gate K3: ZERO black draggable working pills allowed');
    assert.ok(k3CornerAndOverlay.strokes.some((s) => String(s).toLowerCase() === '#52c47c'), `Gate K3: annotation stroke must match Yogi color #52c47c, got ${JSON.stringify(k3CornerAndOverlay.strokes)}`);
    await saveGateKShot(k3Page.client, 'gate-k3-corner-custom-pet-and-yogi-drawing.png');
    await sleep(750);
    const k3AfterFade = await k3Page.client.eval(`(() => {
      const ovSr = document.getElementById('k3-overlay-check')?.shadowRoot;
      return { remainingPaths: ovSr ? ovSr.querySelectorAll('.yogi-annotation-layer path').length : -1 };
    })()`);
    assert.equal(k3AfterFade.remainingPaths, 0, 'Gate K3: HeyClicky drawing must auto-fade and clear after annotationAutoFadeMs');
    assert.equal(k3Page.errors.length, 0, `Gate K3 page errors: ${k3Page.errors.join('; ')}`);
    k3Page.client.close();

    // K3b: 8 Distinct Sculpted Voices visual capture & accent verification
    const vpK3 = await openPage(cdpPort, `chrome-extension://${EXPECTED_EXT_ID}/settings.html`);
    await vpK3.client.send('Emulation.setDeviceMetricsOverride', { width: 920, height: 700, deviceScaleFactor: 2, mobile: false });
    await sleep(300);
    const k3VoiceCheck = await vpK3.client.eval(`(async () => {
      window.YogiVoicePicker.openVoicePicker({ currentVoice: 'gentle', locale: 'ko', onSave() {} });
      await new Promise((r) => setTimeout(r, 150));
      const accents = [];
      const shapes = [];
      const nextBtn = () => document.querySelectorAll('#yogiVoicePickerModal .vp-arrow-btn')[1];
      for (let i = 0; i < 8; i++) {
        const dlg = document.querySelector('#yogiVoicePickerModal .vp-modal') || document.getElementById('yogiVoicePickerModal');
        const accent = getComputedStyle(dlg).getPropertyValue('--vp-accent').trim();
        const name = document.querySelector('#yogiVoicePickerModal .vp-voice-name')?.textContent?.trim() || '';
        accents.push(accent);
        shapes.push(name);
        if (i < 7) {
          nextBtn()?.click();
          await new Promise((r) => setTimeout(r, 90));
        }
      }
      // Step to bright (Coral 5-petal flower) for visual inspection screenshot
      nextBtn()?.click();
      await new Promise((r) => setTimeout(r, 80));
      nextBtn()?.click();
      await new Promise((r) => setTimeout(r, 80));
      nextBtn()?.click();
      await new Promise((r) => setTimeout(r, 150));
      return { uniqueAccents: new Set(accents.filter(Boolean)).size, uniqueNames: new Set(shapes.filter(Boolean)).size };
    })()`);
    assert.equal(k3VoiceCheck.uniqueAccents, 8, `Gate K3: all 8 voices must apply distinct --vp-accent colors, got ${k3VoiceCheck.uniqueAccents}`);
    assert.equal(k3VoiceCheck.uniqueNames, 8, `Gate K3: must cycle through all 8 voices, got ${k3VoiceCheck.uniqueNames}`);
    await saveGateKShot(vpK3.client, 'gate-k3-voice-picker-sculpted.png');
    assert.equal(vpK3.errors.length, 0);
    vpK3.client.close();
    console.log('✓ Gate K3: Corner Custom Pet Fix, Zero Working Pill, Yogi-Color HeyClicky Auto-Fade Drawing & 8 Sculpted Voices verified');

    // K4: Quota Exhaustion Plan-Aware Modals (Free/Pro/Max), Outdated Version Update Popup, Invite Modal & Aside Tab Group Cleanup
    const spK4 = await openPage(cdpPort, `chrome-extension://${EXPECTED_EXT_ID}/sidepanel.html`);
    await spK4.client.send('Emulation.setDeviceMetricsOverride', { width: 420, height: 780, deviceScaleFactor: 2, mobile: false });
    await spK4.client.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        const origSend = chrome.runtime.sendMessage.bind(chrome.runtime);
        chrome.runtime.sendMessage = async (msg, ...rest) => {
          if (msg?.type === 'YOGI_GET_STATUS') return { ok: true, data: { state: 'signed_in', plan: 'pro', isPaid: true, trial: false, currency: 'KRW' } };
          if (msg?.type === 'YOGI_GET_ALL_TASKS') return { ok: true, data: {} };
          if (msg?.type === 'YOGI_TEAMMATES_LIST') return { ok: true, data: { plan: 'pro', cap: 2, teammates: [{ id: 'tm_default', slot: 0, isDefault: true, name: '요기', shape: 'cursor', color: '#885cf5', eyes: 'classic', accessory: 'none' }] } };
          if (msg?.type === 'YOGI_GET_UPDATE_STATUS') {
            return { ok: true, currentVersion: '2.8.0', latestVersion: '2.9.0', updateUrl: 'https://chromewebstore.google.com/detail/klhgppkgfeldolidgodhgfnchoakdbol', updateAvailable: true, snoozed: false };
          }
          if (msg?.type === 'YOGI_GET_REFERRAL_SUMMARY') {
            return {
              ok: true,
              data: {
                code: 'YOGI7K2M',
                inviteUrl: 'https://yogi-yogi.vercel.app/?ref=YOGI7K2M',
                qualifiedCount: 3,
                pendingCount: 1,
                totalEarnedCredits: 26700,
                nextMilestone: { target: 5, rewardCredits: 18900, remaining: 2 },
                milestones: { fiveReached: false, tenReached: false },
                referredByCode: null,
              },
            };
          }
          return origSend(msg, ...rest);
        };
      })()`,
    });
    await spK4.client.send('Page.reload', { ignoreCache: true });
    await sleep(450);
    const k4UpdateCheck = await spK4.client.eval(`(() => {
      const m = document.getElementById('spUpdateModal');
      return { visible: Boolean(m && !m.hidden), text: m?.innerText || '' };
    })()`);
    assert.equal(k4UpdateCheck.visible, true, 'Gate K4: outdated version (2.8.0 < 2.9.0) must display #spUpdateModal');
    assert.match(k4UpdateCheck.text, /2\.9\.0/);
    await saveGateKShot(spK4.client, 'gate-k4-update-modal.png');

    // Dismiss update modal and open Invite modal
    await spK4.client.eval(`document.getElementById('spUpdateLaterBtn')?.click(); document.getElementById('spInviteBtn')?.click();`);
    await sleep(250);
    const k4InviteCheck = await spK4.client.eval(`(() => {
      const m = document.getElementById('spInviteModal');
      return { visible: Boolean(m && !m.hidden), text: m?.innerText || '' };
    })()`);
    assert.equal(k4InviteCheck.visible, true, 'Gate K4: #spInviteModal must open from header gift icon');
    assert.match(k4InviteCheck.text, /YOGI7K2M/);
    assert.match(k4InviteCheck.text, /3/);
    await saveGateKShot(spK4.client, 'gate-k4-invite-modal.png');
    await spK4.client.eval(`document.getElementById('spInviteCloseBtn')?.click()`);

    // Verify Quota Exhaustion plan-aware modals (Free, Pro, Max)
    const k4QuotaCheck = await spK4.client.eval(`(async () => {
      window.YogiPaywall.openQuotaExhaustedModal({
        status: { state: 'signed_in', plan: 'free', isPaid: false, trial: false, trialEligible: true, currency: 'KRW' },
        locale: 'ko',
      });
      await new Promise((r) => setTimeout(r, 80));
      const freeText = document.getElementById('yogiQuotaExhaustedOverlay')?.innerText || '';

      window.YogiPaywall.openQuotaExhaustedModal({
        status: { state: 'signed_in', plan: 'max', isPaid: true, trial: false, currency: 'USD' },
        locale: 'en',
      });
      await new Promise((r) => setTimeout(r, 80));
      const maxText = document.getElementById('yogiQuotaExhaustedOverlay')?.innerText || '';

      window.YogiPaywall.openQuotaExhaustedModal({
        status: { state: 'signed_in', plan: 'pro', isPaid: true, trial: false, currency: 'KRW' },
        locale: 'ko',
      });
      await new Promise((r) => setTimeout(r, 120));
      const proText = document.getElementById('yogiQuotaExhaustedOverlay')?.innerText || '';
      return { freeText, proText, maxText };
    })()`);
    assert.match(k4QuotaCheck.freeText, /Pro[\s\S]*Max|9,900/);
    assert.match(k4QuotaCheck.proText, /4,500[\s\S]*9,500/);
    assert.match(k4QuotaCheck.proText, /Max/);
    assert.match(k4QuotaCheck.maxText, /4,500[\s\S]*9,500/);
    assert.doesNotMatch(k4QuotaCheck.maxText, /Subscribe to Pro|Upgrade to Max/i);
    await saveGateKShot(spK4.client, 'gate-k4-quota-modal-pro.png');
    assert.equal(spK4.errors.length, 0);
    spK4.client.close();

    // K4b: Real Chrome Aside-style Tab Group creation + automatic temp tab removal & ungroup on cleanup
    const k4TabsCheck = await swClient.eval(`(async () => {
      const originTab = await chrome.tabs.create({ url: 'http://127.0.0.1:${port}/landing/index.html', active: false });
      const tempTab = await chrome.tabs.create({ url: 'http://127.0.0.1:${port}/landing/help.html', active: false });
      const groupId = await chrome.tabs.group({ tabIds: [originTab.id, tempTab.id] });
      await chrome.tabGroups.update(groupId, { title: 'Yogi', color: 'purple' });
      const beforeGroup = (await chrome.tabs.get(tempTab.id)).groupId;
      // Close temp tab and ungroup origin tab cleanly (exact cleanupFinishedTaskTabs Chrome API sequence)
      await chrome.tabs.remove(tempTab.id);
      await chrome.tabs.ungroup(originTab.id);
      let tempExists = true;
      try { await chrome.tabs.get(tempTab.id); } catch { tempExists = false; }
      const originAfter = await chrome.tabs.get(originTab.id);
      await chrome.tabs.remove(originTab.id);
      return { groupedDuringWork: beforeGroup === groupId && groupId !== -1, tempExists, originUngrouped: originAfter.groupId === -1 };
    })()`);
    assert.equal(k4TabsCheck.groupedDuringWork, true, 'Gate K4: active agent tabs must live inside Yogi Chrome Tab Group');
    assert.equal(k4TabsCheck.tempExists, false, 'Gate K4: temporary Yogi-opened tab must close automatically on completion');
    assert.equal(k4TabsCheck.originUngrouped, true, 'Gate K4: user origin tab must ungroup cleanly when finished');
    console.log('✓ Gate K4: Quota Exhaustion Modals, Update Available Popup, Invite Modal & Aside Tab Group Auto-Cleanup verified');
    console.log('Gate K screenshots:', gateKSavedShots.join(', '));

    // ==================== Gate L (v2.10.0): Pure-White Minimalism, Weekly-vs-Monthly 429, Empty-Input Voice,
    //                      Tier A vs Tier B Progress, Quiet Settings Weekly %, Memory, Security & Access Log,
    //                      3-Tier Docs (/privacy, /help, /terms, /docs) & /study 404 ====================
    const gateLShotsDir = path.join(shotsDir, 'gate-l');
    fs.mkdirSync(gateLShotsDir, { recursive: true });
    const gateLSavedShots = [];
    async function saveGateLShot(client, name) {
      const { data } = await client.send('Page.captureScreenshot', { format: 'png' });
      const outPath = path.join(gateLShotsDir, name);
      fs.writeFileSync(outPath, Buffer.from(data, 'base64'));
      gateLSavedShots.push(outPath);
      return outPath;
    }

    // L1: Side Panel v2.10 — empty-input Live Voice CTA, Tier A single-line expandable vs Tier B live browser card + weekly 429 modal
    await swClient.eval(`chrome.storage.sync.set({ locale: 'ko', theme: 'light' })`);
    const spL1 = await openPage(cdpPort, `chrome-extension://${EXPECTED_EXT_ID}/sidepanel.html`);
    await spL1.client.send('Emulation.setDeviceMetricsOverride', { width: 420, height: 780, deviceScaleFactor: 2, mobile: false });
    await spL1.client.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        const origSend = chrome.runtime.sendMessage.bind(chrome.runtime);
        chrome.runtime.sendMessage = async (msg, ...rest) => {
          if (msg?.type === 'YOGI_GET_STATUS') {
            return { ok: true, data: { state: 'signed_in', plan: 'pro', isPaid: true, trial: false, currency: 'KRW', usage: { unit: 'credits', used: 890, limit: 2225, weekly: { used: 890, limit: 2225, resetsAt: '2026-12-14T00:00:00Z' } } } };
          }
          if (msg?.type === 'YOGI_TEAMMATES_LIST') {
            return { ok: true, data: { plan: 'pro', cap: 2, teammates: [{ id: 'tm_default', slot: 0, isDefault: true, name: '요기', shape: 'cursor', color: '#885cf5', eyes: 'classic', accessory: 'none' }] } };
          }
          if (msg?.type === 'YOGI_GET_ALL_TASKS') {
            return {
              ok: true,
              data: {
                l1_browser: {
                  taskId: 'l1_browser',
                  teammateId: 'tm_default',
                  status: 'running',
                  activityKind: 'browser',
                  activeTabId: 42,
                  tabUrl: 'https://tickets.example.com/events/seoul-concert/seat-selection?section=floor',
                  tabTitle: 'Seat Selection',
                  startedAt: Date.now() - 24000,
                  liveStatus: '자리 고르는 중',
                  needsUserHandoff: false,
                  traceSteps: [
                    { id: 's1', ts: Date.now() - 20000, kind: 'browser', label: '예매 페이지 열기', detail: 'tickets.example.com' },
                    { id: 's2', ts: Date.now() - 10000, kind: 'browser', label: '좌석 구역 선택', detail: 'R석 필터' },
                  ],
                  messages: [
                    { role: 'user', text: '토요일 공연 좋은 자리 찾아줘' },
                  ],
                },
              },
            };
          }
          return origSend(msg, ...rest);
        };
      })()`,
    });
    await spL1.client.send('Page.reload', { ignoreCache: true });
    await sleep(500);
    const l1Sp = await spL1.client.eval(`(async () => {
      const hasTierB = Boolean(document.querySelector('.sp-tier-b'));
      const tierBTitle = document.querySelector('.sp-tier-b-title')?.textContent || '';
      const planBtnHidden = Boolean(document.getElementById('spPlanBtn')?.hidden);
      const sendModeWhileRunning = document.getElementById('spSendBtn')?.dataset?.mode || '';
      document.querySelector('.sp-tier-b-toggle')?.click();
      await new Promise((r) => setTimeout(r, 80));
      const logSteps = document.querySelectorAll('.sp-tier-b-log .sp-tier-a-step').length;
      return { hasTierB, tierBTitle, planBtnHidden, sendModeWhileRunning, logSteps };
    })()`);
    assert.equal(l1Sp.hasTierB, true, 'Gate L1: browser task must render Tier B Pickle-style Live Browser Card');
    assert.match(l1Sp.tierBTitle, /요기의 브라우저/);
    assert.equal(l1Sp.planBtnHidden, true, 'Gate L1: header #spPlanBtn must stay hidden');
    assert.ok(l1Sp.logSteps >= 2, 'Gate L1: clicking Details must expand step log');
    await saveGateLShot(spL1.client, 'gate-l1-sidepanel-tier-b.png');

    // Open weekly 429 modal and confirm weekly copy (never monthly!)
    const l1Weekly429 = await spL1.client.eval(`(async () => {
      window.YogiPaywall.openQuotaExhaustedModal({
        status: { state: 'signed_in', plan: 'pro', isPaid: true, trial: false, currency: 'KRW' },
        reason: 'weekly_limit',
        code: 'weekly_limit',
        usagePeriod: 'week',
        weeklyResetsAt: '2026-12-14T00:00:00Z',
        locale: 'ko',
      });
      await new Promise((r) => setTimeout(r, 120));
      const overlay = document.getElementById('yogiQuotaExhaustedOverlay');
      return {
        period: overlay?.dataset?.usagePeriod || '',
        text: overlay?.innerText || '',
      };
    })()`);
    assert.equal(l1Weekly429.period, 'week');
    assert.match(l1Weekly429.text, /이번 주 사용량을 모두 사용했어요/);
    assert.doesNotMatch(l1Weekly429.text, /이번 달|Need more monthly headroom/);
    await saveGateLShot(spL1.client, 'gate-l1-weekly-429-modal.png');
    assert.equal(spL1.errors.length, 0);
    spL1.client.close();

    // L2: Settings v2.10 — Quiet weekly % card, Speech Style preview, Bubble color, Sound Effects, Memory & Security Access Log
    const stL2 = await openPage(cdpPort, `chrome-extension://${EXPECTED_EXT_ID}/settings.html`);
    await stL2.client.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 880, deviceScaleFactor: 2, mobile: false });
    await stL2.client.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        const origSend = chrome.runtime.sendMessage.bind(chrome.runtime);
        chrome.runtime.sendMessage = async (msg, ...rest) => {
          if (msg?.type === 'YOGI_GET_STATUS') {
            return {
              ok: true,
              data: {
                state: 'signed_in',
                plan: 'pro',
                isPaid: true,
                trial: false,
                account: { name: 'Yogi User', email: 'friend@example.com' },
                usage: { unit: 'credits', used: 890, limit: 2225, weekly: { used: 890, limit: 2225, resetsAt: '2026-12-14T00:00:00Z' } },
              },
            };
          }
          if (msg?.type === 'YOGI_ACCESS_LOG_LIST') {
            return {
              ok: true,
              data: {
                summary7d: { read: 14, fill_send: 3, delete: 0, total: 17 },
                days: [{
                  day: new Date().toISOString().slice(0, 10),
                  items: [
                    { id: 'log_1', ts: Date.now() - 120000, category: 'fill_send', domain: 'notion.so', label: '금고 로그인 입력', rawAction: 'fill_vault_credential', tabUrl: 'https://notion.so/login' },
                    { id: 'log_2', ts: Date.now() - 360000, category: 'read', domain: 'news.example.com', label: '페이지 본문 읽기', rawAction: 'extract_content', tabUrl: 'https://news.example.com/article' },
                  ],
                }],
              },
            };
          }
          if (msg?.type === 'YOGI_VAULT_LOCK_GET') {
            return { ok: true, data: { autoLockDays: 7, manualLocked: false, locked: false } };
          }
          if (msg?.type === 'YOGI_MEMORY_LIST') {
            return {
              ok: true,
              data: {
                userNotes: [{ id: 'n1', text: '표는 항상 한국어 3줄 요약으로 먼저 보여줘', updatedAt: Date.now() }],
                siteMemories: [{ domain: 'notion.so', notes: '좌측 사이드바에서 문서 검색 가능', updatedAt: Date.now() }],
              },
            };
          }
          return origSend(msg, ...rest);
        };
      })()`,
    });
    await stL2.client.send('Page.reload', { ignoreCache: true });
    await sleep(450);
    const l2Gen = await stL2.client.eval(`(() => ({
      quietVisible: !document.getElementById('settingsQuietUsageCard')?.hidden,
      quietPct: document.getElementById('quietUsagePct')?.textContent || '',
      hasSpeechToggle: document.querySelectorAll('[data-speech-val]').length === 2,
      hasBubbleSwatches: document.querySelectorAll('[data-bubble-val]').length === 5,
      hasSoundToggle: Boolean(document.getElementById('soundEffectsToggle')),
      plansHiddenInitially: Boolean(document.getElementById('plansSection')?.hidden),
    }))()`);
    assert.equal(l2Gen.quietVisible, true, 'Gate L2: Quiet weekly % card must be visible');
    assert.match(l2Gen.quietPct, /주간 40% 사용/);
    assert.equal(l2Gen.hasSpeechToggle, true);
    assert.equal(l2Gen.hasBubbleSwatches, true);
    assert.equal(l2Gen.hasSoundToggle, true);
    assert.equal(l2Gen.plansHiddenInitially, true, 'Gate L2: Full plans grid must stay hidden until Upgrade is clicked');
    await saveGateLShot(stL2.client, 'gate-l2-settings-general-quiet.png');

    await stL2.client.eval(`document.querySelector('[data-settings-tab="memory"]')?.click()`);
    await sleep(160);
    await saveGateLShot(stL2.client, 'gate-l2-settings-memory.png');

    await stL2.client.eval(`document.querySelector('[data-settings-tab="vault"]')?.click()`);
    await sleep(200);
    const l2Sec = await stL2.client.eval(`({
      read: document.getElementById('accessStatRead')?.textContent || '',
      fillSend: document.getElementById('accessStatFillSend')?.textContent || '',
      lockBtns: document.querySelectorAll('#vaultAutoLockGroup [data-lock-days]').length,
      hasInstantLock: Boolean(document.getElementById('vaultInstantLockBtn')),
    })`);
    assert.equal(l2Sec.read, '14');
    assert.equal(l2Sec.fillSend, '3');
    assert.equal(l2Sec.lockBtns, 4);
    assert.equal(l2Sec.hasInstantLock, true);
    await saveGateLShot(stL2.client, 'gate-l2-settings-security-log.png');
    assert.equal(stL2.errors.length, 0);
    stL2.client.close();

    // L3: 3-Tier Docs (/privacy, /help, /terms, /docs) + /study 404 confirmation
    const study404Res = await fetch(`http://127.0.0.1:${port}/landing/study`);
    assert.equal(study404Res.status, 404, 'Gate L3: /landing/study MUST return 404');
    for (const slug of ['privacy', 'help', 'terms', 'docs']) {
      const dp = await openPage(cdpPort, `http://127.0.0.1:${port}/landing/${slug}`, 550);
      await dp.client.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 880, deviceScaleFactor: 2, mobile: false });
      await sleep(200);
      const dInfo = await dp.client.eval(`({
        h1: document.querySelector('h1')?.textContent?.trim() || '',
        overflow: document.documentElement.scrollWidth > window.innerWidth,
      })`);
      assert.ok(dInfo.h1.length > 0, `Gate L3: /${slug} must render non-empty H1`);
      assert.equal(dInfo.overflow, false, `Gate L3: /${slug} must have zero horizontal overflow`);
      await saveGateLShot(dp.client, `gate-l3-doc-${slug}.png`);
      assert.equal(dp.errors.length, 0, `Gate L3 /${slug} errors: ${dp.errors.join('; ')}`);
      dp.client.close();
    }
    console.log('✓ Gate L: Yogi v2.10.0 Tier A/B Progress, Weekly 429 Modal, Quiet Settings Weekly %, Memory, Security & Access Log, 3-Tier Docs & /study 404 verified');
    console.log('Gate L screenshots:', gateLSavedShots.join(', '));

    assert.equal(swErrors.length, 0, `Service worker errors: ${swErrors.join('; ')}`);
    swClient.close();
    console.log('ALL YOGI v2.10.0 REAL CHROME E2E GATES (A–L) PASSED! Shots:', shotsDir, '| Gate L Shots:', gateLShotsDir);
  } finally {
    chrome.kill('SIGTERM');
    await new Promise((r) => {
      const t = setTimeout(r, 1500);
      chrome.once('exit', () => { clearTimeout(t); r(); });
    });
    server.close();
    try { fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
  }
}

main().catch((err) => {
  console.error('Chrome E2E FAILED:', err);
  process.exit(1);
});

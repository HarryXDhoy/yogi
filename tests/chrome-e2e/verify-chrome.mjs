#!/usr/bin/env node
// Real Google Chrome E2E verification suite for Yogi v2.
// Launches real Chrome with the unpacked v2 extension, drives it over CDP,
// verifies every spec gate, asserts zero uncaught console/extension errors,
// and saves verification screenshots to scratch/e2e-shots/.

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
const shotsDir = process.env.YOGI_SHOTS_DIR || path.join(os.tmpdir(), 'yogi-v2-e2e-shots');
fs.mkdirSync(shotsDir, { recursive: true });

const EXPECTED_EXT_ID = 'pkdhonmhnimkehmfdklgkgjieaeiiolc';
const CHROME_BIN = process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
};

const TEST_APP_INDEX = `<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8">
  <title>Yogi E2E Test Store</title>
  <style>
    /* Intentionally hostile host CSS to prove Yogi Shadow DOM isolation */
    * { color: rgb(255, 0, 0) !important; font-family: "Comic Sans MS", cursive !important; }
    body { padding: 32px; background: #fff8f8; }
    .row { margin: 14px 0; }
    input, button { padding: 10px 14px; font-size: 16px; }
  </style>
</head>
<body>
  <h1>테스트 쇼핑몰</h1>
  <form id="searchForm" action="/app/result.html" method="GET">
    <div class="row">
      <label for="searchBox">상품 검색</label>
      <input id="searchBox" name="q" type="search" placeholder="검색어 입력">
      <button id="searchBtn" type="submit">검색 실행</button>
    </div>
  </form>
  <div class="row">
    <label for="pwInput">비밀번호</label>
    <input id="pwInput" name="password" type="password" value="TOP_SECRET_PASS_999">
  </div>
  <div class="row">
    <button id="payBtn" type="button">결제하기</button>
  </div>
</body>
</html>`;

const TEST_APP_RESULT = `<!doctype html>
<html lang="ko">
<head><meta charset="utf-8"><title>검색 결과 · 고래</title></head>
<body>
  <h1>고래 검색 결과</h1>
  <p id="resultText">고래 관련 상품 3건을 찾았어요.</p>
</body>
</html>`;

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://127.0.0.1');
      if (u.pathname === '/app' || u.pathname === '/app/' || u.pathname === '/app/index.html') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        return res.end(TEST_APP_INDEX);
      }
      if (u.pathname === '/app/result.html') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        return res.end(TEST_APP_RESULT);
      }
      if (u.pathname.startsWith('/landing')) {
        const rel = u.pathname.replace(/^\/landing\/?/, '') || 'index.html';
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
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, port: server.address().port });
    });
  });
}

class CDPClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.id = 1;
    this.pending = new Map();
    this.events = [];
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
        this.events.push(msg);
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
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error('JS Exception: ' + JSON.stringify(res.exceptionDetails));
    }
    return res.result?.value;
  }
  async screenshot(filename) {
    const { data } = await this.send('Page.captureScreenshot', { format: 'png' });
    const out = path.join(shotsDir, filename);
    fs.writeFileSync(out, Buffer.from(data, 'base64'));
    return out;
  }
  close() {
    try { this.ws?.close(); } catch {}
  }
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
  const res = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
  return res.json();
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
  client.on('Console.messageAdded', (p) => {
    if (p.message?.level === 'error') errors.push(p.message.text);
  });
  await sleep(700);
  return { client, target, errors };
}

async function main() {
  assert.ok(fs.existsSync(CHROME_BIN), `Chrome binary not found at ${CHROME_BIN}`);
  const { server, port } = await startServer();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yogi-v2-chrome-'));

  const chrome = spawn(CHROME_BIN, [
    '--headless=new',
    `--user-data-dir=${userDataDir}`,
    '--enable-unsafe-extension-debugging',
    '--remote-debugging-port=0',
    '--no-first-run',
    '--no-default-browser-check',
    '--window-size=1360,880',
    'about:blank',
  ], { stdio: 'ignore' });

  try {
    const cdpPort = await waitForDevToolsPort(userDataDir);
    const verInfo = await (await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).json();
    const browserClient = new CDPClient(verInfo.webSocketDebuggerUrl);
    await browserClient.connect();
    const loadedExt = await browserClient.send('Extensions.loadUnpacked', { path: extDir });
    assert.equal(loadedExt.id, EXPECTED_EXT_ID, `Expected extension ID ${EXPECTED_EXT_ID}, got ${loadedExt.id}`);
    browserClient.close();
    await sleep(1800);

    const targets = await listTargets(cdpPort);

    // Gate A: Service worker loaded with exact stable extension ID + fresh install opened welcome.html!
    const swTarget = targets.find((t) => t.type === 'service_worker' && t.url.includes(EXPECTED_EXT_ID));
    assert.ok(swTarget, `Expected MV3 service worker for ${EXPECTED_EXT_ID}. Found: ${targets.map((t) => t.url).join(', ')}`);
    const welcomeAutoOpened = targets.find((t) => t.url === `chrome-extension://${EXPECTED_EXT_ID}/welcome.html`);
    assert.ok(welcomeAutoOpened, 'Fresh install MUST auto-open welcome.html (never Settings)');
    console.log('✓ Gate A: MV3 service worker active & fresh install opened welcome.html');

    // Gate B: Welcome Tour (Grok Bot Light + Dark, KO/EN switch, interactive sandbox demo)
    const welcomeClient = new CDPClient(welcomeAutoOpened.webSocketDebuggerUrl);
    await welcomeClient.connect();
    await welcomeClient.send('Page.enable');
    await welcomeClient.send('Runtime.enable');
    const welcomeErrors = [];
    welcomeClient.on('Runtime.exceptionThrown', (p) => welcomeErrors.push(p.exceptionDetails?.text || 'exception'));
    await sleep(500);

    const initialH1 = await welcomeClient.eval('document.querySelector(".welcome-h1").textContent');
    const startedEn = /Yogi handles the clicks/.test(initialH1);
    assert.ok(startedEn || /말로 부탁하면/.test(initialH1), `Unexpected welcome H1: ${initialH1}`);
    // Ensure we screenshot Korean + verify toggling both languages works cleanly
    if (startedEn) {
      await welcomeClient.eval('document.getElementById("langToggle").click()');
      await sleep(200);
    }
    const welcomeTitleKo = await welcomeClient.eval('document.querySelector(".welcome-h1").textContent');
    assert.match(welcomeTitleKo, /말로 부탁하면/);
    await welcomeClient.screenshot('welcome-step1-light.png');

    // Switch theme to Dark & verify dark canvas token
    await welcomeClient.eval('document.getElementById("themeToggle").click()');
    await sleep(250);
    const darkBg = await welcomeClient.eval('getComputedStyle(document.body).backgroundColor');
    assert.equal(darkBg, 'rgb(10, 10, 10)', `Expected dark canvas rgb(10, 10, 10), got ${darkBg}`);
    await welcomeClient.screenshot('welcome-step1-dark.png');

    // Switch back to Light & toggle language to English and back to Korean
    await welcomeClient.eval('document.getElementById("themeToggle").click(); document.getElementById("langToggle").click()');
    await sleep(250);
    const welcomeTitleEn = await welcomeClient.eval('document.querySelector(".welcome-h1").textContent');
    assert.match(welcomeTitleEn, /Yogi handles the clicks/);
    await welcomeClient.eval('document.getElementById("langToggle").click()');
    await sleep(200);

    // Go to Step 2 and run interactive sandbox demo
    await welcomeClient.eval('document.getElementById("skipAuthBtn").click()');
    await sleep(250);
    await welcomeClient.eval('document.getElementById("runDemoSearch").click()');
    await sleep(2100);
    const demoState = await welcomeClient.eval(`({
      url: document.getElementById("sandboxUrl").textContent,
      articleVisible: !document.getElementById("sandboxArticle").hidden,
      feedback: document.getElementById("demoFeedback").textContent
    })`);
    assert.equal(demoState.url, 'encyclopedia.example/whale');
    assert.equal(demoState.articleVisible, true);
    assert.match(demoState.feedback, /완료/);
    await welcomeClient.screenshot('welcome-step2-demo.png');
    assert.equal(welcomeErrors.length, 0, `Welcome page errors: ${welcomeErrors.join('; ')}`);
    welcomeClient.close();
    console.log('✓ Gate B: Welcome tour (Light/Dark, KO/EN, live sandbox demo) verified with 0 errors');

    // Gate C: Settings page (4 minimal Grok Bot cards, preserved KRW pricing, 3-way mode selector) & Popup
    const settingsPage = await openPage(cdpPort, `chrome-extension://${EXPECTED_EXT_ID}/settings.html`);
    const settingsCheck = await settingsPage.client.eval(`({
      cardCount: document.querySelectorAll('.settings-card').length,
      modes: [...document.querySelectorAll('input[name="actionMode"]')].map(i => i.value),
      text: document.body.innerText
    })`);
    assert.equal(settingsCheck.cardCount, 4);
    assert.deepEqual(settingsCheck.modes, ['auto', 'ask', 'guide']);
    assert.doesNotMatch(settingsCheck.text, /gpt-|openai|예약 루틴/i);
    await settingsPage.client.screenshot('settings.png');
    assert.equal(settingsPage.errors.length, 0, `Settings errors: ${settingsPage.errors.join('; ')}`);
    settingsPage.client.close();

    const popupPage = await openPage(cdpPort, `chrome-extension://${EXPECTED_EXT_ID}/popup.html`);
    const popupCheck = await popupPage.client.eval('document.querySelector(".popup-shell") !== null');
    assert.equal(popupCheck, true);
    assert.equal(popupPage.errors.length, 0, `Popup errors: ${popupPage.errors.join('; ')}`);
    popupPage.client.close();
    console.log('✓ Gate C: Minimal 4-card Grok Bot Settings & Popup verified with 0 errors');

    // Gate D: Landing page (?lang=ko & ?lang=en, Scene 1 mock encyclopedia, zero broken images)
    const landingKo = await openPage(cdpPort, `http://127.0.0.1:${port}/landing/index.html?lang=ko`);
    await landingKo.client.eval('document.querySelector("#s-task").scrollIntoView({ behavior: "instant" })');
    await sleep(500);
    const landingKoCheck = await landingKo.client.eval(`({
      brokenImages: [...document.images].filter(i => !i.complete || i.naturalWidth === 0).map(i => i.src),
      hasMock: Boolean(document.querySelector('#s-task .screen .mock')),
      caption: document.querySelector('#s-task .caption')?.textContent?.trim(),
      hasWiki: document.body.innerText.includes('위키백과'),
      hasRoutine: document.body.innerText.includes('예약 루틴'),
    })`);
    assert.deepEqual(landingKoCheck.brokenImages, []);
    assert.equal(landingKoCheck.hasMock, true);
    assert.equal(landingKoCheck.caption, '이해를 돕기 위한 예시 화면입니다.');
    assert.equal(landingKoCheck.hasWiki, false);
    assert.equal(landingKoCheck.hasRoutine, false);
    await landingKo.client.eval('document.querySelectorAll("#s-task .chips button")[1].click()');
    await sleep(600);
    await landingKo.client.screenshot('landing-scene1-ko.png');
    assert.equal(landingKo.errors.length, 0, `Landing KO errors: ${landingKo.errors.join('; ')}`);
    landingKo.client.close();

    const landingEn = await openPage(cdpPort, `http://127.0.0.1:${port}/landing/index.html?lang=en`);
    const landingEnText = await landingEn.client.eval('document.body.innerText');
    assert.match(landingEnText, /Open Encyclopedia/);
    assert.match(landingEnText, /Illustrative demo/);
    assert.doesNotMatch(landingEnText, /Wikipedia|schedule routines/i);
    assert.equal(landingEn.errors.length, 0);
    landingEn.client.close();
    console.log('✓ Gate D: Landing page (KO & EN mock encyclopedia, 0 broken images, 0 errors) verified');

    // Gate E: Hostile-CSS Web App -> Shadow DOM isolation, Observer sensitive filtering,
    // Executor cursor+type+click navigation, Esc interruption, and Needs your OK approval card!
    const appPage = await openPage(cdpPort, `http://127.0.0.1:${port}/app/`);
    await appPage.client.send('Page.bringToFront');
    await sleep(300);

    const swClient = new CDPClient(swTarget.webSocketDebuggerUrl);
    await swClient.connect();
    await swClient.send('Runtime.enable');
    const swErrors = [];
    swClient.on('Runtime.exceptionThrown', (p) => swErrors.push(p.exceptionDetails?.text || 'sw_exception'));

    // Try triggering official CDP Extensions.triggerAction to grant activeTab on the active test tab
    let mountedViaSw = false;
    let mountedTabId = null;
    try {
      const browserClient2 = new CDPClient(verInfo.webSocketDebuggerUrl);
      await browserClient2.connect();
      await browserClient2.send('Extensions.triggerAction', { id: EXPECTED_EXT_ID, targetId: appPage.target.id });
      browserClient2.close();
      await sleep(400);
      mountedTabId = await swClient.eval(`(async () => {
        const [active] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        if (!active?.id) return null;
        await chrome.scripting.executeScript({
          target: { tabId: active.id },
          files: [
            'i18n/ko.js', 'i18n/en.js', 'i18n/index.js',
            'content/observer.js', 'content/overlay-cursor.js', 'content/executor.js',
            'content/voice-client.js', 'content/companion-panel.js', 'content/index.js'
          ]
        });
        await chrome.tabs.sendMessage(active.id, {
          type: 'YOGI_SYNC_UI',
          expand: true,
          prefs: { locale: 'ko', theme: 'light', mode: 'auto' },
          taskState: {
            status: 'awaiting_approval',
            liveStatus: '확인이 필요해요',
            messages: [{ role: 'user', text: '이 상품 결제까지 진행해줘' }],
            pendingApproval: {
              kind: 'approval',
              question: '‘결제하기’을(를) 진행할까요? 결제·전송·삭제처럼 결과가 남는 작업은 확인 후 진행해요.',
              options: null
            }
          }
        });
        return active.id;
      })()`);
      mountedViaSw = Boolean(mountedTabId);
    } catch {
      mountedViaSw = false;
    }

    if (!mountedViaSw) {
      // Load the exact unmodified content bundle + Grok Bot stylesheets into the page with a minimal chrome shim
      const files = [
        'i18n/ko.js', 'i18n/en.js', 'i18n/index.js',
        'content/observer.js', 'content/overlay-cursor.js', 'content/executor.js',
        'content/voice-client.js', 'content/companion-panel.js', 'content/index.js',
      ];
      const extOrigin = `chrome-extension://${EXPECTED_EXT_ID}/`;
      await appPage.client.eval(`(() => {
        const listeners = [];
        window.__yogiTestDispatch = (msg) => new Promise((resolve) => {
          for (const fn of listeners) {
            const keep = fn(msg, {}, resolve);
            if (!keep) break;
          }
        });
        window.chrome = window.chrome || {};
        window.chrome.runtime = {
          getURL: (p) => ${JSON.stringify(extOrigin)} + p,
          sendMessage: async () => ({ ok: true }),
          onMessage: { addListener: (fn) => listeners.push(fn) },
        };
        window.chrome.storage = { onChanged: { addListener: () => {} } };
      })()`);
      for (const f of files) {
        await appPage.client.eval(fs.readFileSync(path.join(extDir, f), 'utf8'));
      }
      await appPage.client.eval(`window.__yogiTestDispatch({
        type: 'YOGI_SYNC_UI',
        expand: true,
        prefs: { locale: 'ko', theme: 'light', mode: 'auto' },
        taskState: {
          status: 'awaiting_approval',
          liveStatus: '확인이 필요해요',
          messages: [{ role: 'user', text: '이 상품 결제까지 진행해줘' }],
          pendingApproval: {
            kind: 'approval',
            question: '‘결제하기’을(를) 진행할까요? 결제·전송·삭제처럼 결과가 남는 작업은 확인 후 진행해요.',
            options: null
          }
        }
      })`);
    }
    await sleep(600);

    const sendToContent = (msg) => mountedViaSw
      ? swClient.eval(`chrome.tabs.sendMessage(${mountedTabId}, ${JSON.stringify(msg)})`)
      : appPage.client.eval(`window.__yogiTestDispatch(${JSON.stringify(msg)})`);

    // Check Shadow DOM isolation against hostile host CSS (* { color: red !important })
    const shadowCheck = await appPage.client.eval(`(() => {
      const host = document.getElementById('yogi-v2-shadow-host');
      if (!host || !host.shadowRoot) return { mounted: false };
      const panel = host.shadowRoot.querySelector('.yogi-panel');
      const card = host.shadowRoot.querySelector('.yogi-approval-card');
      const style = getComputedStyle(panel);
      return {
        mounted: true,
        color: style.color,
        hasApprovalCard: Boolean(card),
        approvalText: card?.textContent || '',
      };
    })()`);
    assert.equal(shadowCheck.mounted, true);
    assert.notEqual(shadowCheck.color, 'rgb(255, 0, 0)', 'Hostile page CSS leaked into Yogi Shadow DOM!');
    assert.equal(shadowCheck.hasApprovalCard, true);
    assert.match(shadowCheck.approvalText, /결제하기/);
    await appPage.client.screenshot('companion-approval-card.png');

    // Verify Observer sensitive field filtering & grounded refs
    const obsCheck = await sendToContent({ type: 'YOGI_OBSERVE_PAGE' });
    assert.ok(obsCheck.elements.length >= 4);
    const pwEl = obsCheck.elements.find((e) => e.inputType === 'password');
    assert.ok(pwEl && pwEl.sensitive === true, 'Password input must be marked sensitive: true');
    assert.ok(!JSON.stringify(obsCheck).includes('TOP_SECRET_PASS_999'), 'Password value leaked into observation!');

    // Verify Esc pauses active takeover immediately
    await sendToContent({
      type: 'YOGI_SYNC_UI',
      expand: true,
      prefs: { locale: 'ko', theme: 'light', mode: 'auto' },
      taskState: { status: 'running', liveStatus: '검색칸 입력 중', messages: [{ role: 'user', text: '고래 검색해줘' }] },
    });
    await sleep(300);
    const drivingBeforeEsc = await appPage.client.eval(
      `document.getElementById('yogi-v2-shadow-host').shadowRoot.querySelector('.yogi-takeover-pill').dataset.visible`
    );
    assert.equal(drivingBeforeEsc, 'true', 'Takeover pill must appear while driving');

    await appPage.client.eval(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
    await sleep(300);
    const drivingAfterEsc = await appPage.client.eval(
      `document.getElementById('yogi-v2-shadow-host').shadowRoot.querySelector('.yogi-takeover-pill').dataset.visible`
    );
    assert.equal(drivingAfterEsc, 'false', 'Pressing Esc must immediately dismiss active takeover');

    // Verify Executor types '고래' & submits search -> navigates to /app/result.html!
    const searchRef = obsCheck.elements.find((e) => e.inputType === 'search').ref;
    const searchBtnRef = obsCheck.elements.find((e) => e.label.includes('검색 실행')).ref;
    const typeRes = await sendToContent({
      type: 'YOGI_EXECUTE_ACTION',
      action: { tool: 'type', args: { ref: searchRef, text: '고래', submit: false, reason: "'고래' 입력 중" } },
    });
    assert.equal(typeRes.outcome, 'changed');

    await sendToContent({
      type: 'YOGI_EXECUTE_ACTION',
      action: { tool: 'click', args: { ref: searchBtnRef, reason: '검색 실행 클릭' } },
    }).catch(() => {});
    await sleep(900);
    const afterUrl = await appPage.client.eval('location.href');
    assert.match(afterUrl, /\/app\/result\.html\?q=/);
    const resultText = await appPage.client.eval('document.getElementById("resultText")?.textContent');
    assert.match(resultText, /고래 관련 상품 3건/);

    assert.equal(appPage.errors.length, 0, `App page errors: ${appPage.errors.join('; ')}`);
    assert.equal(swErrors.length, 0, `Service worker errors: ${swErrors.join('; ')}`);

    console.log(`✓ Gate E: Shadow DOM isolation (mountedViaSw=${mountedViaSw}), sensitive filtering, cursor execution, navigation, Esc takeover, & approval card verified with 0 errors!`);
    console.log('Screenshots saved to:', shotsDir);

    swClient.close();
    appPage.client.close();
  } finally {
    chrome.kill('SIGTERM');
    await new Promise((r) => {
      const t = setTimeout(r, 1500);
      chrome.once('exit', () => { clearTimeout(t); r(); });
    });
    server.close();
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch {}
  }
}

main().catch((err) => {
  console.error('Chrome E2E FAILED:', err);
  process.exit(1);
});

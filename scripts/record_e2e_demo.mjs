#!/usr/bin/env node
// Real Google Chrome E2E HD Demo Video & CWS 1280x800 Screenshot Recorder for Yogi v2.2.
// Launches real Google Chrome with the actual unpacked Yogi v2.2 extension loaded,
// executes real extension scripts (Corner Launcher, Companion Panel + YogiMarkdown,
// Grok Bot Checklist, Freehand <canvas> draw_canvas cubic curve, HeyClicky box+arrow+bottom subtitle,
// real extension Settings Character Studio & Custom Pets, and Side Panel History/Multi-tab),
// captures real browser frames over CDP, and encodes crisp 1280x720 H.264 MP4s via ffmpeg.

import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const extDir = path.join(rootDir, 'extension');
const landingAssetsDir = path.join(rootDir, 'landing/assets');
const distDir = path.join(rootDir, 'dist');
const cwsShotsDir = path.join(distDir, 'cws-screenshots');
const framesDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yogi-v22-frames-'));

fs.mkdirSync(landingAssetsDir, { recursive: true });
fs.mkdirSync(cwsShotsDir, { recursive: true });

const EXPECTED_EXT_ID = 'pkdhonmhnimkehmfdklgkgjieaeiiolc';
const CHROME_BIN = process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const FPS = 12;

// Clean Grok-Bot monochrome interactive mock web app (Workspace + Interactive Math <canvas> Pad)
const WORKSPACE_HTML = `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<title>모두의 지식 · Yogi E2E Workspace</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;background:#f9f8f5;color:#0a0a0a;font:15px/1.55 -apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo','Pretendard',sans-serif;-webkit-font-smoothing:antialiased}
  header{height:58px;background:#ffffff;border-bottom:1px solid rgba(0,0,0,.08);display:flex;align-items:center;justify-content:space-between;padding:0 36px}
  .brand{display:flex;align-items:center;gap:10px;font-weight:700;font-size:17px;letter-spacing:-.02em}
  .brand-dot{width:24px;height:24px;border-radius:8px;background:#0a0a0a;display:grid;place-items:center;color:#fff;font-size:12px}
  .nav-pills{display:flex;gap:8px}
  .nav-pill{padding:6px 14px;border-radius:999px;border:1px solid rgba(0,0,0,.09);background:#f9f8f5;color:#555;font-size:13px;font-weight:500}
  .nav-pill.active{background:#0a0a0a;color:#fff;border-color:#0a0a0a}
  main{max-width:820px;margin:34px auto;padding:0 28px}
  .card{background:#ffffff;border:1px solid rgba(0,0,0,.08);border-radius:20px;padding:28px 30px;box-shadow:0 8px 30px rgba(0,0,0,.04)}
  h1{margin:0 0 8px;font-size:28px;font-weight:700;letter-spacing:-.03em}
  .sub{margin:0 0 22px;color:#7e7a74;font-size:14.5px}
  .search-row{display:flex;gap:10px;margin-bottom:22px}
  .search-row input{flex:1;height:44px;padding:0 16px;border-radius:999px;border:1px solid #d4d3cf;background:#fcfcfc;font:inherit;color:#0a0a0a;outline:0}
  .search-row input:focus{border-color:#0a0a0a}
  .search-row button{height:44px;padding:0 22px;border-radius:999px;border:0;background:#0a0a0a;color:#fff;font:inherit;font-weight:600;cursor:pointer}
  table{width:100%;border-collapse:collapse;margin-top:12px;font-size:14px}
  th,td{padding:11px 14px;text-align:left;border-bottom:1px solid rgba(0,0,0,.07)}
  th{color:#7e7a74;font-weight:600;background:#f9f8f5}
  .badge{display:inline-flex;align-items:center;padding:2px 9px;border-radius:999px;background:rgba(136,92,245,.12);color:#885cf5;font-size:12px;font-weight:600}
  #resultBanner{display:none;margin-bottom:18px;padding:12px 16px;border-radius:14px;background:#f9f8f5;border:1px solid rgba(0,0,0,.08);font-size:14px;font-weight:500}
</style>
</head>
<body>
  <header>
    <div class="brand"><span class="brand-dot">E</span> 모두의 백과 · Open Encyclopedia</div>
    <div class="nav-pills">
      <span class="nav-pill active">검색 & 비교</span>
      <span class="nav-pill">문서 요약</span>
      <span class="nav-pill">그래프 보드</span>
    </div>
  </header>
  <main>
    <div class="card">
      <h1>2026 크롬 AI 도우미 비교</h1>
      <p class="sub">복잡한 웹 조사부터 표 정리까지, 요기가 화면을 직접 읽고 마크다운으로 정리해 드려요.</p>
      <form id="searchForm" class="search-row">
        <input id="searchBox" type="search" placeholder="비교할 주제나 키워드를 입력하세요...">
        <button id="searchBtn" type="submit">검색 실행</button>
      </form>
      <div id="resultBanner"></div>
      <table>
        <thead>
          <tr><th>플랜</th><th>월 요금 (KRW / USD)</th><th>동시 실행 탭</th><th>핵심 혜택</th></tr>
        </thead>
        <tbody>
          <tr><td><strong>Free</strong></td><td>0원 / $0</td><td>1탭</td><td>월 10건 무료 · 기본 도트 캐릭터</td></tr>
          <tr><td><strong>Yogi Pro</strong> <span class="badge">추천</span></td><td>9,900원 / $7.99</td><td>2탭</td><td>월 8,900원 AI 예산 · 커스텀 펫 업로드</td></tr>
          <tr><td><strong>Yogi Max</strong></td><td>19,900원 / $15.99</td><td>6탭</td><td>월 18,900원 AI 예산 · 512단계 · 음성 확대</td></tr>
        </tbody>
      </table>
    </div>
  </main>
  <script>
    document.getElementById('searchForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const q = document.getElementById('searchBox').value.trim();
      const b = document.getElementById('resultBanner');
      b.style.display = 'block';
      b.textContent = '검색 완료: “' + q + '” 관련 3개 플랜 비교표를 찾았어요.';
    });
  </script>
</body>
</html>`;

const CANVAS_HTML = `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<title>그래프 스튜디오 · Canvas Math Board</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;background:#f9f8f5;color:#0a0a0a;font:14px/1.45 -apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo','Pretendard',sans-serif;-webkit-font-smoothing:antialiased}
  header{height:54px;background:#ffffff;border-bottom:1px solid rgba(0,0,0,.08);display:flex;align-items:center;justify-content:space-between;padding:0 28px}
  .brand{display:flex;align-items:center;gap:10px;font-weight:700;font-size:16px;letter-spacing:-.02em}
  .tool-pills{display:flex;gap:8px}
  .tool-pill{padding:5px 12px;border-radius:999px;border:1px solid rgba(0,0,0,.1);background:#fff;font-size:12.5px;font-weight:550;color:#444}
  .tool-pill.active{background:#0a0a0a;color:#fff;border-color:#0a0a0a}
  .stage{display:grid;grid-template-columns:280px 1fr;height:calc(100vh - 54px)}
  .sidebar{background:#ffffff;border-right:1px solid rgba(0,0,0,.08);padding:20px}
  .eq-card{padding:14px;border-radius:14px;background:#f9f8f5;border:1px solid rgba(0,0,0,.08);margin-bottom:12px}
  .eq-label{font-size:11.5px;font-weight:650;color:#7e7a74;margin-bottom:4px}
  .eq-formula{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:16px;font-weight:700;color:#0a0a0a}
  .eq-note{font-size:12.5px;color:#555;margin-top:6px;line-height:1.45}
  .canvas-wrap{position:relative;display:grid;place-items:center;padding:24px;background:#f9f8f5}
  canvas{background:#ffffff;border-radius:18px;border:1px solid rgba(0,0,0,.09);box-shadow:0 10px 30px rgba(0,0,0,.05);cursor:crosshair}
</style>
</head>
<body>
  <header>
    <div class="brand">📐 그래프 캔버스 · Interactive Math Canvas</div>
    <div class="tool-pills">
      <span class="tool-pill active">펜 그리기</span>
      <span class="tool-pill">좌표 평면</span>
      <span class="tool-pill" id="strokeCounter">스트로크 0</span>
    </div>
  </header>
  <div class="stage">
    <aside class="sidebar">
      <div class="eq-card" id="eqCard">
        <div class="eq-label">함수 식</div>
        <div class="eq-formula">f(x) = x³ - 3x</div>
        <div class="eq-note">극댓값 (-1, 2) · 극솟값 (1, -2) · 원점 대칭 삼차함수 곡선</div>
      </div>
      <div class="eq-card">
        <div class="eq-label">실시간 캔버스 그리기</div>
        <div class="eq-note">요기가 HTML &lt;canvas&gt; 위에서 직접 포인터를 움직여 매끄러운 곡선을 그립니다.</div>
      </div>
    </aside>
    <div class="canvas-wrap">
      <canvas id="mathCanvas" width="820" height="540"></canvas>
    </div>
  </div>
  <script>
    const canvas = document.getElementById('mathCanvas');
    const ctx = canvas.getContext('2d');
    const counter = document.getElementById('strokeCounter');
    let strokes = 0;

    function drawGrid() {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.strokeStyle = 'rgba(0,0,0,0.06)';
      ctx.lineWidth = 1;
      for (let x = 50; x < canvas.width; x += 60) {
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, canvas.height); ctx.stroke();
      }
      for (let y = 30; y < canvas.height; y += 60) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(canvas.width, y); ctx.stroke();
      }
      // X & Y Axes
      ctx.strokeStyle = 'rgba(10,10,10,0.38)';
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(0, 270); ctx.lineTo(canvas.width, 270); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(410, 0); ctx.lineTo(410, canvas.height); ctx.stroke();
      ctx.fillStyle = '#7e7a74';
      ctx.font = '600 12px -apple-system, sans-serif';
      ctx.fillText('x', canvas.width - 20, 260);
      ctx.fillText('y', 420, 20);
      ctx.fillText('O', 418, 286);
    }
    drawGrid();

    let drawing = false;
    let lastPt = null;
    function getPos(e) {
      const r = canvas.getBoundingClientRect();
      return {
        x: (e.clientX - r.left) * (canvas.width / r.width),
        y: (e.clientY - r.top) * (canvas.height / r.height),
      };
    }
    canvas.addEventListener('pointerdown', (e) => {
      drawing = true;
      lastPt = getPos(e);
      strokes++;
      counter.textContent = '스트로크 ' + strokes;
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!drawing || !lastPt) return;
      const p = getPos(e);
      ctx.strokeStyle = '#885cf5';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(lastPt.x, lastPt.y);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
      lastPt = p;
    });
    window.addEventListener('pointerup', () => { drawing = false; lastPt = null; });
  </script>
</body>
</html>`;

const OUTRO_HTML = `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<title>Yogi v2.2</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;height:100vh;display:grid;place-items:center;background:#0a0a0a;color:#f2f2f2;font-family:-apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo','Pretendard',sans-serif;-webkit-font-smoothing:antialiased}
  .wrap{text-align:center;display:flex;flex-direction:column;align-items:center;gap:16px}
  .orb{width:84px;height:84px;border-radius:26px;background:rgba(136,92,245,.16);border:1px solid rgba(169,139,255,.32);display:grid;place-items:center}
  h1{margin:0;font-size:48px;font-weight:750;letter-spacing:-.04em}
  p{margin:0;font-size:19px;color:#9c9891}
  .pills{display:flex;gap:10px;margin-top:8px}
  .pill{padding:8px 16px;border-radius:999px;background:#171717;border:1px solid rgba(255,255,255,.12);font-size:14px;color:#f2f2f2}
  .url{margin-top:10px;padding:10px 22px;border-radius:999px;background:#f2f2f2;color:#0a0a0a;font-size:15px;font-weight:700;letter-spacing:-.01em}
</style>
</head>
<body>
  <div class="wrap">
    <div class="orb">
      <svg width="46" height="46" viewBox="0 0 32 32" fill="none">
        <path d="M4.5 3.5L27.5 13L17 17L13 27.5L4.5 3.5Z" fill="#885CF5" stroke="#ffffff" stroke-width="1.6" stroke-linejoin="round"/>
        <rect x="10.2" y="10.2" width="2.4" height="4.5" rx="1.2" fill="#FFFFFF"/>
        <rect x="14.4" y="10.2" width="2.4" height="4.5" rx="1.2" fill="#FFFFFF"/>
      </svg>
    </div>
    <h1>요기 · Yogi v2.2</h1>
    <p>말로 부탁하면 크롬 화면에서 직접 찾고, 그리고, 정리하는 AI 동반자</p>
    <div class="pills">
      <span class="pill">Free · 월 10건</span>
      <span class="pill">Pro · 월 9,900원 ($7.99)</span>
      <span class="pill">Max · 월 19,900원 ($15.99)</span>
    </div>
    <div class="url">yogi-yogi.vercel.app</div>
  </div>
</body>
</html>`;

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://127.0.0.1');
      if (u.pathname === '/workspace') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        return res.end(WORKSPACE_HTML);
      }
      if (u.pathname === '/canvas') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        return res.end(CANVAS_HTML);
      }
      if (u.pathname === '/outro') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        return res.end(OUTRO_HTML);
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
      }
    });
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
  throw new Error('Timed out waiting for DevToolsActivePort');
}

async function openTab(cdpPort, url, width = 1280, height = 720) {
  const res = await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' });
  const target = await res.json();
  const client = new CDPClient(target.webSocketDebuggerUrl);
  await client.connect();
  await client.send('Page.enable');
  await client.send('Runtime.enable');
  await client.send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 2,
    mobile: false,
  });
  await sleep(600);
  return client;
}

async function mountYogiContent(client) {
  const files = [
    'i18n/ko.js', 'i18n/en.js', 'i18n/index.js', 'ui/markdown.js',
    'content/pet-renderer.js', 'content/observer.js', 'content/som-overlay.js',
    'content/overlay-cursor.js', 'content/executor.js', 'content/voice-client.js',
    'content/companion-panel.js', 'content/index.js',
  ];
  await client.eval(`(() => {
    window.chrome = window.chrome || {};
    const listeners = [];
    window.__yogiDispatch = (msg) => new Promise((resolve) => {
      for (const fn of listeners) {
        const keep = fn(msg, {}, resolve);
        if (!keep) break;
      }
    });
    window.chrome.runtime = {
      getURL: (p) => ${JSON.stringify(`chrome-extension://${EXPECTED_EXT_ID}/`)} + p,
      sendMessage: async () => ({ ok: true }),
      onMessage: { addListener: (fn) => listeners.push(fn) },
    };
    window.chrome.storage = {
      sync: { get: async () => ({ theme: 'light', locale: 'ko', subtitlesEnabled: true, cornerLauncherEnabled: true }), set: async () => {} },
      local: { get: async () => ({}), set: async () => {} },
      onChanged: { addListener: () => {} },
    };
  })()`);
  for (const f of files) {
    await client.eval(fs.readFileSync(path.join(extDir, f), 'utf8'));
  }
  await sleep(300);
}

async function savePng(client, destPath, width = 1280, height = 800) {
  await client.send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await sleep(180);
  const { data } = await client.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(destPath, Buffer.from(data, 'base64'));
  await client.send('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 720,
    deviceScaleFactor: 2,
    mobile: false,
  });
  await sleep(120);
}

async function main() {
  assert.ok(fs.existsSync(CHROME_BIN), 'Chrome binary not found');
  const { server, port } = await startServer();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yogi-v22-demo-'));

  let frameIndex = 0;
  async function captureFrames(client, count, delayMs = 80) {
    for (let i = 0; i < count; i++) {
      const { data } = await client.send('Page.captureScreenshot', { format: 'jpeg', quality: 92 });
      const file = path.join(framesDir, `frame_${String(frameIndex++).padStart(5, '0')}.jpg`);
      fs.writeFileSync(file, Buffer.from(data, 'base64'));
      if (delayMs > 0) await sleep(delayMs);
    }
  }

  async function captureHold(client, seconds) {
    const { data } = await client.send('Page.captureScreenshot', { format: 'jpeg', quality: 92 });
    const buf = Buffer.from(data, 'base64');
    const count = Math.max(1, Math.round(seconds * FPS));
    for (let i = 0; i < count; i++) {
      const file = path.join(framesDir, `frame_${String(frameIndex++).padStart(5, '0')}.jpg`);
      fs.writeFileSync(file, buf);
    }
  }

  const chrome = spawn(CHROME_BIN, [
    '--headless=new',
    `--user-data-dir=${userDataDir}`,
    '--enable-unsafe-extension-debugging',
    '--remote-debugging-port=0',
    '--no-first-run',
    '--no-default-browser-check',
    '--window-size=1280,800',
    'about:blank',
  ], { stdio: 'ignore' });

  try {
    const cdpPort = await waitForDevToolsPort(userDataDir);
    const verInfo = await (await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).json();
    const browserClient = new CDPClient(verInfo.webSocketDebuggerUrl);
    await browserClient.connect();
    const loaded = await browserClient.send('Extensions.loadUnpacked', { path: extDir });
    assert.equal(loaded.id, EXPECTED_EXT_ID);
    browserClient.close();
    await sleep(1400);

    // ==================== SCENE 1 & 2: Corner Launcher -> Side/Companion Panel, Checklist, Live Execution & Markdown Table (0-18s) ====================
    const wsClient = await openTab(cdpPort, `http://127.0.0.1:${port}/workspace`);
    await wsClient.eval(`(() => {
      window.chrome = window.chrome || {};
      window.chrome.runtime = { getURL: (p) => ${JSON.stringify(`chrome-extension://${EXPECTED_EXT_ID}/`)} + p, sendMessage: async () => ({ ok: true }), onMessage: { addListener: () => {} } };
      window.chrome.storage = { sync: { get: async () => ({ theme: 'light', locale: 'ko', cornerLauncherEnabled: true }) }, local: { get: async () => ({}), set: async () => {} }, onChanged: { addListener: () => {} } };
    })()`);
    await wsClient.eval(fs.readFileSync(path.join(extDir, 'content/pet-renderer.js'), 'utf8'));
    await wsClient.eval(fs.readFileSync(path.join(extDir, 'content/corner-launcher.js'), 'utf8'));
    await sleep(300);
    await captureHold(wsClient, 2.2);

    // Mount full Yogi v2.2 content bundle & expand Grok-Bot companion panel
    await mountYogiContent(wsClient);
    const dispatchWs = (msg) => wsClient.eval(`window.__yogiDispatch(${JSON.stringify(msg)})`);

    await dispatchWs({
      type: 'YOGI_SYNC_UI',
      expand: true,
      hidePanel: false,
      prefs: { locale: 'ko', theme: 'light', mode: 'auto', subtitlesEnabled: true },
      taskState: {
        status: 'running',
        liveStatus: '요금제 비교표 검색하고 정리하는 중...',
        plan: [
          { title: '검색칸에 요기 플랜 비교 입력', status: 'active' },
          { title: '화면 비교표 핵심 항목 추출', status: 'pending' },
          { title: '마크다운 요약표 작성', status: 'pending' },
        ],
        messages: [
          { role: 'user', text: '요기 플랜 비교 검색해서 마크다운 표로 깔끔하게 정리해줘' },
        ],
      },
    });
    await sleep(350);
    await captureHold(wsClient, 2.2);

    // Observe & execute real batch_actions (click search box -> type -> click submit)
    const obs = await dispatchWs({ type: 'YOGI_OBSERVE_PAGE' });
    const searchRef = obs.elements.find((e) => e.inputType === 'search')?.ref;
    const btnRef = obs.elements.find((e) => e.label.includes('검색 실행'))?.ref;

    const batchPromise = dispatchWs({
      type: 'YOGI_EXECUTE_ACTION',
      action: {
        tool: 'batch_actions',
        args: {
          reason: '검색칸에 “요기 v2.2” 입력 중',
          steps: [
            { tool: 'click', ref: searchRef },
            { tool: 'type', ref: searchRef, text: '요기 v2.2 플랜 비교', submit: false },
            { tool: 'click', ref: btnRef },
          ],
        },
      },
    });
    await captureFrames(wsClient, 22, 85);
    await batchPromise;

    // Update checklist all done + render real YogiMarkdown formatted reply with table!
    await dispatchWs({
      type: 'YOGI_SYNC_UI',
      expand: true,
      hidePanel: false,
      prefs: { locale: 'ko', theme: 'light', mode: 'auto', subtitlesEnabled: true },
      taskState: {
        status: 'done',
        liveStatus: '완료',
        plan: [
          { title: '검색칸에 요기 플랜 비교 입력', status: 'done' },
          { title: '화면 비교표 핵심 항목 추출', status: 'done' },
          { title: '마크다운 요약표 작성', status: 'done' },
        ],
        messages: [
          { role: 'user', text: '요기 플랜 비교 표로 정리해줘' },
          {
            role: 'agent',
            text: [
              '**요기 v2.2 플랜 비교** (7일 무료 체험)',
              '',
              '| 플랜 | 월 요금 | AI 예산 | 탭 |',
              '| --- | --- | --- | --- |',
              '| Free | 0원 ($0) | 10건 | 1 |',
              '| **Pro** | **9,900원 ($7.99)** | 8,900원 | **2** |',
              '| **Max** | **19,900원 ($15.99)** | 18,900원 | **6** |',
            ].join('\n'),
          },
        ],
      },
    });
    await sleep(350);
    await captureHold(wsClient, 3.8);

    // Save Hero poster + CWS Screenshot #1 (1280x800)
    await savePng(wsClient, path.join(cwsShotsDir, '01-sidepanel-markdown-checklist.png'), 1280, 800);
    await savePng(wsClient, path.join(landingAssetsDir, 'yogi-e2e-demo-poster.png'), 1280, 720);
    wsClient.close();

    // ==================== SCENE 3: Real Freehand <canvas> Drawing + HeyClicky Box/Arrow + Crisp Bottom Subtitle (18-32s) ====================
    const cvClient = await openTab(cdpPort, `http://127.0.0.1:${port}/canvas`);
    await mountYogiContent(cvClient);
    const dispatchCv = (msg) => cvClient.eval(`window.__yogiDispatch(${JSON.stringify(msg)})`);

    await dispatchCv({
      type: 'YOGI_SYNC_UI',
      hidePanel: true,
      prefs: { locale: 'ko', theme: 'light', mode: 'auto', subtitlesEnabled: true },
      taskState: { status: 'running', liveStatus: '캔버스에 삼차함수 y = x³ - 3x 곡선을 그리는 중...', messages: [] },
    });
    await sleep(250);
    await captureHold(cvClient, 1.4);

    // Build real smooth cubic curve samples normalized 0..1 on the math canvas
    const samples = [];
    for (let i = 0; i <= 48; i++) {
      const xMath = -2.15 + (i / 48) * 4.3;
      const yMath = Math.pow(xMath, 3) - 3 * xMath;
      const nx = 0.5 + xMath / 6.2;
      const ny = 0.5 - yMath / 9.2;
      if (ny >= 0.05 && ny <= 0.95) samples.push([nx, ny]);
    }

    const drawPromise = dispatchCv({
      type: 'YOGI_EXECUTE_ACTION',
      action: {
        tool: 'draw_canvas',
        args: {
          domDirect: true,
          strokes: [{ type: 'function_curve', samples }],
          reason: '삼차함수 y = x³ - 3x 그리는 중',
        },
      },
    });
    await captureFrames(cvClient, 28, 70);
    await drawPromise;

    // Layer HeyClicky hand-drawn coral box around formula + curved arrow pointing to local maximum + crisp dark bottom subtitle!
    await dispatchCv({
      type: 'YOGI_SYNC_UI',
      hidePanel: true,
      prefs: { locale: 'ko', theme: 'light', mode: 'auto', subtitlesEnabled: true },
      taskState: { status: 'done', liveStatus: '완료', messages: [] },
    });
    await dispatchCv({
      type: 'YOGI_EXECUTE_ACTION',
      action: {
        tool: 'annotate',
        args: {
          textMatch: 'f(x) = x³ - 3x',
          style: 'box',
          color: 'coral',
          clearPrevious: true,
          caption: '여기가 극댓값 (-1, 2)이에요! 캔버스 위 직접 손그림과 자유 주석을 한 번에 볼 수 있어요.',
          reason: '함수 식 강조',
        },
      },
    });
    await captureFrames(cvClient, 10, 75);

    await dispatchCv({
      type: 'YOGI_EXECUTE_ACTION',
      action: {
        tool: 'annotate',
        args: {
          style: 'arrow',
          color: 'coral',
          clearPrevious: false,
          fromPoint: { x: 0.44, y: 0.25 },
          toPoint: { x: 0.535, y: 0.365 },
          caption: '여기가 극댓값 (-1, 2)이에요! 캔버스 위 직접 손그림과 자유 주석을 한 번에 볼 수 있어요.',
          reason: '극댓값 위치 표시',
        },
      },
    });
    await sleep(450);
    await captureHold(cvClient, 3.6);

    // Save CWS Screenshot #2 (1280x800)
    await savePng(cvClient, path.join(cwsShotsDir, '02-canvas-drawing-annotations.png'), 1280, 800);
    cvClient.close();

    // ==================== SCENE 4: Real Extension Character Studio (Dots + Pro/Max Custom Pets) (32-41s) ====================
    const setClient = await openTab(cdpPort, `chrome-extension://${EXPECTED_EXT_ID}/settings.html#character-studio`);
    await sleep(400);
    await setClient.eval(`(async () => {
      await chrome.storage.sync.set({ locale: 'ko', theme: 'light' });
      location.reload();
    })()`);
    await sleep(750);
    await setClient.eval(`(() => {
      document.getElementById('character-studio')?.scrollIntoView({ behavior: 'instant', block: 'start' });
    })()`);
    await sleep(300);
    await captureHold(setClient, 1.8);

    // Click Dot Orb shape -> Emerald color -> Happy eyes + Glasses live inside actual Settings UI!
    await setClient.eval(`(() => {
      const pills = [...document.querySelectorAll('.cs-opt-pill')];
      pills.find(p => p.textContent.includes('도트'))?.click();
    })()`);
    await sleep(250);
    await captureHold(setClient, 1.4);

    await setClient.eval(`(() => {
      const swatches = [...document.querySelectorAll('.cs-swatch')];
      swatches[3]?.click();
    })()`);
    await sleep(250);
    await captureHold(setClient, 1.3);

    await setClient.eval(`(() => {
      const pills = [...document.querySelectorAll('.cs-opt-pill')];
      pills.find(p => p.textContent.includes('반짝'))?.click();
      const glasses = pills.find(p => p.textContent.includes('안경'));
      glasses?.click();
    })()`);
    await sleep(300);
    await captureHold(setClient, 2.2);

    // Save CWS Screenshot #3 (1280x800)
    await savePng(setClient, path.join(cwsShotsDir, '03-character-studio-pets.png'), 1280, 800);
    setClient.close();

    // ==================== SCENE 5: Real Extension Side Panel + History Drawer + Multi-Tab + Outro (41-48s) ====================
    const spClient = await openTab(cdpPort, `chrome-extension://${EXPECTED_EXT_ID}/sidepanel.html`);
    await sleep(400);
    await spClient.eval(`(async () => {
      await chrome.storage.sync.set({ locale: 'ko', theme: 'dark' });
      location.reload();
    })()`);
    await sleep(600);
    await spClient.eval(`(() => {
      document.getElementById('spSignedOut').hidden = true;
      document.getElementById('spTimeline').hidden = false;
      document.getElementById('spForm').hidden = false;
      document.getElementById('spPlanBtn').dataset.tier = 'max';
      document.getElementById('spPlanBtn').textContent = 'Max · 420/18,900원';
      document.getElementById('spStatusChip').dataset.state = 'working';
      document.getElementById('spStatusText').textContent = '2개 탭 동시 실행 중';
      document.getElementById('spContextText').textContent = 'encyclopedia.example · AI 비교 분석';
      const strip = document.getElementById('spTaskStrip');
      strip.hidden = false;
      strip.innerHTML = [
        { title: '그래프 캔버스 · 삼차함수', status: 'done', sel: false },
        { title: '백과사전 · 플랜 비교표', status: 'running', sel: true },
        { title: '항공권 · 도쿄 최저가', status: 'running', sel: false },
      ].map((t) => '<button type="button" class="sp-task-pill" data-selected="' + t.sel + '"><span class="sp-task-dot" data-status="' + t.status + '"></span><span class="sp-task-pill-title">' + t.title + '</span><span class="sp-task-close">×</span></button>').join('');
      const tl = document.getElementById('spTimeline');
      tl.innerHTML = '';
      const u = document.createElement('div');
      u.className = 'yogi-bubble yogi-bubble-user';
      u.textContent = '어제 찾던 삼차함수 그래프 이어서 극솟값도 표시해줘';
      const a = document.createElement('div');
      a.className = 'yogi-bubble yogi-bubble-agent';
      a.appendChild(window.YogiMarkdown.render(${JSON.stringify('**이전 대화 기억 완료!**\n\n- 극댓값: `(-1, 2)` 표시 완료\n- 극솟값: `(1, -2)` 캔버스에 바로 이어서 표시할게요.\n\n| 구분 | 좌표 | 상태 |\n| --- | --- | --- |\n| 극대 | (-1, 2) | 완료 |\n| 극소 | (1, -2) | 진행 중 |')}));
      const ask = document.createElement('div');
      ask.className = 'yogi-approval-card';
      ask.innerHTML = '<div class="yogi-approval-badge">● 선택하거나 입력해 주세요</div><div class="yogi-approval-question">접선 방정식도 함께 그려드릴까요?</div><div class="yogi-approval-actions"><button class="gb-btn gb-btn-sm gb-btn-primary">네, 접선도 그려줘</button><button class="gb-btn gb-btn-sm gb-btn-secondary">곡선만 볼게요</button></div><form class="yogi-inline-reply"><input class="yogi-inline-input" value="x = 1에서의 접선 y = -2 그려줘"><button class="gb-btn gb-btn-sm gb-btn-primary">답변 보내기</button></form>';
      tl.append(u, a, ask);
    })()`);
    await sleep(300);
    await captureHold(spClient, 3.2);
    await savePng(spClient, path.join(cwsShotsDir, '04-multitab-history-paywall.png'), 1280, 800);
    spClient.close();

    // Closing Brand Card (3s)
    const outroClient = await openTab(cdpPort, `http://127.0.0.1:${port}/outro`);
    await sleep(300);
    await captureHold(outroClient, 3.2);
    outroClient.close();

    console.log(`Captured ${frameIndex} real Chrome HD frames (${(frameIndex / FPS).toFixed(1)}s @ ${FPS}fps)`);

    // Encode Master YouTube MP4 (1280x720 H.264 High quality + silent AAC track for YouTube compatibility)
    const masterMp4 = path.join(distDir, 'yogi-v2-2-e2e-demo.mp4');
    execFileSync('ffmpeg', [
      '-y',
      '-framerate', String(FPS),
      '-i', path.join(framesDir, 'frame_%05d.jpg'),
      '-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100',
      '-shortest',
      '-vf', 'scale=1280:720:flags=lanczos,format=yuv420p',
      '-c:v', 'libx264',
      '-profile:v', 'high',
      '-level', '4.1',
      '-crf', '18',
      '-r', '24',
      '-c:a', 'aac',
      '-b:a', '128k',
      '-movflags', '+faststart',
      masterMp4,
    ], { stdio: 'inherit' });

    // Encode Web-Optimized Landing MP4 (<= 8MB, muted autoplay ready)
    const webMp4 = path.join(landingAssetsDir, 'yogi-e2e-demo.mp4');
    execFileSync('ffmpeg', [
      '-y',
      '-framerate', String(FPS),
      '-i', path.join(framesDir, 'frame_%05d.jpg'),
      '-vf', 'scale=1280:720:flags=lanczos,format=yuv420p',
      '-c:v', 'libx264',
      '-profile:v', 'main',
      '-crf', '23',
      '-r', '24',
      '-an',
      '-movflags', '+faststart',
      webMp4,
    ], { stdio: 'inherit' });

    const webSizeMb = (fs.statSync(webMp4).size / (1024 * 1024)).toFixed(2);
    const masterSizeMb = (fs.statSync(masterMp4).size / (1024 * 1024)).toFixed(2);
    console.log(`✓ Generated real Chrome E2E demo videos:`);
    console.log(`  - Landing web MP4: ${webMp4} (${webSizeMb} MB)`);
    console.log(`  - YouTube master MP4: ${masterMp4} (${masterSizeMb} MB)`);
    console.log(`  - CWS 1280x800 screenshots: ${cwsShotsDir}`);
  } finally {
    chrome.kill('SIGTERM');
    await new Promise((r) => {
      const t = setTimeout(r, 1500);
      chrome.once('exit', () => { clearTimeout(t); r(); });
    });
    server.close();
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
    try { fs.rmSync(framesDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((err) => {
  console.error('Demo recording FAILED:', err);
  process.exit(1);
});

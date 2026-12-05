#!/usr/bin/env node
// Studio-grade 1200x630 OG / Share Card generator for Yogi v2.4.
// Renders crisp Korean typography + frameless Grok-Bot Yogi hero & multi-Yogi teammate squad
// in real headless Google Chrome via CDP and supersamples 2x -> 1200x630 PNG.

import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outPng = path.join(rootDir, 'landing/assets/share-yogi-cursor-v1.png');
const CHROME_BIN = process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const FFMPEG_BIN = process.env.FFMPEG_BIN || '/opt/homebrew/bin/ffmpeg';

const OG_HTML = `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<title>Yogi v2.4 OG Share Card</title>
<style>
  *, *::before, *::after { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 1200px;
    height: 630px;
    overflow: hidden;
    background: #131211;
    color: #ffffff;
    font-family: -apple-system, BlinkMacSystemFont, 'Apple SD Gothic Neo', 'Pretendard Variable', 'Pretendard', 'Noto Sans KR', sans-serif;
    -webkit-font-smoothing: antialiased;
    word-break: keep-all;
  }

  .canvas {
    position: relative;
    width: 1200px;
    height: 630px;
    background:
      radial-gradient(640px 480px at 78% 48%, rgba(136, 92, 245, 0.24) 0%, rgba(136, 92, 245, 0.06) 44%, rgba(19, 18, 17, 0) 74%),
      radial-gradient(380px 340px at 66% 18%, rgba(79, 187, 168, 0.12) 0%, rgba(19, 18, 17, 0) 70%),
      radial-gradient(340px 300px at 90% 82%, rgba(64, 128, 255, 0.12) 0%, rgba(19, 18, 17, 0) 72%),
      #131211;
    display: grid;
    grid-template-columns: 1.08fr 0.92fr;
    align-items: center;
    padding: 54px 62px 54px 68px;
    gap: 36px;
  }

  /* Subtle architectural dot grid */
  .canvas::before {
    content: '';
    position: absolute;
    inset: 0;
    background-image: radial-gradient(rgba(255, 255, 255, 0.065) 1px, transparent 1px);
    background-size: 26px 26px;
    mask-image: radial-gradient(ellipse 85% 85% at 62% 50%, #000 18%, transparent 82%);
    -webkit-mask-image: radial-gradient(ellipse 85% 85% at 62% 50%, #000 18%, transparent 82%);
    pointer-events: none;
  }

  /* Signature Grok-Bot notched top & bottom accent lines */
  .top-rule {
    position: absolute;
    top: 28px;
    left: 68px;
    right: 62px;
    height: 1px;
    background: rgba(255, 255, 255, 0.09);
  }
  .top-rule::before {
    content: '';
    position: absolute;
    left: 0;
    top: 0;
    width: 28px;
    height: 1px;
    background: #ffffff;
  }

  .left {
    position: relative;
    z-index: 2;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 20px;
    padding-top: 12px;
  }

  .kicker {
    display: inline-flex;
    align-items: center;
    gap: 9px;
    padding: 7px 15px;
    border-radius: 9999px;
    background: #1b1a18;
    border: 1px solid #2e2c29;
    font-size: 13px;
    font-weight: 700;
    letter-spacing: 0.09em;
    color: #c8c3ba;
    text-transform: uppercase;
  }
  .kicker-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #885cf5;
    box-shadow: 0 0 12px #885cf5;
  }

  .brand-row {
    display: flex;
    align-items: center;
    gap: 13px;
    margin-top: 2px;
  }
  .brand-name {
    font-size: 38px;
    font-weight: 800;
    letter-spacing: -0.04em;
    color: #ffffff;
    line-height: 1;
  }
  .brand-en {
    font-size: 20px;
    font-weight: 600;
    color: #8f8a82;
    letter-spacing: -0.02em;
    margin-left: 2px;
    padding-top: 6px;
  }

  h1 {
    margin: 2px 0 0;
    font-size: 56px;
    font-weight: 800;
    line-height: 1.13;
    letter-spacing: -0.045em;
    color: #ffffff;
  }
  .hl {
    background: linear-gradient(96deg, #ffffff 10%, #c8b6ff 68%, #9b76f7 100%);
    -webkit-background-clip: text;
    -webkit-text-fill-color: transparent;
  }

  .sub {
    margin: 0;
    font-size: 20px;
    line-height: 1.5;
    color: #aba69e;
    font-weight: 500;
    letter-spacing: -0.02em;
    max-width: 530px;
  }

  .pill-row {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    margin-top: 8px;
  }
  .pill {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 9px 16px;
    border-radius: 9999px;
    background: #1b1a18;
    border: 1px solid #2e2c29;
    font-size: 14.5px;
    font-weight: 600;
    color: #ece9e3;
    letter-spacing: -0.015em;
  }
  .pill i {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    display: block;
  }

  /* Right Visual Showcase */
  .right {
    position: relative;
    z-index: 2;
    height: 492px;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .stage-card {
    position: relative;
    width: 476px;
    height: 454px;
    border-radius: 34px;
    background: linear-gradient(155deg, #211f1d 0%, #191816 100%);
    border: 1px solid rgba(255, 255, 255, 0.09);
    box-shadow:
      0 40px 80px -24px rgba(0, 0, 0, 0.8),
      inset 0 1px 0 rgba(255, 255, 255, 0.08);
    overflow: hidden;
  }

  .stage-aura {
    position: absolute;
    width: 310px;
    height: 310px;
    left: 50%;
    top: 47%;
    transform: translate(-50%, -50%);
    border-radius: 50%;
    background: radial-gradient(circle, rgba(136, 92, 245, 0.34) 0%, rgba(136, 92, 245, 0.08) 52%, transparent 74%);
    filter: blur(8px);
  }

  .stage-ring {
    position: absolute;
    width: 330px;
    height: 330px;
    left: 50%;
    top: 47%;
    transform: translate(-50%, -50%);
    border-radius: 50%;
    border: 1px dashed rgba(255, 255, 255, 0.09);
  }

  /* Center Hero Cursor Yogi */
  .hero-yogi {
    position: absolute;
    left: 50%;
    top: 46%;
    transform: translate(-50%, -50%);
    display: flex;
    flex-direction: column;
    align-items: center;
    z-index: 4;
  }
  .hero-yogi svg {
    filter: drop-shadow(0 24px 30px rgba(0, 0, 0, 0.52)) drop-shadow(0 0 28px rgba(136, 92, 245, 0.34));
  }
  .hero-shadow {
    width: 112px;
    height: 16px;
    margin-top: -4px;
    border-radius: 50%;
    background: radial-gradient(ellipse at center, rgba(0, 0, 0, 0.56) 0%, rgba(0, 0, 0, 0) 72%);
  }

  /* Orbiting Teammate Badges */
  .mate {
    position: absolute;
    z-index: 5;
    display: flex;
    align-items: center;
    gap: 11px;
    padding: 10px 15px 10px 11px;
    border-radius: 20px;
    background: rgba(24, 23, 21, 0.92);
    border: 1px solid rgba(255, 255, 255, 0.11);
    box-shadow: 0 18px 34px -10px rgba(0, 0, 0, 0.65);
  }
  .mate-meta {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .mate-name {
    font-size: 14px;
    font-weight: 700;
    color: #ffffff;
    letter-spacing: -0.02em;
    line-height: 1.15;
  }
  .mate-role {
    font-size: 11.5px;
    font-weight: 500;
    color: #9d9992;
    line-height: 1.15;
  }

  .mate-mint {
    top: 28px;
    left: 24px;
  }
  .mate-tangerine {
    top: 44px;
    right: 22px;
  }
  .mate-cobalt {
    bottom: 84px;
    right: 24px;
  }

  /* Bottom Status Bar inside Stage */
  .stage-footer {
    position: absolute;
    left: 24px;
    right: 24px;
    bottom: 22px;
    z-index: 6;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 11px 16px;
    border-radius: 16px;
    background: rgba(19, 18, 17, 0.9);
    border: 1px solid rgba(255, 255, 255, 0.08);
  }
  .status-left {
    display: flex;
    align-items: center;
    gap: 9px;
    font-size: 13.5px;
    font-weight: 600;
    color: #ece9e3;
  }
  .status-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #00c853;
    box-shadow: 0 0 10px rgba(0, 200, 83, 0.65);
  }
  .status-url {
    font-size: 12.5px;
    font-weight: 600;
    color: #8f8a82;
    letter-spacing: -0.01em;
  }
</style>
</head>
<body>
  <div class="canvas">
    <div class="top-rule"></div>

    <div class="left">
      <div class="kicker">
        <span class="kicker-dot"></span>
        <span>YOGI V2.4 · CHROME AI COMPANION</span>
      </div>

      <div class="brand-row">
        <svg width="42" height="42" viewBox="0 0 32 32" fill="none">
          <defs>
            <linearGradient id="ogBrandG" x1="4.5" y1="4.5" x2="27.5" y2="27.5" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stop-color="#a582f9"/>
              <stop offset="52%" stop-color="#885cf5"/>
              <stop offset="100%" stop-color="#6e46d1"/>
            </linearGradient>
            <radialGradient id="ogBrandS" cx="8.5" cy="7.5" r="14" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stop-color="#ffffff" stop-opacity="0.30"/>
              <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
            </radialGradient>
          </defs>
          <path d="M 6.2 5.0 C 5.2 4.6 4.4 5.4 4.8 6.4 L 11.4 26.2 C 11.9 27.5 13.7 27.6 14.4 26.4 L 17.6 19.8 C 18.0 19.0 18.7 18.4 19.6 18.0 L 26.4 14.9 C 27.7 14.3 27.6 12.4 26.3 11.9 Z" fill="url(#ogBrandG)"/>
          <path d="M 6.2 5.0 C 5.2 4.6 4.4 5.4 4.8 6.4 L 11.4 26.2 C 11.9 27.5 13.7 27.6 14.4 26.4 L 17.6 19.8 C 18.0 19.0 18.7 18.4 19.6 18.0 L 26.4 14.9 C 27.7 14.3 27.6 12.4 26.3 11.9 Z" fill="url(#ogBrandS)"/>
          <rect x="10.45" y="10.7" width="2.3" height="4.6" rx="1.15" fill="#ffffff"/>
          <rect x="14.65" y="10.7" width="2.3" height="4.6" rx="1.15" fill="#ffffff"/>
        </svg>
        <span class="brand-name">요기</span>
        <span class="brand-en">Yogi</span>
      </div>

      <h1>말로 부탁하면,<br><span class="hl">요기가 직접 해결해요.</span></h1>

      <p class="sub">각자 역할이 다른 AI 팀메이트와 백그라운드 작업, 캔버스 작도·파일·이미지 생성까지 크롬 안에서 바로.</p>

      <div class="pill-row">
        <span class="pill"><i style="background:#885cf5"></i>멀티 팀메이트</span>
        <span class="pill"><i style="background:#4fbba8"></i>백그라운드 · 알림</span>
        <span class="pill"><i style="background:#00c853"></i>7일 무료 Pro 체험</span>
      </div>
    </div>

    <div class="right">
      <div class="stage-card">
        <div class="stage-aura"></div>
        <div class="stage-ring"></div>

        <!-- Mint Clover: Research Yogi -->
        <div class="mate mate-mint">
          <svg width="42" height="42" viewBox="0 0 32 32" fill="none">
            <defs>
              <linearGradient id="ogMintG" x1="15%" y1="10%" x2="85%" y2="92%">
                <stop offset="0%" stop-color="#6ccbc0"/>
                <stop offset="55%" stop-color="#4fbba8"/>
                <stop offset="100%" stop-color="#3c9b8a"/>
              </linearGradient>
              <radialGradient id="ogMintS" cx="32%" cy="24%" r="54%">
                <stop offset="0%" stop-color="#ffffff" stop-opacity="0.30"/>
                <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
              </radialGradient>
            </defs>
            <path d="M 16 4.2 C 19.8 4.2 21.8 7.6 20.6 10.6 C 23.8 9.6 27.8 11.4 27.8 15.6 C 27.8 19.6 24.6 21.8 21.4 20.8 C 22.6 24.0 20.4 27.8 16 27.8 C 11.6 27.8 9.4 24.0 10.6 20.8 C 7.4 21.8 4.2 19.6 4.2 15.6 C 4.2 11.4 8.2 9.6 11.4 10.6 C 10.2 7.6 12.2 4.2 16 4.2 Z" fill="url(#ogMintG)"/>
            <path d="M 16 4.2 C 19.8 4.2 21.8 7.6 20.6 10.6 C 23.8 9.6 27.8 11.4 27.8 15.6 C 27.8 19.6 24.6 21.8 21.4 20.8 C 22.6 24.0 20.4 27.8 16 27.8 C 11.6 27.8 9.4 24.0 10.6 20.8 C 7.4 21.8 4.2 19.6 4.2 15.6 C 4.2 11.4 8.2 9.6 11.4 10.6 C 10.2 7.6 12.2 4.2 16 4.2 Z" fill="url(#ogMintS)"/>
            <path d="M 10.6 16.8 Q 12.6 13.7 14.6 16.8" stroke="#131211" stroke-width="1.95" stroke-linecap="round" fill="none"/>
            <path d="M 17.4 16.8 Q 19.4 13.7 21.4 16.8" stroke="#131211" stroke-width="1.95" stroke-linecap="round" fill="none"/>
          </svg>
          <div class="mate-meta">
            <span class="mate-name">리서치 요기</span>
            <span class="mate-role">백그라운드 비교표</span>
          </div>
        </div>

        <!-- Tangerine Bean: Shop Yogi -->
        <div class="mate mate-tangerine">
          <svg width="40" height="40" viewBox="0 0 32 32" fill="none">
            <defs>
              <linearGradient id="ogTanG" x1="15%" y1="10%" x2="85%" y2="92%">
                <stop offset="0%" stop-color="#fb923c"/>
                <stop offset="55%" stop-color="#f97316"/>
                <stop offset="100%" stop-color="#d45e0c"/>
              </linearGradient>
              <radialGradient id="ogTanS" cx="32%" cy="24%" r="54%">
                <stop offset="0%" stop-color="#ffffff" stop-opacity="0.30"/>
                <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
              </radialGradient>
            </defs>
            <path d="M 16.2 5.4 C 22.8 5.2 27.4 9.2 27.4 15.8 C 27.4 22.6 22.8 26.8 16.0 26.8 C 11.6 26.8 9.2 24.8 7.0 22.6 C 4.8 20.4 4.2 17.8 4.8 14.4 C 5.5 10.0 9.6 5.6 16.2 5.4 Z" fill="url(#ogTanG)"/>
            <path d="M 16.2 5.4 C 22.8 5.2 27.4 9.2 27.4 15.8 C 27.4 22.6 22.8 26.8 16.0 26.8 C 11.6 26.8 9.2 24.8 7.0 22.6 C 4.8 20.4 4.2 17.8 4.8 14.4 C 5.5 10.0 9.6 5.6 16.2 5.4 Z" fill="url(#ogTanS)"/>
            <rect x="11.5" y="13.6" width="2.2" height="4.4" rx="1.1" fill="#131211"/>
            <path d="M 17.4 16.1 Q 19.4 14.0 21.4 16.1" stroke="#131211" stroke-width="1.95" stroke-linecap="round" fill="none"/>
          </svg>
          <div class="mate-meta">
            <span class="mate-name">쇼핑 요기</span>
            <span class="mate-role">최저가 탐색</span>
          </div>
        </div>

        <!-- Center Hero Purple Frameless Cursor Yogi -->
        <div class="hero-yogi">
          <svg width="186" height="186" viewBox="0 0 32 32" fill="none">
            <defs>
              <linearGradient id="ogHeroG" x1="4.5" y1="4.5" x2="27.5" y2="27.5" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stop-color="#a885fa"/>
                <stop offset="52%" stop-color="#885cf5"/>
                <stop offset="100%" stop-color="#6c43cf"/>
              </linearGradient>
              <radialGradient id="ogHeroS" cx="9" cy="8" r="15" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stop-color="#ffffff" stop-opacity="0.34"/>
                <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
              </radialGradient>
            </defs>
            <path d="M 6.2 5.0 C 5.2 4.6 4.4 5.4 4.8 6.4 L 11.4 26.2 C 11.9 27.5 13.7 27.6 14.4 26.4 L 17.6 19.8 C 18.0 19.0 18.7 18.4 19.6 18.0 L 26.4 14.9 C 27.7 14.3 27.6 12.4 26.3 11.9 Z" fill="url(#ogHeroG)"/>
            <path d="M 6.2 5.0 C 5.2 4.6 4.4 5.4 4.8 6.4 L 11.4 26.2 C 11.9 27.5 13.7 27.6 14.4 26.4 L 17.6 19.8 C 18.0 19.0 18.7 18.4 19.6 18.0 L 26.4 14.9 C 27.7 14.3 27.6 12.4 26.3 11.9 Z" fill="url(#ogHeroS)"/>
            <g transform="translate(-0.7, 0.15)">
              <rect x="10.45" y="10.7" width="2.3" height="4.6" rx="1.15" fill="#ffffff"/>
              <rect x="14.65" y="10.7" width="2.3" height="4.6" rx="1.15" fill="#ffffff"/>
            </g>
          </svg>
          <div class="hero-shadow"></div>
        </div>

        <!-- Cobalt Squircle: Docs Yogi -->
        <div class="mate mate-cobalt">
          <svg width="40" height="40" viewBox="0 0 32 32" fill="none">
            <defs>
              <linearGradient id="ogCobG" x1="15%" y1="10%" x2="85%" y2="92%">
                <stop offset="0%" stop-color="#6096ff"/>
                <stop offset="55%" stop-color="#4080ff"/>
                <stop offset="100%" stop-color="#2c66d9"/>
              </linearGradient>
              <radialGradient id="ogCobS" cx="32%" cy="24%" r="54%">
                <stop offset="0%" stop-color="#ffffff" stop-opacity="0.30"/>
                <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
              </radialGradient>
            </defs>
            <rect x="4.4" y="4.4" width="23.2" height="23.2" rx="8.6" fill="url(#ogCobG)"/>
            <rect x="4.4" y="4.4" width="23.2" height="23.2" rx="8.6" fill="url(#ogCobS)"/>
            <rect x="11.0" y="13.7" width="2.3" height="4.6" rx="1.15" fill="#ffffff"/>
            <rect x="17.8" y="13.7" width="2.3" height="4.6" rx="1.15" fill="#ffffff"/>
          </svg>
          <div class="mate-meta">
            <span class="mate-name">정리 요기</span>
            <span class="mate-role">보고서 · .xlsx 생성</span>
          </div>
        </div>

        <div class="stage-footer">
          <span class="status-left"><i class="status-dot"></i>팀메이트 3명 작업 완료</span>
          <span class="status-url">yogi-yogi.vercel.app</span>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;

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
    await sleep(80);
  }
  throw new Error('Timed out waiting for DevToolsActivePort');
}

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yogi-og-'));
  const userDataDir = path.join(tmpDir, 'chrome-profile');
  fs.mkdirSync(userDataDir, { recursive: true });

  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(OG_HTML);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  const chrome = spawn(CHROME_BIN, [
    '--headless=new',
    `--user-data-dir=${userDataDir}`,
    '--remote-debugging-port=0',
    '--no-first-run',
    '--no-default-browser-check',
    '--hide-scrollbars',
    '--window-size=1200,630',
    'about:blank',
  ], { stdio: 'ignore' });

  let client = null;
  try {
    const cdpPort = await waitForDevToolsPort(userDataDir);
    const res = await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent(`http://127.0.0.1:${port}/`)}`, { method: 'PUT' });
    const target = await res.json();
    client = new CDPClient(target.webSocketDebuggerUrl);
    await client.connect();
    await client.send('Page.enable');
    await client.send('Emulation.setDeviceMetricsOverride', {
      width: 1200,
      height: 630,
      deviceScaleFactor: 2,
      mobile: false,
    });
    await sleep(600);

    const shot = await client.send('Page.captureScreenshot', {
      format: 'png',
      clip: { x: 0, y: 0, width: 1200, height: 630, scale: 1 },
    });
    const raw2xPath = path.join(tmpDir, 'og-2x.png');
    fs.writeFileSync(raw2xPath, Buffer.from(shot.data, 'base64'));

    // Supersample 2400x1260 -> exact 1200x630 Lanczos PNG for ultra-crisp edges & typography
    execFileSync(FFMPEG_BIN, [
      '-y',
      '-i', raw2xPath,
      '-vf', 'scale=1200:630:flags=lanczos',
      '-frames:v', '1',
      outPng,
    ], { stdio: 'pipe' });

    const kb = (fs.statSync(outPng).size / 1024).toFixed(1);
    console.log(`✓ Generated ${outPng} (1200x630, ${kb} KB)`);
  } finally {
    client?.close();
    chrome.kill('SIGTERM');
    await new Promise((r) => {
      const t = setTimeout(r, 1500);
      chrome.once('exit', () => { clearTimeout(t); r(); });
    });
    server.close();
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((err) => {
  console.error('OG generation failed:', err);
  process.exit(1);
});

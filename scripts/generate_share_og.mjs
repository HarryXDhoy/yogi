#!/usr/bin/env node
// Studio-grade 1200x630 OG / Share Card generator for Yogi v2.8.0 (Pickle Soft-3D Aesthetic).
// Renders crisp Korean typography + Apple-Messages chat preview + cute soft-3D Yogi friends
// in real headless Google Chrome via CDP and supersamples 2x -> 1200x630 PNG.

import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outPng = path.join(rootDir, 'landing/assets/share-yogi-v28.png');
const CHROME_BIN = process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const FFMPEG_BIN = process.env.FFMPEG_BIN || '/opt/homebrew/bin/ffmpeg';

const OG_HTML = `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<title>Yogi v2.8 OG Share Card</title>
<style>
  *, *::before, *::after { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 1200px;
    height: 630px;
    overflow: hidden;
    background: #fbfbf9;
    color: #1f1f23;
    font-family: -apple-system, BlinkMacSystemFont, 'Apple SD Gothic Neo', 'Pretendard Variable', 'Pretendard', 'Noto Sans KR', sans-serif;
    -webkit-font-smoothing: antialiased;
    word-break: keep-all;
  }

  .canvas {
    position: relative;
    width: 1200px;
    height: 630px;
    background:
      radial-gradient(620px 520px at 84% 28%, rgba(136, 92, 245, 0.20) 0%, rgba(136, 92, 245, 0.05) 48%, rgba(251, 251, 249, 0) 76%),
      radial-gradient(460px 400px at 70% 88%, rgba(77, 163, 255, 0.16) 0%, rgba(77, 163, 255, 0) 72%),
      radial-gradient(420px 360px at 14% 85%, rgba(77, 196, 142, 0.12) 0%, rgba(77, 196, 142, 0) 70%),
      radial-gradient(360px 320px at 56% 12%, rgba(255, 122, 107, 0.10) 0%, rgba(255, 122, 107, 0) 72%),
      #fbfbf9;
    display: grid;
    grid-template-columns: 1.06fr 0.94fr;
    align-items: center;
    padding: 48px 58px 48px 66px;
    gap: 38px;
  }

  /* Subtle soft dot texture */
  .canvas::before {
    content: '';
    position: absolute;
    inset: 0;
    background-image: radial-gradient(rgba(31, 31, 35, 0.055) 1px, transparent 1px);
    background-size: 26px 26px;
    mask-image: radial-gradient(ellipse 90% 88% at 55% 50%, #000 20%, transparent 86%);
    -webkit-mask-image: radial-gradient(ellipse 90% 88% at 55% 50%, #000 20%, transparent 86%);
    pointer-events: none;
  }

  .left {
    position: relative;
    z-index: 2;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 18px;
  }

  .kicker {
    display: inline-flex;
    align-items: center;
    gap: 9px;
    padding: 7px 16px;
    border-radius: 9999px;
    background: rgba(255, 255, 255, 0.84);
    border: 1px solid rgba(31, 31, 35, 0.08);
    box-shadow: 0 6px 18px -6px rgba(31, 31, 35, 0.10), inset 0 1px 0 rgba(255, 255, 255, 0.95);
    font-size: 13px;
    font-weight: 700;
    letter-spacing: 0.07em;
    color: #5b5b66;
    text-transform: uppercase;
  }
  .kicker-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #885cf5;
    box-shadow: 0 0 10px rgba(136, 92, 245, 0.6);
  }

  .brand-row {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-top: 2px;
  }
  .brand-name {
    font-size: 38px;
    font-weight: 800;
    letter-spacing: -0.04em;
    color: #1f1f23;
    line-height: 1;
  }
  .brand-en {
    font-size: 21px;
    font-weight: 650;
    color: #7c7c88;
    letter-spacing: -0.02em;
    padding-top: 5px;
  }

  h1 {
    margin: 2px 0 0;
    font-size: 52px;
    font-weight: 820;
    line-height: 1.15;
    letter-spacing: -0.045em;
    color: #1f1f23;
  }
  .hl {
    background: linear-gradient(96deg, #6e41e2 0%, #885cf5 55%, #4da3ff 100%);
    -webkit-background-clip: text;
    -webkit-text-fill-color: transparent;
  }

  .sub {
    margin: 0;
    font-size: 20px;
    line-height: 1.5;
    color: #5e5e69;
    font-weight: 550;
    letter-spacing: -0.02em;
    max-width: 530px;
  }

  .pill-row {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    margin-top: 6px;
  }
  .pill {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 9px 16px;
    border-radius: 9999px;
    background: rgba(255, 255, 255, 0.86);
    border: 1px solid rgba(31, 31, 35, 0.08);
    box-shadow: 0 8px 20px -8px rgba(31, 31, 35, 0.12), inset 0 1px 0 rgba(255, 255, 255, 0.96);
    font-size: 14.5px;
    font-weight: 650;
    color: #2c2c34;
    letter-spacing: -0.015em;
  }
  .pill i {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    display: block;
  }

  /* Right Visual Showcase: Pickle Apple-Messages Frosted Card */
  .right {
    position: relative;
    z-index: 2;
    height: 510px;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .pickle-card {
    position: relative;
    width: 488px;
    height: 492px;
    border-radius: 32px;
    background: rgba(255, 255, 255, 0.82);
    border: 1px solid rgba(255, 255, 255, 0.95);
    box-shadow:
      0 28px 64px -18px rgba(45, 36, 92, 0.18),
      0 8px 20px -6px rgba(31, 31, 35, 0.06),
      inset 0 2px 0 rgba(255, 255, 255, 0.98);
    padding: 22px 24px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    overflow: hidden;
  }

  /* Contact header */
  .chat-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-bottom: 14px;
    border-bottom: 1px solid rgba(31, 31, 35, 0.07);
  }
  .chat-contact {
    display: flex;
    align-items: center;
    gap: 11px;
  }
  .avatar-wrap {
    position: relative;
    width: 44px;
    height: 44px;
    border-radius: 15px;
    background: linear-gradient(145deg, #f3efff, #e8e1ff);
    display: grid;
    place-items: center;
    box-shadow: 0 6px 14px -4px rgba(136, 92, 245, 0.25), inset 0 1px 0 #ffffff;
  }
  .live-dot {
    position: absolute;
    right: -2px;
    bottom: -2px;
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: #34c759;
    border: 2.5px solid #ffffff;
  }
  .contact-meta {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .contact-name {
    font-size: 16px;
    font-weight: 750;
    color: #1f1f23;
    letter-spacing: -0.02em;
  }
  .contact-sub {
    font-size: 12.5px;
    font-weight: 600;
    color: #34c759;
  }
  .island-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 6px 12px;
    border-radius: 999px;
    background: rgba(242, 241, 237, 0.92);
    border: 1px solid rgba(31, 31, 35, 0.06);
    font-size: 12px;
    font-weight: 650;
    color: #5b5b66;
  }
  .island-pill i {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: #885cf5;
  }

  /* Apple Messages bubbles */
  .chat-body {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 13px;
    padding: 12px 0;
  }
  .msg-row {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .msg-row.user { align-items: flex-end; }
  .msg-row.yogi { align-items: flex-start; }

  .att-pill {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 6px 12px;
    border-radius: 999px;
    background: rgba(136, 92, 245, 0.12);
    border: 1px solid rgba(136, 92, 245, 0.22);
    font-size: 12.5px;
    font-weight: 650;
    color: #6236d6;
  }
  .att-badge {
    padding: 2px 6px;
    border-radius: 6px;
    background: #885cf5;
    color: #ffffff;
    font-size: 10.5px;
    font-weight: 800;
  }

  .bubble-user {
    max-width: 84%;
    padding: 12px 16px;
    border-radius: 20px 20px 6px 20px;
    background: linear-gradient(135deg, #9870fa 0%, #7d4ee6 100%);
    color: #ffffff;
    font-size: 15px;
    font-weight: 600;
    line-height: 1.45;
    box-shadow: 0 10px 22px -8px rgba(125, 78, 230, 0.48), inset 0 1px 0 rgba(255, 255, 255, 0.30);
  }

  .bubble-yogi {
    max-width: 90%;
    padding: 13px 16px;
    border-radius: 20px 20px 20px 6px;
    background: rgba(242, 241, 246, 0.94);
    border: 1px solid rgba(31, 31, 35, 0.06);
    color: #1f1f23;
    font-size: 14.5px;
    font-weight: 600;
    line-height: 1.48;
    box-shadow: 0 8px 20px -10px rgba(31, 31, 35, 0.10), inset 0 1px 0 rgba(255, 255, 255, 0.9);
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .mini-deliverable {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 9px 12px;
    border-radius: 14px;
    background: #ffffff;
    border: 1px solid rgba(31, 31, 35, 0.07);
    box-shadow: 0 4px 12px -4px rgba(31, 31, 35, 0.08);
  }
  .deliv-left {
    display: flex;
    align-items: center;
    gap: 9px;
    font-size: 13px;
    font-weight: 700;
    color: #1f1f23;
  }
  .deliv-tag {
    padding: 3px 8px;
    border-radius: 8px;
    background: rgba(52, 199, 89, 0.15);
    color: #15803d;
    font-size: 11.5px;
    font-weight: 750;
  }

  /* Confetti sprinkles inside chat stage */
  .spark {
    position: absolute;
    border-radius: 3px;
    opacity: 0.9;
  }

  /* Cute 5 Yogi Friends footer strip inside card */
  .friends-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px 14px 10px;
    border-radius: 20px;
    background: rgba(247, 246, 242, 0.88);
    border: 1px solid rgba(31, 31, 35, 0.06);
  }
  .friends-row {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .friends-url {
    font-size: 12.5px;
    font-weight: 700;
    color: #6e6e7a;
    letter-spacing: -0.01em;
  }
</style>
</head>
<body>
  <div class="canvas">
    <div class="left">
      <div class="kicker">
        <span class="kicker-dot"></span>
        <span>YOGI V2.8 · CHROME AI FRIEND</span>
      </div>

      <div class="brand-row">
        <svg width="46" height="46" viewBox="0 0 32 32" fill="none">
          <defs>
            <linearGradient id="ogV28Body" x1="5" y1="4.5" x2="26.5" y2="27.5" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stop-color="#C8B6FF"/>
              <stop offset="40%" stop-color="#966BF8"/>
              <stop offset="100%" stop-color="#6439D4"/>
            </linearGradient>
            <radialGradient id="ogV28Sheen" cx="10" cy="8" r="14" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stop-color="#ffffff" stop-opacity="0.52"/>
              <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
            </radialGradient>
          </defs>
          <path d="M 6.2 5.0 C 5.2 4.6 4.4 5.4 4.8 6.4 L 11.4 26.2 C 11.9 27.5 13.7 27.6 14.4 26.4 L 17.6 19.8 C 18.0 19.0 18.7 18.4 19.6 18.0 L 26.4 14.9 C 27.7 14.3 27.6 12.4 26.3 11.9 Z" fill="url(#ogV28Body)"/>
          <path d="M 6.2 5.0 C 5.2 4.6 4.4 5.4 4.8 6.4 L 11.4 26.2 C 11.9 27.5 13.7 27.6 14.4 26.4 L 17.6 19.8 C 18.0 19.0 18.7 18.4 19.6 18.0 L 26.4 14.9 C 27.7 14.3 27.6 12.4 26.3 11.9 Z" fill="url(#ogV28Sheen)"/>
          <rect x="10.35" y="10.55" width="2.5" height="4.85" rx="1.25" fill="#ffffff"/>
          <rect x="14.7" y="10.55" width="2.5" height="4.85" rx="1.25" fill="#ffffff"/>
        </svg>
        <span class="brand-name">요기</span>
        <span class="brand-en">Yogi</span>
      </div>

      <h1>크롬에서 해야 할 모든 것,<br><span class="hl">요기에게 말만 하세요.</span></h1>

      <p class="sub">공부·과제·자료 조사·문서 작성까지, 크롬 안에서 요기가 직접 찾아보고 깔끔하게 끝내드려요.</p>

      <div class="pill-row">
        <span class="pill"><i style="background:#885cf5"></i>공부 · 그래프 작도</span>
        <span class="pill"><i style="background:#4da3ff"></i>문서 작성 · 파일 첨부</span>
        <span class="pill"><i style="background:#34c759"></i>7일 무료 Pro 체험</span>
      </div>
    </div>

    <div class="right">
      <div class="pickle-card">
        <div class="chat-head">
          <div class="chat-contact">
            <div class="avatar-wrap">
              <svg width="28" height="28" viewBox="0 0 32 32" fill="none">
                <path d="M 6.2 5.0 C 5.2 4.6 4.4 5.4 4.8 6.4 L 11.4 26.2 C 11.9 27.5 13.7 27.6 14.4 26.4 L 17.6 19.8 C 18.0 19.0 18.7 18.4 19.6 18.0 L 26.4 14.9 C 27.7 14.3 27.6 12.4 26.3 11.9 Z" fill="url(#ogV28Body)"/>
                <rect x="10.35" y="10.55" width="2.5" height="4.85" rx="1.25" fill="#ffffff"/>
                <rect x="14.7" y="10.55" width="2.5" height="4.85" rx="1.25" fill="#ffffff"/>
              </svg>
              <span class="live-dot"></span>
            </div>
            <div class="contact-meta">
              <span class="contact-name">요기 · Yogi</span>
              <span class="contact-sub">방금 완료됨</span>
            </div>
          </div>
          <span class="island-pill"><i></i>Chrome 친구</span>
        </div>

        <div class="chat-body">
          <!-- Subtle chat-only confetti sparkles -->
          <span class="spark" style="left:16px;top:6px;width:8px;height:5px;background:#885cf5;transform:rotate(24deg)"></span>
          <span class="spark" style="right:28px;top:14px;width:7px;height:7px;border-radius:50%;background:#4da3ff"></span>
          <span class="spark" style="right:14px;bottom:22px;width:9px;height:5px;background:#34c759;transform:rotate(-20deg)"></span>
          <span class="spark" style="left:46%;top:2px;width:6px;height:6px;background:#ff7a6b;transform:rotate(40deg)"></span>

          <div class="msg-row user">
            <span class="att-pill"><span class="att-badge">PDF</span>lecture-week4.pdf</span>
            <div class="bubble-user">강의자료 요약하고 그래프 도함수까지 그려서 과제 초안 완성해줘!</div>
          </div>

          <div class="msg-row yogi">
            <div class="bubble-yogi">
              <span>핵심 개념 요약이랑 도함수 곡선 작도, 그리고 Google Docs 초안까지 끝냈어요!</span>
              <div class="mini-deliverable">
                <span class="deliv-left">📄 week4_과제_초안.docx</span>
                <span class="deliv-tag">완료 ✓</span>
              </div>
            </div>
          </div>
        </div>

        <div class="friends-bar">
          <div class="friends-row">
            <!-- 1. Lavender Cursor -->
            <svg width="34" height="34" viewBox="0 0 32 32" fill="none">
              <path d="M 6.2 5.0 C 5.2 4.6 4.4 5.4 4.8 6.4 L 11.4 26.2 C 11.9 27.5 13.7 27.6 14.4 26.4 L 17.6 19.8 C 18.0 19.0 18.7 18.4 19.6 18.0 L 26.4 14.9 C 27.7 14.3 27.6 12.4 26.3 11.9 Z" fill="url(#ogV28Body)"/>
              <rect x="10.45" y="10.7" width="2.3" height="4.6" rx="1.15" fill="#ffffff"/>
              <rect x="14.65" y="10.7" width="2.3" height="4.6" rx="1.15" fill="#ffffff"/>
            </svg>
            <!-- 2. Sky-Blue Orb -->
            <svg width="32" height="32" viewBox="0 0 32 32" fill="none">
              <defs><linearGradient id="ogSky" x1="4" y1="4" x2="28" y2="28"><stop offset="0%" stop-color="#8CE0FF"/><stop offset="100%" stop-color="#4DA3FF"/></linearGradient></defs>
              <circle cx="16" cy="16" r="12" fill="url(#ogSky)"/>
              <rect x="11.4" y="13.4" width="2.4" height="4.8" rx="1.2" fill="#1f1f23"/>
              <rect x="18.2" y="13.4" width="2.4" height="4.8" rx="1.2" fill="#1f1f23"/>
            </svg>
            <!-- 3. Mint Clover -->
            <svg width="32" height="32" viewBox="0 0 32 32" fill="none">
              <defs><linearGradient id="ogMint" x1="4" y1="4" x2="28" y2="28"><stop offset="0%" stop-color="#A8E6CF"/><stop offset="100%" stop-color="#4DC48E"/></linearGradient></defs>
              <path d="M16 4C20 4 22.5 6.8 22.5 9.8C25.5 9.8 28 12.2 28 16C28 19.8 25.5 22.2 22.5 22.2C22.5 25.2 20 28 16 28C12 28 9.5 25.2 9.5 22.2C6.5 22.2 4 19.8 4 16C4 12.2 6.5 9.8 9.5 9.8C9.5 6.8 12 4 16 4Z" fill="url(#ogMint)"/>
              <path d="M 10.6 16.5 Q 12.6 13.7 14.6 16.5" stroke="#1f1f23" stroke-width="1.9" stroke-linecap="round" fill="none"/>
              <path d="M 17.4 16.5 Q 19.4 13.7 21.4 16.5" stroke="#1f1f23" stroke-width="1.9" stroke-linecap="round" fill="none"/>
            </svg>
            <!-- 4. Coral Squircle -->
            <svg width="32" height="32" viewBox="0 0 32 32" fill="none">
              <defs><linearGradient id="ogCoral" x1="4" y1="4" x2="28" y2="28"><stop offset="0%" stop-color="#FFB899"/><stop offset="100%" stop-color="#FF7A6B"/></linearGradient></defs>
              <rect x="4.5" y="4.5" width="23" height="23" rx="8.5" fill="url(#ogCoral)"/>
              <rect x="11.4" y="13.5" width="2.3" height="4.6" rx="1.15" fill="#1f1f23"/>
              <rect x="18.3" y="13.5" width="2.3" height="4.6" rx="1.15" fill="#1f1f23"/>
            </svg>
            <!-- 5. Butter Dome -->
            <svg width="32" height="32" viewBox="0 0 32 32" fill="none">
              <defs><linearGradient id="ogButter" x1="4" y1="4" x2="28" y2="28"><stop offset="0%" stop-color="#FFE89E"/><stop offset="100%" stop-color="#F5B841"/></linearGradient></defs>
              <path d="M5 18C5 10.2 9.8 5 16 5C22.2 5 27 10.2 27 18V23.5C27 25.4 25.4 27 23.5 27H8.5C6.6 27 5 25.4 5 23.5V18Z" fill="url(#ogButter)"/>
              <rect x="11.5" y="13.6" width="2.4" height="4.8" rx="1.2" fill="#1f1f23"/>
              <rect x="18.1" y="13.6" width="2.4" height="4.8" rx="1.2" fill="#1f1f23"/>
            </svg>
          </div>
          <span class="friends-url">yogi-yogi.vercel.app</span>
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
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yogi-og-v28-'));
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

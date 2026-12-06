#!/usr/bin/env node
// Sculpted Soft-3D Pickle / GPT Dots Yogi Brand Icon Generator (v2.8.0)
// Renders crisp RGBA PNGs via headless Chrome + Lanczos supersampling:
//   - extension/icons/icon-16.png
//   - extension/icons/icon-32.png
//   - extension/icons/icon-48.png
//   - extension/icons/icon-128.png
//   - landing/assets/logo.png (128x128)

import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const CHROME_BIN = process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const FFMPEG_BIN = process.env.FFMPEG_BIN || '/opt/homebrew/bin/ffmpeg';

const TARGETS = [
  { outPath: path.join(rootDir, 'extension/icons/icon-16.png'), size: 16, mode: 'compact' },
  { outPath: path.join(rootDir, 'extension/icons/icon-32.png'), size: 32, mode: 'compact' },
  { outPath: path.join(rootDir, 'extension/icons/icon-48.png'), size: 48, mode: 'standard' },
  { outPath: path.join(rootDir, 'extension/icons/icon-128.png'), size: 128, mode: 'standard' },
  { outPath: path.join(rootDir, 'landing/assets/logo.png'), size: 128, mode: 'standard' },
];

function buildIconHtml(mode) {
  const isCompact = mode === 'compact';
  // At 16px and 32px, tighter padding, zero fuzzy outer shadow, and separated eyes keep toolbar icons razor-crisp.
  const pad = isCompact ? 8 : 22;
  const eyeW = isCompact ? 2.45 : 2.5;
  const eyeH = isCompact ? 5.0 : 4.85;
  const eyeRx = isCompact ? 1.22 : 1.25;
  const eyeLx = isCompact ? 9.55 : 10.35;
  const eyeRxPos = isCompact ? 14.95 : 14.7;
  const eyeY = isCompact ? 10.3 : 10.55;

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 512px;
    height: 512px;
    background: transparent;
    overflow: hidden;
    display: grid;
    place-items: center;
  }
  .wrap {
    position: relative;
    width: 512px;
    height: 512px;
    padding: ${pad}px;
    display: grid;
    place-items: center;
    background: transparent;
  }
  svg {
    width: 100%;
    height: 100%;
    display: block;
    overflow: visible;
    ${isCompact ? '' : 'filter: drop-shadow(0 14px 26px rgba(92, 56, 198, 0.28));'}
  }
</style>
</head>
<body>
  <div class="wrap">
    <svg viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <!-- Pillowy Pickle soft-3D lavender-to-violet gradient -->
        <linearGradient id="pkBodyGrad" x1="5.2" y1="4.5" x2="26.5" y2="27.5" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#C8B6FF"/>
          <stop offset="36%" stop-color="#966BF8"/>
          <stop offset="76%" stop-color="#7B4CE8"/>
          <stop offset="100%" stop-color="#5B30C4"/>
        </linearGradient>

        <!-- Soft 3D top-left specular cushion sheen -->
        <radialGradient id="pkTopSheen" cx="10.0" cy="8.0" r="14.0" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.56"/>
          <stop offset="48%" stop-color="#FFFFFF" stop-opacity="0.14"/>
          <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0"/>
        </radialGradient>

        <!-- Warm bottom-right bounce light for 3D roundness -->
        <radialGradient id="pkBounce" cx="22.0" cy="22.0" r="12.5" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#E5DBFF" stop-opacity="0.32"/>
          <stop offset="100%" stop-color="#E5DBFF" stop-opacity="0"/>
        </radialGradient>

        <!-- Subtle soft-3D ambient base shadow -->
        <radialGradient id="pkFloorShadow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="#3B1D8A" stop-opacity="0.28"/>
          <stop offset="100%" stop-color="#3B1D8A" stop-opacity="0"/>
        </radialGradient>
      </defs>

      ${isCompact ? '' : '<ellipse cx="14.5" cy="28.4" rx="6.8" ry="1.6" fill="url(#pkFloorShadow)"/>'}

      <!-- Sculpted soft-3D Yogi cursor silhouette -->
      <path d="M 6.2 5.0 C 5.2 4.6 4.4 5.4 4.8 6.4 L 11.4 26.2 C 11.9 27.5 13.7 27.6 14.4 26.4 L 17.6 19.8 C 18.0 19.0 18.7 18.4 19.6 18.0 L 26.4 14.9 C 27.7 14.3 27.6 12.4 26.3 11.9 Z" fill="url(#pkBodyGrad)"/>
      <path d="M 6.2 5.0 C 5.2 4.6 4.4 5.4 4.8 6.4 L 11.4 26.2 C 11.9 27.5 13.7 27.6 14.4 26.4 L 17.6 19.8 C 18.0 19.0 18.7 18.4 19.6 18.0 L 26.4 14.9 C 27.7 14.3 27.6 12.4 26.3 11.9 Z" fill="url(#pkTopSheen)"/>
      <path d="M 6.2 5.0 C 5.2 4.6 4.4 5.4 4.8 6.4 L 11.4 26.2 C 11.9 27.5 13.7 27.6 14.4 26.4 L 17.6 19.8 C 18.0 19.0 18.7 18.4 19.6 18.0 L 26.4 14.9 C 27.7 14.3 27.6 12.4 26.3 11.9 Z" fill="url(#pkBounce)"/>

      <!-- Glossy rim highlight -->
      <path d="M 6.2 5.0 C 5.2 4.6 4.4 5.4 4.8 6.4 L 11.4 26.2 C 11.9 27.5 13.7 27.6 14.4 26.4 L 17.6 19.8 C 18.0 19.0 18.7 18.4 19.6 18.0 L 26.4 14.9 C 27.7 14.3 27.6 12.4 26.3 11.9 Z" stroke="rgba(255,255,255,${isCompact ? '0.52' : '0.45'})" stroke-width="${isCompact ? 0.85 : 0.45}"/>

      ${isCompact ? '' : `
      <!-- Soft rosy cheeks -->
      <ellipse cx="9.7" cy="16.4" rx="1.4" ry="0.78" fill="#FFB8DA" opacity="0.46"/>
      <ellipse cx="17.0" cy="15.9" rx="1.3" ry="0.74" fill="#FFB8DA" opacity="0.42"/>
      `}

      <!-- Bright crisp friendly eyes -->
      <rect x="${eyeLx}" y="${eyeY}" width="${eyeW}" height="${eyeH}" rx="${eyeRx}" fill="#FFFFFF"/>
      <rect x="${eyeRxPos}" y="${eyeY}" width="${eyeW}" height="${eyeH}" rx="${eyeRx}" fill="#FFFFFF"/>
    </svg>
  </div>
</body>
</html>`;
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
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yogi-brand-'));
  const userDataDir = path.join(tmpDir, 'chrome-profile');
  fs.mkdirSync(userDataDir, { recursive: true });

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const mode = url.searchParams.get('mode') === 'compact' ? 'compact' : 'standard';
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(buildIconHtml(mode));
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
    '--window-size=512,512',
    'about:blank',
  ], { stdio: 'ignore' });

  let client = null;
  try {
    const cdpPort = await waitForDevToolsPort(userDataDir);
    const res = await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURIComponent('about:blank')}`, { method: 'PUT' });
    const target = await res.json();
    client = new CDPClient(target.webSocketDebuggerUrl);
    await client.connect();
    await client.send('Page.enable');
    await client.send('Emulation.setDefaultBackgroundColorOverride', {
      color: { r: 0, g: 0, b: 0, a: 0 },
    });
    await client.send('Emulation.setDeviceMetricsOverride', {
      width: 512,
      height: 512,
      deviceScaleFactor: 2,
      mobile: false,
    });

    const masterPaths = {};
    for (const mode of ['compact', 'standard']) {
      await client.send('Page.navigate', { url: `http://127.0.0.1:${port}/?mode=${mode}` });
      await sleep(250);
      const shot = await client.send('Page.captureScreenshot', {
        format: 'png',
        omitBackground: true,
        clip: { x: 0, y: 0, width: 512, height: 512, scale: 1 },
      });
      const masterPath = path.join(tmpDir, `master-${mode}-1024.png`);
      fs.writeFileSync(masterPath, Buffer.from(shot.data, 'base64'));
      masterPaths[mode] = masterPath;
    }

    for (const targetSpec of TARGETS) {
      fs.mkdirSync(path.dirname(targetSpec.outPath), { recursive: true });
      const srcMaster = masterPaths[targetSpec.mode];
      const scaleFlag = targetSpec.size <= 32 ? 'area' : 'lanczos';
      execFileSync(FFMPEG_BIN, [
        '-y',
        '-i', srcMaster,
        '-vf', `format=rgba,premultiply=inplace=1,scale=${targetSpec.size}:${targetSpec.size}:flags=${scaleFlag},unpremultiply=inplace=1,format=rgba`,
        '-frames:v', '1',
        targetSpec.outPath,
      ], { stdio: 'pipe' });

      const buf = fs.readFileSync(targetSpec.outPath);
      const sig = buf.subarray(0, 8).toString('hex');
      const w = buf.readUInt32BE(16);
      const h = buf.readUInt32BE(20);
      const colorType = buf.readUInt8(25);
      if (sig !== '89504e470d0a1a0a' || w !== targetSpec.size || h !== targetSpec.size || colorType !== 6) {
        throw new Error(`Invalid RGBA PNG output at ${targetSpec.outPath}: ${w}x${h}, colorType=${colorType}`);
      }
      console.log(`✓ Generated ${path.relative(rootDir, targetSpec.outPath)} (${w}x${h}, RGBA, ${buf.length} bytes)`);
    }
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
  console.error('Brand asset generation failed:', err);
  process.exit(1);
});

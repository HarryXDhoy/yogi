import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../..');

test('landing page uses grok.com/product/bot dark-first warm obsidian & light ivory tokens, interactive stage, 8-pet parade, 6-shape studio, and embeds real E2E video', () => {
  const assetsDir = path.join(rootDir, 'landing/assets');
  const assets = fs.readdirSync(assetsDir);
  for (const forbidden of ['step-type.png', 'step-results.png', 'step-article.png', 'approval-menu.png']) {
    assert.ok(!assets.includes(forbidden), `Forbidden real-site screenshot still exists: ${forbidden}`);
  }
  assert.ok(assets.includes('logo.png'));
  assert.ok(assets.includes('share-yogi-cursor-v1.png'));
  assert.ok(assets.includes('yogi-e2e-demo.mp4'));
  assert.ok(assets.includes('yogi-e2e-demo-poster.png'));

  // Required preserved static files
  for (const keepFile of ['googlebf1fa18a6962d850.html', 'privacy.html', 'vercel.json', 'analytics.js', 'language.js', 'english.js']) {
    assert.ok(fs.existsSync(path.join(rootDir, 'landing', keepFile)), `Missing required landing file: ${keepFile}`);
  }

  const html = fs.readFileSync(path.join(rootDir, 'landing/index.html'), 'utf8');
  assert.doesNotMatch(html, /step-type\.png|step-results\.png|step-article\.png|approval-menu\.png/);
  assert.doesNotMatch(html, /--mint:|--coral:|--t-violet:|--t-mint:|--t-peach:|--t-yellow:|--t-blue:/);
  assert.doesNotMatch(html, /위키백과/);
  assert.doesNotMatch(html, /예약 루틴/);
  assert.doesNotMatch(html, /108,900|218,900|\$79\.99|\$159\.99/, 'Old 1-month-free annual prices must be replaced with 2-months-free');

  // Dark-first warm obsidian palette + light warm-ivory theme toggle
  assert.match(html, /<html[^>]*data-theme="dark"/);
  assert.match(html, /--bg:\s*#131211/);
  assert.match(html, /--surface:\s*#1b1a18/);
  assert.match(html, /--stage:\s*#201f1d/);
  assert.match(html, /--border:\s*#2b2927/);
  assert.match(html, /--yogi:\s*#885cf5/);
  assert.match(html, /\[data-theme="light"\]/);
  assert.match(html, /--ink:\s*#0a0a0a/);

  // Scroll choreography, interactive baby-yogi-bot stage tabs, 8-pet parade, 6-shape studio & real video
  assert.match(html, /id="scrollProgress"/);
  assert.match(html, /data-reveal/);
  assert.match(html, /리서치 요기/);
  assert.match(html, /캔버스 요기/);
  assert.match(html, /멀티탭 요기/);
  assert.match(html, /음성 요기/);
  assert.match(html, /Work with Yogi like a teammate/);
  assert.match(html, /assets\/yogi-e2e-demo\.mp4/);
  assert.match(html, /assets\/yogi-e2e-demo-poster\.png/);
  assert.match(html, /id="landingCharPreview"/);
  assert.match(html, /encyclopedia\.example/);
  for (const shape of ['cursor', 'orb', 'clover', 'bean', 'squircle', 'dome']) {
    assert.match(html, new RegExp(`data-l-shape="${shape}"`), `Landing studio missing shape: ${shape}`);
  }

  // v2.2 Dual KRW / USD Free / Pro / Max pricing parity with 2-months-free annual discount
  assert.match(html, /0원/);
  assert.match(html, /월 10건/);
  assert.match(html, /9,900/);
  assert.match(html, /99,000/);
  assert.match(html, /118,800/);
  assert.match(html, /19,900/);
  assert.match(html, /199,000/);
  assert.match(html, /238,800/);
  assert.match(html, /\$7\.99/);
  assert.match(html, /\$79\.90/);
  assert.match(html, /\$95\.88/);
  assert.match(html, /\$15\.99/);
  assert.match(html, /\$159\.90/);
  assert.match(html, /\$191\.88/);
  assert.match(html, /8,900 크레딧/);
  assert.match(html, /주간 2,225 크레딧/);
  assert.match(html, /18,900 크레딧/);
  assert.match(html, /주간 4,725 크레딧/);
  assert.match(html, /추가 크레딧 팩/);
  assert.doesNotMatch(html, /8,900원|18,900원|AI 예산/, 'Landing pricing must not expose raw won AI budget strings');
  assert.match(html, /2개월 무료/);

  // v2.3 unified frameless Grok-Bot cursor brand SVG & trimmed clutter assertions
  assert.match(html, /M 6\.2 5\.0 C 5\.2 4\.6 4\.4 5\.4 4\.8 6\.4 L 11\.4 26\.2/);
  assert.doesNotMatch(html, /class="hero-note"/);
  assert.doesNotMatch(html, /class="check-list"/);
  assert.doesNotMatch(html, /class="case-pet-bubble"/);
  assert.doesNotMatch(html, /class="price-sub"/);
  assert.doesNotMatch(html, /class="price-note"/);
  assert.doesNotMatch(html, /HD 1280×720/);

  // v2.4 Polar checkout success banner, gaze glasses, promo caption, and fresh media assets
  assert.match(html, /id="checkoutSuccessBanner"/);
  assert.match(html, /data-yogi-gaze/);
  assert.match(html, /요기 프로모 필름/);

  const mp4Stat = fs.statSync(path.join(assetsDir, 'yogi-e2e-demo.mp4'));
  assert.ok(mp4Stat.size > 100_000 && mp4Stat.size < 2_500_000, `Promo MP4 size out of bounds: ${mp4Stat.size}`);
  const mp4Head = fs.readFileSync(path.join(assetsDir, 'yogi-e2e-demo.mp4')).subarray(0, 16).toString('latin1');
  assert.match(mp4Head, /ftyp/, 'Promo MP4 must start with valid ISO BMFF ftyp atom');

  const ogBuf = fs.readFileSync(path.join(assetsDir, 'share-yogi-cursor-v1.png'));
  assert.equal(ogBuf.readUInt32BE(16), 1200, 'OG share image width must be 1200px');
  assert.equal(ogBuf.readUInt32BE(20), 630, 'OG share image height must be 630px');
  const posterBuf = fs.readFileSync(path.join(assetsDir, 'yogi-e2e-demo-poster.png'));
  assert.equal(posterBuf.readUInt32BE(16), 1280, 'Promo poster width must be 1280px');
  assert.equal(posterBuf.readUInt32BE(20), 720, 'Promo poster height must be 720px');
});

test('landing/english.js has zero Wikipedia or routine strings and translates v2.2 2-months-free KRW/USD pricing', () => {
  const enJs = fs.readFileSync(path.join(rootDir, 'landing/english.js'), 'utf8');
  assert.doesNotMatch(enJs, /Wikipedia|위키백과|schedule routines|예약 루틴/i);
  assert.doesNotMatch(enJs, /108,900|218,900|\$79\.99|\$159\.99/);
  assert.match(enJs, /\$7\.99/);
  assert.match(enJs, /\$79\.90/);
  assert.match(enJs, /99,000/);
  assert.match(enJs, /\$15\.99/);
  assert.match(enJs, /\$159\.90/);
  assert.match(enJs, /199,000/);
  assert.match(enJs, /8,900 monthly credits \(2,225\/week\)/);
  assert.match(enJs, /18,900 monthly credits \(4,725\/week\)/);
  assert.match(enJs, /Extra Credit Packs:/);
  assert.doesNotMatch(enJs, /8,900원|18,900원|AI 예산|monthly AI budget|AI budgets/i);
  assert.match(enJs, /2 months free/i);
});

test('unused legacy .github/yogi-landing duplicate does not exist', () => {
  assert.equal(fs.existsSync(path.join(rootDir, '.github/yogi-landing')), false);
});

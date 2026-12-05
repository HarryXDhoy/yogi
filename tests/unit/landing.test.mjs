import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../..');

test('landing page has zero real third-party website screenshots and uses mock encyclopedia in Scene 1', () => {
  const assetsDir = path.join(rootDir, 'landing/assets');
  const assets = fs.readdirSync(assetsDir);
  for (const forbidden of ['step-type.png', 'step-results.png', 'step-article.png', 'approval-menu.png']) {
    assert.ok(!assets.includes(forbidden), `Forbidden real-site screenshot still exists: ${forbidden}`);
  }
  assert.ok(assets.includes('logo.png'));
  assert.ok(assets.includes('share-yogi-cursor-v1.png'));

  const html = fs.readFileSync(path.join(rootDir, 'landing/index.html'), 'utf8');
  assert.doesNotMatch(html, /step-type\.png|step-results\.png|step-article\.png|approval-menu\.png/);
  assert.doesNotMatch(html, /위키백과/);
  assert.doesNotMatch(html, /예약 루틴/);
  assert.match(html, /encyclopedia\.example/);
  assert.match(html, /모두의 백과/);
  assert.match(html, /이해를 돕기 위한 예시 화면입니다\./);
  // Preserved pricing parity on landing page
  assert.match(html, /0원 · 월 10건/);
  assert.match(html, /월 4,900원 · 연 53,900원/);
  assert.match(html, /AI 예산 4,500원/);
});

test('landing/english.js has zero Wikipedia or routine strings and translates updated pricing', () => {
  const enJs = fs.readFileSync(path.join(rootDir, 'landing/english.js'), 'utf8');
  assert.doesNotMatch(enJs, /Wikipedia|위키백과|schedule routines|예약 루틴/i);
  assert.match(enJs, /KRW 0 · 10 tasks\/mo/);
  assert.match(enJs, /KRW 4,900\/mo · KRW 53,900\/yr/);
  assert.match(enJs, /KRW 4,500 monthly AI budget/);
});

test('unused legacy .github/yogi-landing duplicate does not exist', () => {
  assert.equal(fs.existsSync(path.join(rootDir, '.github/yogi-landing')), false);
});

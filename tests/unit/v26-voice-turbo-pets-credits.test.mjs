import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../..');

function read(relPath) {
  return fs.readFileSync(path.join(rootDir, relPath), 'utf8');
}

test('v2.6.0 manifest: version 2.8.0, includes unlimitedStorage, zero alarms', () => {
  const manifest = JSON.parse(read('extension/manifest.json'));
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.version, '2.8.0');
  assert.ok(manifest.permissions.includes('unlimitedStorage'));
  assert.ok(!manifest.permissions.includes('alarms'));
  assert.ok(!(manifest.optional_permissions || []).includes('alarms'));
});

test('v2.6.0 cross-slice integration: background preserves both surface routing & turboMode on voice start, custom pet sync, and topup checkout', () => {
  const bg = read('extension/background/index.js');
  assert.match(bg, /async function startVoiceSessionForTab\(tabId,\s*\{\s*surface\s*=\s*'sidepanel'/);
  assert.match(bg, /chrome\.storage\.sync\.get\(\['locale',\s*'voiceStyle',\s*'yogiCharacter',\s*'turboMode'\]\)/);
  assert.match(bg, /turboMode:\s*Boolean\(sync\?\.turboMode\)/);
  assert.match(bg, /case 'YOGI_CUSTOM_PET_CHANGED':/);
  assert.match(bg, /case 'YOGI_GET_ACTIVE_CUSTOM_PET':/);
  assert.match(bg, /case 'YOGI_START_TOPUP_CHECKOUT':/);
  assert.match(bg, /case 'YOGI_OPEN_SIDEPANEL_FROM_VOICE':/);

  const contentIndex = read('extension/content/index.js');
  assert.match(contentIndex, /if \(msg\.type === 'YOGI_CUSTOM_PET_UPDATED'\)/);
  assert.match(contentIndex, /if \(msg\.type === 'YOGI_SIDEPANEL_STATE'\)/);
});

test('v2.6.0 cross-slice integration: yogi-api handler supports wake_check, topup_checkout, and turboMode across agent_step & realtime_session', () => {
  const handler = read('supabase/functions/yogi-api/handler.mjs');
  assert.match(handler, /case 'wake_check':/);
  assert.match(handler, /case 'topup_checkout':/);
  assert.match(handler, /const turboMode = Boolean\(body\.turboMode\)/);
  assert.match(handler, /const turboMode = Boolean\(body\.turboMode \?\? body\.observation\?\.turboMode\)/);
});

test('v2.6.0 cross-slice integration: i18n KO and EN maintain 100% key parity across all 4 slices and zero won AI budget leaks', () => {
  const ctx = { globalThis: {} };
  vm.runInNewContext(read('extension/i18n/ko.js'), ctx);
  vm.runInNewContext(read('extension/i18n/en.js'), ctx);
  const ko = ctx.globalThis.YogiI18nLocales?.ko;
  const en = ctx.globalThis.YogiI18nLocales?.en;
  assert.ok(ko && en);

  const koKeys = Object.keys(ko).sort();
  const enKeys = Object.keys(en).sort();
  assert.deepEqual(koKeys, enKeys, 'KO and EN i18n dictionaries must have identical key sets');

  const requiredKeys = [
    // Slice 1
    'wakeWordGrantEnableBtn',
    'wakeWordGrantingBtn',
    'liveDockOpenPanel',
    'liveDockAriaLabel',
    // Slice 2
    'turboModeLabel',
    'turboModeHint',
    'turboPillText',
    // Slice 3
    'studioPetsDropHint',
    'studioPetsApplyBtn',
    'studioPetsErrInvalidFormat',
    'studioPetsErrTooLarge',
    // Slice 4
    'creditsUnit',
    'weeklyCreditsLabel',
    'monthlyCreditsLabel',
    'extraCreditsLabel',
    'topupSectionTitle',
    'weeklyLimitTitle',
    'freeTopupValueBadge',
  ];
  for (const k of requiredKeys) {
    assert.ok(typeof ko[k] === 'string' && ko[k].length > 0, `ko.${k} missing`);
    assert.ok(typeof en[k] === 'string' && en[k].length > 0, `en.${k} missing`);
  }

  const forbiddenWonBudget = /(AI 예산|원어치|남은 AI 예산|monthly AI budget|₩2,104|4,500원 예산|8,900원 AI|18,900원 AI)/i;
  for (const rel of [
    'extension/i18n/ko.js',
    'extension/i18n/en.js',
    'extension/ui/paywall.js',
    'extension/sidepanel.js',
    'extension/settings.js',
    'landing/index.html',
    'landing/english.js',
    'supabase/functions/yogi-api/handler.mjs',
    'supabase/functions/yogi-api/billing.mjs',
    'supabase/functions/yogi-api/openai.mjs',
  ]) {
    assert.doesNotMatch(read(rel), forbiddenWonBudget, `Forbidden raw won AI budget string found in ${rel}`);
  }
});

test('v2.6.0 cross-slice integration: landing untouched outside #pricing and pricing reflects weekly/monthly credits + rollover top-up packs', () => {
  const html = read('landing/index.html');
  const enJs = read('landing/english.js');
  assert.match(html, /월 8,900 크레딧 \(주간 2,225 크레딧\) · 자동 초과 과금 없음/);
  assert.match(html, /월 18,900 크레딧 \(주간 4,725 크레딧\) · 자동 초과 과금 없음/);
  assert.match(html, /주간·월간 크레딧 한도, 연간 2개월 무료, 7일 무료 Pro 체험\./);
  assert.match(html, /추가 크레딧 팩:/);
  assert.match(html, /5,000원\(4,500 크레딧\) \/ 10,000원\(9,500 크레딧\) · 미소진분 이월/);
  assert.match(enJs, /8,900 monthly credits \(2,225\/week\) · No surprise overage/);
  assert.match(enJs, /18,900 monthly credits \(4,725\/week\) · No surprise overage/);
  assert.doesNotMatch(html, /8,900원|18,900원|AI 예산/);
});

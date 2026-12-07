import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import '../../extension/i18n/ko.js';
import '../../extension/i18n/en.js';
import '../../extension/i18n/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../..');

test('Korean and English i18n dictionaries have 100% key parity and zero developer jargon', () => {
  const ko = globalThis.YogiI18nLocales.ko;
  const en = globalThis.YogiI18nLocales.en;
  assert.deepEqual(Object.keys(ko).sort(), Object.keys(en).sort());

  const forbiddenJargon = /\b(gpt-[0-9]|openai|api_key|json|xpath|css selector|webhook|supabase|예약 루틴|scheduled routine)\b/i;
  for (const [lang, dict] of Object.entries({ ko, en })) {
    for (const [key, val] of Object.entries(dict)) {
      assert.doesNotMatch(val, forbiddenJargon, `Jargon found in ${lang}.${key}: ${val}`);
    }
  }
});

test('v2.10 pure-white + selective frosted glass design tokens include both light and dark modes and required tokens', () => {
  const tokens = fs.readFileSync(path.join(rootDir, 'extension/ui/tokens.css'), 'utf8');
  assert.match(tokens, /--pk-bg-canvas:\s*#ffffff/i);
  assert.match(tokens, /--pk-ink-primary:\s*#111113/i);
  assert.match(tokens, /--pk-surface:\s*rgba\(255,\s*255,\s*255,\s*0\.78\)/);
  assert.match(tokens, /--yogi-glass-blur:/);
  assert.match(tokens, /--pk-radius-card:\s*22px/);
  assert.match(tokens, /--pk-radius-pill:\s*999px/);
  assert.match(tokens, /--gb-accent-yogi:\s*#885cf5/i);
  assert.match(tokens, /\[data-theme="dark"\]/);
  assert.match(tokens, /--pk-bg-canvas:\s*#111113/i);
  assert.match(tokens, /--pk-ink-primary:\s*#f5f5f7/i);
  assert.match(tokens, /--gb-bg-canvas:/);
  assert.match(tokens, /--gb-ink-primary:/);
  assert.match(tokens, /--gb-ease:\s*cubic-bezier\(0\.22,\s*1,\s*0\.36,\s*1\)/);
});

test('manifest.json preserves stable public key, enables Side Panel, tabGroups, notifications, downloads & unlimitedStorage, excludes alarms, and points to clean v2.9 modules', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'extension/manifest.json'), 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.version, '2.10.0');
  assert.ok(manifest.key && manifest.key.length > 200);
  assert.ok(!manifest.permissions.includes('alarms'), 'Scheduled alarms permission must be removed');
  assert.ok(manifest.permissions.includes('unlimitedStorage'), 'unlimitedStorage permission must be present for custom pet packs');
  assert.ok(manifest.permissions.includes('sidePanel'), 'sidePanel permission must be present');
  assert.ok(manifest.permissions.includes('tabGroups'), 'tabGroups permission must be present for Pro/Max multi-Yogi tabs');
  assert.ok(manifest.permissions.includes('notifications'), 'notifications permission must be present for OS alerts');
  assert.ok(manifest.permissions.includes('downloads'), 'downloads permission must be present for file creation');
  assert.equal(manifest.side_panel?.default_path, 'sidepanel.html');
  assert.equal(manifest.background.service_worker, 'background/index.js');
  assert.equal(manifest.background.type, 'module');
  assert.equal(manifest.action.default_popup, undefined, 'Action omits default_popup so toolbar click opens Side Panel directly');
  assert.equal(manifest.options_page, 'settings.html');
});

test('zero scheduled-work or routine code exists in extension/', () => {
  const extDir = path.join(rootDir, 'extension');
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(js|html|css|json)$/.test(entry.name)) {
        const content = fs.readFileSync(full, 'utf8');
        assert.doesNotMatch(content, /chrome\.alarms/, `Found chrome.alarms in ${full}`);
      }
    }
  }
  walk(extDir);
});

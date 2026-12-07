// Regression & mutation-proof tests for Yogi v2 repo invariants (/pstack-correct).
// Proves every check in scripts/lint-invariants.mjs fails on a real past mistake
// and verifies the single-owner YogiPaywall.classifyQuotaPeriod helper.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import { runInvariantChecks } from '../../scripts/lint-invariants.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..', '..');

function makeTempFixture(overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yogi-invariants-'));
  const writeRel = (relPath, content) => {
    const full = path.join(dir, relPath);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, 'utf8');
  };

  // Minimal valid baseline
  writeRel('extension/background/index.js', "switch (msg.type) { case 'YOGI_PING': return { ok: true }; }");
  writeRel('extension/settings.js', "chrome.runtime.sendMessage({ type: 'YOGI_PING' });");
  writeRel('extension/_locales/ko/messages.json', JSON.stringify({
    description: { message: '크롬 AI 친구 요기.\n중요한 작업 전 꼭 먼저 물어봐요.' },
  }));
  writeRel('extension/_locales/en/messages.json', JSON.stringify({
    description: { message: 'Your AI friend in Chrome.\nAlways asks first before paying or sending.' },
  }));
  writeRel('extension/background/access-log.js', 'export async function getVaultLockState(){ try{ return {}; } catch { return { manualLocked: true, storageError: true }; } }');
  writeRel('extension/background/orchestrator.js', 'export async function isSecretExposedOnTab(){ try { return false; } catch { return true; } }\nconst batchSteps = steps.slice(0, 6);');
  writeRel('extension/background/safety.js', 'const MAX_BATCH_ACTIONS = 6;');
  writeRel('extension/content/executor.js', 'const run = steps.slice(0, 6);');
  writeRel('supabase/functions/yogi-api/tools.mjs', "const t = { name: 'batch_actions', parameters: { properties: { steps: { maxItems: 6 } } } };");
  writeRel('supabase/functions/yogi-api/openai.mjs', "const API = 'https://api.openai.com/v1/responses';");
  writeRel('extension/manifest.json', JSON.stringify({ manifest_version: 3, name: 'Yogi', version: '2.10.0' }));
  writeRel('extension/ui/tokens.css', '@media (prefers-color-scheme: dark) {\n  :root[data-theme="system"] { --gb-bubble-user-bg: color-mix(in srgb, var(--gb-accent-yogi) 14%, var(--pk-surface-solid)); }\n}\n@media (prefers-color-scheme: dark) { :root[data-theme="system"][data-bubble-color="default"] { --gb-bubble-user-bg: color-mix(in srgb, var(--gb-accent-yogi) 14%, var(--pk-surface-solid)); } }');
  writeRel('landing/index.html', '<link rel="stylesheet" href="/site.css">');

  for (const [relPath, content] of Object.entries(overrides)) {
    writeRel(relPath, content);
  }
  return dir;
}

test('pstack-correct: scripts/lint-invariants.mjs passes cleanly on the real Yogi repo', () => {
  const errors = runInvariantChecks(rootDir);
  assert.deepEqual(errors, []);
});

test('pstack-correct: every lint rule fails on its real past mistake', () => {
  const cases = [
    {
      name: 'unregistered IPC action (past YOGI_VAULT_LOCK_GET mismatch)',
      expectedRule: 'ipc-action-parity',
      overrides: { 'extension/settings.js': "chrome.runtime.sendMessage({ type: 'YOGI_VAULT_LOCK_GET' });" },
    },
    {
      name: 'CWS English description > 132 chars (past 214-char upload blocker)',
      expectedRule: 'cws-description-policy',
      overrides: {
        'extension/_locales/en/messages.json': JSON.stringify({
          description: {
            message: 'Yogi is your personal AI friend in Chrome that chats with you and gets things done on any website.\nJust ask by text or voice to click, type, and summarize—Yogi always asks first before payments or sending anything.',
          },
        }),
      },
    },
    {
      name: 'fail-open appendAccessLog().catch(() => {}) (past Sec Finding 4)',
      expectedRule: 'security-fail-closed',
      overrides: { 'extension/background/orchestrator.js': "await appendAccessLog({ category: 'delete' }).catch(() => {});" },
    },
    {
      name: 'fail-open isSecretExposedOnTab returning false in catch (past Sec Finding 2)',
      expectedRule: 'security-fail-closed',
      overrides: { 'extension/background/orchestrator.js': 'export async function isSecretExposedOnTab() { try { return false; } catch { return false; }\n}' },
    },
    {
      name: 'batch_actions step cap mismatch (past executor=5 vs safety=6)',
      expectedRule: 'batch-actions-step-parity',
      overrides: { 'extension/content/executor.js': 'const run = steps.slice(0, 5);' },
    },
    {
      name: '/study resurrection in scripts/ (past UI Finding 12)',
      expectedRule: 'no-study-resurrection',
      overrides: { 'scripts/promo.mjs': "const url = 'https://yogi-yogi.vercel.app/study';" },
    },
    {
      name: 'landing/ importing extension/ui/tokens.css',
      expectedRule: 'boundary-manifest-tokens',
      overrides: { 'landing/index.html': '<link rel="stylesheet" href="../extension/ui/tokens.css">' },
    },
    {
      name: 'manifest chrome_url_overrides.newtab',
      expectedRule: 'boundary-manifest-tokens',
      overrides: { 'extension/manifest.json': JSON.stringify({ manifest_version: 3, chrome_url_overrides: { newtab: 'newtab.html' } }) },
    },
    {
      name: 'tokens.css system dark hardcoded purple bubble (past UI Finding 2)',
      expectedRule: 'boundary-manifest-tokens',
      overrides: {
        'extension/ui/tokens.css': '@media (prefers-color-scheme: dark) {\n  :root[data-theme="system"] {\n    --gb-bubble-user-bg: rgba(169, 139, 255, 0.22);\n  }\n}',
      },
    },
    {
      name: 'non-OpenAI LLM host inside yogi-api',
      expectedRule: 'openai-only-boundary',
      overrides: { 'supabase/functions/yogi-api/openai.mjs': "const API = 'https://api.anthropic.com/v1/messages';" },
    },
  ];

  for (const tc of cases) {
    const dir = makeTempFixture(tc.overrides);
    try {
      const errs = runInvariantChecks(dir);
      assert.ok(
        errs.some((e) => e.rule === tc.expectedRule),
        `Expected rule "${tc.expectedRule}" to catch "${tc.name}", got: ${JSON.stringify(errs)}`
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('pstack-correct: single-owner YogiPaywall.classifyQuotaPeriod classifies weekly vs monthly 429 accurately across generic reasons', () => {
  const paywallSrc = fs.readFileSync(path.join(rootDir, 'extension/ui/paywall.js'), 'utf8');
  const sandbox = {
    globalThis: null,
    document: { documentElement: { lang: 'en' } },
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(paywallSrc, sandbox);
  const { classifyQuotaPeriod } = sandbox.YogiPaywall;
  assert.equal(typeof classifyQuotaPeriod, 'function');

  // Generic reason + specific code (past UI Finding 7)
  assert.deepEqual({ ...classifyQuotaPeriod({ reason: 'insufficient_credits', code: 'weekly_limit' }) }, {
    isMonthlyLimit: false,
    isWeeklyLimit: true,
    effectivePeriod: 'week',
    effectiveReason: 'weekly_limit',
  });
  assert.deepEqual({ ...classifyQuotaPeriod({ reason: 'insufficient_credits', code: 'monthly_limit' }) }, {
    isMonthlyLimit: true,
    isWeeklyLimit: false,
    effectivePeriod: 'month',
    effectiveReason: 'monthly_limit',
  });
  // Monthly takes precedence over weekly if both signals appear (past Sec Finding 7)
  assert.deepEqual({ ...classifyQuotaPeriod({ reason: 'weekly_limit', limitingBucket: 'month' }) }, {
    isMonthlyLimit: true,
    isWeeklyLimit: false,
    effectivePeriod: 'month',
    effectiveReason: 'monthly_limit',
  });
  // Unknown reason stays neutral 'allowance' (never silently mislabeled 'week')
  assert.deepEqual({ ...classifyQuotaPeriod({ reason: 'insufficient_credits' }) }, {
    isMonthlyLimit: false,
    isWeeklyLimit: false,
    effectivePeriod: 'allowance',
    effectiveReason: 'insufficient_credits',
  });
});

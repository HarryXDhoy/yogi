#!/usr/bin/env node
// Static invariant & contract linter for Yogi v2.
// Runs locally via ./run-tests.sh and in CI (.github/workflows/test.yml).
// Every violation prints the offending file/pattern and names the exact fix.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.resolve(__dirname, '..');

function walkFiles(dir, exts, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'dist') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, exts, out);
    } else if (!exts || exts.some((e) => full.endsWith(e))) {
      out.push(full);
    }
  }
  return out;
}

function readSafe(filePath) {
  return fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : null;
}

export function runInvariantChecks(rootDir = DEFAULT_ROOT) {
  const errors = [];
  const addError = (rule, message) => errors.push({ rule, message });
  const rel = (p) => path.relative(rootDir, p).replaceAll('\\', '/');

  // 1. IPC Action Registry Parity: every chrome.runtime.sendMessage({ type: 'YOGI_*' }) outside background/
  //    must have a matching case 'YOGI_*': handler in extension/background/index.js.
  const bgIndexPath = path.join(rootDir, 'extension/background/index.js');
  const bgSrc = readSafe(bgIndexPath);
  if (bgSrc) {
    const handled = new Set([...bgSrc.matchAll(/case\s+'(YOGI_[A-Z0-9_]+)'/g)].map((m) => m[1]));
    const extFiles = walkFiles(path.join(rootDir, 'extension'), ['.js']);
    for (const file of extFiles) {
      const r = rel(file);
      if (r.startsWith('extension/background/')) continue;
      const src = fs.readFileSync(file, 'utf8');
      for (const match of src.matchAll(/chrome\.runtime\.sendMessage\s*\(\s*\{[\s\S]{0,180}?type:\s*'(YOGI_[A-Z0-9_]+)'/g)) {
        const actionType = match[1];
        if (!handled.has(actionType)) {
          addError(
            'ipc-action-parity',
            `${r} sends '${actionType}', which has no handler in extension/background/index.js. Add "case '${actionType}':" in extension/background/index.js or reuse an existing YOGI_* action.`
          );
        }
      }
    }
  }

  // 2. Chrome Web Store localized description limit (<= 132 chars, strictly 2 lines, plain text only).
  for (const loc of ['ko', 'en']) {
    const msgPath = path.join(rootDir, `extension/_locales/${loc}/messages.json`);
    const raw = readSafe(msgPath);
    if (!raw) continue;
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (e) {
      addError('cws-description-policy', `${rel(msgPath)} is invalid JSON: ${e.message}`);
      continue;
    }
    const desc = String(parsed?.description?.message || '');
    const lines = desc.split('\n');
    if (desc.length > 132) {
      addError(
        'cws-description-policy',
        `${rel(msgPath)} description is ${desc.length} chars (Chrome Web Store hard max: 132). Trim description.message and sync docs/chrome-web-store.md.`
      );
    }
    if (lines.length !== 2) {
      addError(
        'cws-description-policy',
        `${rel(msgPath)} description has ${lines.length} line(s) (must be strictly 2 lines). Update description.message and docs/chrome-web-store.md.`
      );
    }
    if (/\*\*|`|^[-*•]\s/m.test(desc)) {
      addError(
        'cws-description-policy',
        `${rel(msgPath)} description contains Markdown/bullets. Chrome Web Store renders plain text only — remove **, backticks, and bullets.`
      );
    }
  }

  // 3. Fail-closed security invariants (Access Log, Screenshot Secret Guard, Vault Lock).
  const bgFiles = walkFiles(path.join(rootDir, 'extension/background'), ['.js']);
  for (const file of bgFiles) {
    const src = fs.readFileSync(file, 'utf8');
    if (/appendAccessLog\s*\([^)]*\)\s*\.catch\s*\(\s*\(\s*\)\s*=>\s*\{\s*\}\s*\)/.test(src)) {
      addError(
        'security-fail-closed',
        `${rel(file)} swallows appendAccessLog() rejection with .catch(() => {}). Consequential actions must fail closed on audit log write failure.`
      );
    }
  }
  const accessLogSrc = readSafe(path.join(rootDir, 'extension/background/access-log.js'));
  if (accessLogSrc && !/storageError:\s*true/.test(accessLogSrc)) {
    addError(
      'security-fail-closed',
      'extension/background/access-log.js getVaultLockState() must fail closed (storageError: true, manualLocked: true) on chrome.storage.local.get failure.'
    );
  }
  const orchSrc = readSafe(path.join(rootDir, 'extension/background/orchestrator.js'));
  if (orchSrc) {
    const secretFn = orchSrc.match(/export async function isSecretExposedOnTab[\s\S]{0,900}?\n\}/);
    if (secretFn && /catch\s*(?:\([^)]*\))?\s*\{\s*return\s+false\s*;/.test(secretFn[0])) {
      addError(
        'security-fail-closed',
        'extension/background/orchestrator.js isSecretExposedOnTab() fails open (return false in catch). Return true on error so exposed secrets are never screenshotted.'
      );
    }
  }

  // 4. batch_actions max-step parity across safety.js, executor.js, orchestrator.js, and tools.mjs.
  const batchSources = [
    { file: 'extension/background/safety.js', re: /MAX_BATCH_ACTIONS\s*=\s*(\d+)|steps\.length\s*>\s*(\d+)/ },
    { file: 'extension/content/executor.js', re: /steps\.slice\s*\(\s*0\s*,\s*(\d+)\s*\)/ },
    { file: 'extension/background/orchestrator.js', re: /batchSteps\s*=\s*[\s\S]{0,120}?\.slice\s*\(\s*0\s*,\s*(\d+)\s*\)|steps\.slice\s*\(\s*0\s*,\s*(\d+)\s*\)/ },
    { file: 'supabase/functions/yogi-api/tools.mjs', re: /name:\s*'batch_actions'[\s\S]{0,600}?maxItems:\s*(\d+)/ },
  ];
  const foundCaps = [];
  for (const { file, re } of batchSources) {
    const src = readSafe(path.join(rootDir, file));
    if (!src) continue;
    const m = src.match(re);
    const cap = m ? Number(m[1] || m[2]) : null;
    if (cap) foundCaps.push({ file, cap });
  }
  if (foundCaps.length >= 2) {
    const expected = foundCaps[0].cap;
    const mismatches = foundCaps.filter((x) => x.cap !== expected);
    if (mismatches.length > 0) {
      const summary = foundCaps.map((x) => `${x.file}=${x.cap}`).join(', ');
      addError(
        'batch-actions-step-parity',
        `batch_actions max step cap disagrees across layers (${summary}). Align all 4 files to the same cap.`
      );
    }
  }

  // 5. Zero /study resurrection (file deleted & zero live links/references).
  if (fs.existsSync(path.join(rootDir, 'landing/study.html'))) {
    addError(
      'no-study-resurrection',
      'landing/study.html exists, but /study is permanently deleted. Remove landing/study.html.'
    );
  }
  const studyScanDirs = [
    path.join(rootDir, 'extension'),
    path.join(rootDir, 'landing'),
    path.join(rootDir, 'scripts'),
    path.join(rootDir, 'docs/research'),
    path.join(rootDir, '.agents/skills'),
  ];
  const studyScanFiles = [
    path.join(rootDir, 'docs/chrome-web-store.md'),
    ...studyScanDirs.flatMap((d) => walkFiles(d, ['.js', '.mjs', '.html', '.css', '.json', '.md'])),
  ];
  for (const file of studyScanFiles) {
    const r = rel(file);
    if (r === 'scripts/lint-invariants.mjs') continue;
    const src = readSafe(file);
    if (!src) continue;
    const lines = src.split('\n');
    lines.forEach((line, idx) => {
      if (/\/study(?![a-zA-Z0-9_-])/.test(line) && !/404|deleted|removed|삭제/i.test(line)) {
        addError(
          'no-study-resurrection',
          `${r}:${idx + 1} references deleted route /study. Remove or point to https://yogi-yogi.vercel.app/.`
        );
      }
    });
  }

  // 6. Landing self-containment, no New Tab override, and system-dark default bubble CSS specificity.
  for (const file of walkFiles(path.join(rootDir, 'landing'), ['.html', '.css', '.js'])) {
    const src = fs.readFileSync(file, 'utf8');
    if (/extension\/ui\/tokens\.css|\.\.\/extension\//.test(src)) {
      addError(
        'boundary-manifest-tokens',
        `${rel(file)} imports extension/ assets. landing/ MUST remain self-contained (use landing/site.css).`
      );
    }
  }
  const manifestRaw = readSafe(path.join(rootDir, 'extension/manifest.json'));
  if (manifestRaw) {
    try {
      const manifest = JSON.parse(manifestRaw);
      if (manifest.chrome_url_overrides) {
        addError(
          'boundary-manifest-tokens',
          'extension/manifest.json defines chrome_url_overrides. Never override Chrome New Tab.'
        );
      }
    } catch (e) {
      addError('boundary-manifest-tokens', `extension/manifest.json invalid JSON: ${e.message}`);
    }
  }
  const tokensCss = readSafe(path.join(rootDir, 'extension/ui/tokens.css'));
  if (tokensCss) {
    const sysDarkMatch = tokensCss.match(/@media\s*\(prefers-color-scheme:\s*dark\)\s*\{\s*:root\[data-theme="system"\][\s\S]*?\n\s*\}\s*\n\}/);
    if (sysDarkMatch && /--gb-bubble-user-bg:\s*rgba\(\s*169\s*,\s*139\s*,\s*255/.test(sysDarkMatch[0])) {
      addError(
        'boundary-manifest-tokens',
        'extension/ui/tokens.css :root[data-theme="system"] dark block hardcodes purple --gb-bubble-user-bg, overriding [data-bubble-color="default"]. Use color-mix(in srgb, var(--gb-accent-yogi) 14%, var(--pk-surface-solid)).'
      );
    }
    if (!/:root\[data-theme="system"\]\[data-bubble-color="default"\]/.test(tokensCss)) {
      addError(
        'boundary-manifest-tokens',
        'extension/ui/tokens.css is missing :root[data-theme="system"][data-bubble-color="default"] inside @media (prefers-color-scheme: dark).'
      );
    }
  }

  // 7. Strict 100% OpenAI API boundary inside supabase/functions/yogi-api/.
  const apiFiles = walkFiles(path.join(rootDir, 'supabase/functions/yogi-api'), ['.js', '.mjs', '.ts']);
  for (const file of apiFiles) {
    const src = fs.readFileSync(file, 'utf8');
    const badHost = src.match(/api\.anthropic\.com|generativelanguage\.googleapis\.com|openrouter\.ai|api\.x\.ai|api\.groq\.com/i);
    if (badHost) {
      addError(
        'openai-only-boundary',
        `${rel(file)} references non-OpenAI LLM host "${badHost[0]}". supabase/functions/yogi-api/ must stay 100% on OpenAI APIs.`
      );
    }
  }

  return errors;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const rootArg = process.argv[2] ? path.resolve(process.argv[2]) : DEFAULT_ROOT;
  const errors = runInvariantChecks(rootArg);
  if (errors.length > 0) {
    console.error(`Yogi invariant lint failed with ${errors.length} error(s):`);
    for (const err of errors) {
      console.error(`  [${err.rule}] ${err.message}`);
    }
    process.exit(1);
  }
  console.log('✓ Yogi invariant lint passed (7/7 rule classes clean)');
}

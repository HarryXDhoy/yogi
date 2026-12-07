#!/usr/bin/env node
// Deterministic Yogi v2 extension validator & zip packager.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const extDir = path.join(rootDir, 'extension');

export function validateExtensionManifest(dir = extDir) {
  const manifestPath = path.join(dir, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const errors = [];

  if (manifest.manifest_version !== 3) errors.push('manifest_version must be 3');
  if (!manifest.key) errors.push('manifest.json must retain stable public key');
  if ((manifest.permissions || []).includes('alarms')) errors.push('alarms permission must not be present');
  if (!(manifest.permissions || []).includes('sidePanel')) errors.push('sidePanel permission must be present');
  if (!(manifest.permissions || []).includes('notifications')) errors.push('notifications permission must be present');
  if (!(manifest.permissions || []).includes('downloads')) errors.push('downloads permission must be present');
  if (manifest.side_panel?.default_path !== 'sidepanel.html') {
    errors.push('side_panel.default_path must point to sidepanel.html');
  }
  if (manifest.background?.service_worker !== 'background/index.js') {
    errors.push('background.service_worker must point to background/index.js');
  }
  if (manifest.background?.type !== 'module') errors.push('background.type must be module');

  const requiredFiles = [
    'account-config.js',
    'welcome.html',
    'sidepanel.html',
    'sidepanel.css',
    'sidepanel.js',
    'popup.html',
    'settings.html',
    'ui/tokens.css',
    'ui/components.css',
    'ui/motion.css',
    'ui/theme-sync.js',
    'ui/markdown.js',
    'ui/pet-loader.js',
    'ui/paywall.js',
    'ui/character-studio.js',
    'ui/info-popover.js',
    'ui/voice-picker.js',
    'i18n/ko.js',
    'i18n/en.js',
    'i18n/index.js',
    'background/index.js',
    'background/auth.js',
    'background/api.js',
    'background/anti-loop.js',
    'background/history.js',
    'background/teammates.js',
    'background/icon-sync.js',
    'background/vault.js',
    'background/site-memory.js',
    'background/attachments.js',
    'background/orchestrator.js',
    'background/debugger-input.js',
    'background/safety.js',
    'content/index.js',
    'content/observer.js',
    'content/som-overlay.js',
    'content/corner-launcher.js',
    'content/first-use-guide.js',
    'content/confetti.js',
    'content/pet-renderer.js',
    'content/executor.js',
    'content/overlay-cursor.js',
    'content/companion-panel.js',
    'content/voice-client.js',
    'content/vault-capture.js',
    'content/selection-quote.js',
    'offscreen/voice.html',
    'offscreen/voice-core.js',
    'offscreen/wakeword-core.js',
    'offscreen/voice.js',
  ];

  for (const rel of requiredFiles) {
    if (!fs.existsSync(path.join(dir, rel))) {
      errors.push(`Missing required extension file: ${rel}`);
    }
  }
  return { valid: errors.length === 0, errors, manifest };
}

export function buildZip({ output = path.join(rootDir, 'extension.zip'), webstore = false } = {}) {
  const check = validateExtensionManifest();
  if (!check.valid) {
    throw new Error('Extension validation failed:\n' + check.errors.join('\n'));
  }
  const args = [path.join(rootDir, 'scripts/configure_account.py'), '--zip', output];
  if (webstore) args.push('--webstore');
  execFileSync('python3', args, { cwd: rootDir, stdio: 'inherit' });
  return output;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const webstore = process.argv.includes('--webstore');
  const outIdx = process.argv.indexOf('--out');
  const output = outIdx !== -1 && process.argv[outIdx + 1]
    ? path.resolve(process.argv[outIdx + 1])
    : path.join(rootDir, webstore ? 'dist/yogi-chrome-web-store.zip' : 'extension.zip');
  fs.mkdirSync(path.dirname(output), { recursive: true });
  buildZip({ output, webstore });
}

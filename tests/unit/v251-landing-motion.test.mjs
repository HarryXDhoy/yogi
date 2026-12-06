import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../..');
const read = (rel) => fs.readFileSync(path.join(rootDir, rel), 'utf8');

// Removes every `@media (prefers-reduced-motion ...) { ... }` block (brace-balanced).
function stripReducedMotionBlocks(css) {
  let out = css;
  for (;;) {
    const start = out.search(/@media\s*\(\s*prefers-reduced-motion/);
    if (start === -1) return out;
    const open = out.indexOf('{', start);
    let depth = 0;
    let end = open;
    for (; end < out.length; end++) {
      if (out[end] === '{') depth++;
      else if (out[end] === '}' && --depth === 0) break;
    }
    out = out.slice(0, start) + out.slice(end + 1);
  }
}

function extractReducedMotionBlocks(css) {
  const blocks = [];
  const re = /@media\s*\(\s*prefers-reduced-motion[^{]*\{/g;
  let m;
  while ((m = re.exec(css))) {
    let depth = 1;
    let i = m.index + m[0].length;
    for (; i < css.length && depth > 0; i++) {
      if (css[i] === '{') depth++;
      else if (css[i] === '}') depth--;
    }
    blocks.push(css.slice(m.index, i));
  }
  return blocks;
}

function animationFor(css, state) {
  const re = new RegExp(`\\.yogi-pet-living\\[data-pet-state="${state}"\\]\\s*\\{([^}]*)\\}`);
  const m = css.match(re);
  assert.ok(m, `motion.css must define a .yogi-pet-living[data-pet-state="${state}"] rule`);
  const decl = m[1].match(/animation\s*:\s*([^;]+);?/);
  assert.ok(decl, `.yogi-pet-living[data-pet-state="${state}"] must declare an animation`);
  const tokens = decl[1].trim().split(/\s+/);
  const name = tokens.find((tok) => new RegExp(`@keyframes\\s+${tok.replace(/[-]/g, '\\-')}\\s*\\{`).test(css));
  assert.ok(name, `${state} animation must reference an @keyframes defined in motion.css (got "${decl[1]}")`);
  const durTok = tokens.find((tok) => /^[\d.]+m?s$/.test(tok));
  assert.ok(durTok, `${state} animation must declare a duration`);
  const durationMs = durTok.endsWith('ms') ? Number(durTok.slice(0, -2)) : Number(durTok.slice(0, -1)) * 1000;
  const kfMatch = css.match(new RegExp(`@keyframes\\s+${name}\\s*\\{([\\s\\S]*?)\\n\\}`));
  return { name, durationMs, keyframes: kfMatch ? kfMatch[1].replace(/\s+/g, ' ').trim() : '' };
}

test('v2.5.1 motion.css: running uses its own livelier animation (distinct from idle), no work-fx orbit, reduced-motion disables running', () => {
  const css = read('extension/ui/motion.css');
  const normal = stripReducedMotionBlocks(css);

  const idle = animationFor(normal, 'idle');
  const running = animationFor(normal, 'running');
  assert.notEqual(running.name, idle.name, 'running animation-name must differ from idle');
  assert.notEqual(running.keyframes, idle.keyframes, 'running keyframes must differ from idle keyframes');
  assert.ok(running.durationMs < idle.durationMs, `running tempo must be faster than idle (running ${running.durationMs}ms vs idle ${idle.durationMs}ms)`);

  assert.doesNotMatch(css, /yogi-work-fx-orbit/, 'yogi-work-fx-orbit keyframes must be removed');
  assert.doesNotMatch(css, /data-yogi-work-fx/, '[data-yogi-work-fx] rules must be removed');
  assert.doesNotMatch(css, /data-yogi-working-eyes/);

  const reduced = extractReducedMotionBlocks(css).join('\n');
  assert.match(
    reduced,
    /\.yogi-pet-living\[data-pet-state="running"\][^{]*\{[^}]*animation\s*:\s*none/,
    'prefers-reduced-motion must keep running animation: none',
  );
});

test('v2.5.1 Pet Renderer source: no working-eyes brows or work-fx layer remain', () => {
  const src = read('extension/content/pet-renderer.js');
  assert.doesNotMatch(src, /data-yogi-working-eyes/);
  assert.doesNotMatch(src, /data-yogi-work-fx/);
  assert.doesNotMatch(src, /renderWorkFxMarkup/);
});

test('v2.5.1 landing copy: no unfounded time numbers; every Korean ba-text has an English entry', () => {
  const html = read('landing/index.html');
  const enJs = read('landing/english.js');
  for (const banned of ['18분', '42초', '18 min', '42 sec']) {
    assert.ok(!html.includes(banned), `landing/index.html must not contain "${banned}"`);
    assert.ok(!enJs.includes(banned), `landing/english.js must not contain "${banned}"`);
  }

  const sandbox = {};
  sandbox.globalThis = sandbox;
  vm.runInNewContext(enJs, sandbox);
  const dict = sandbox.YogiSiteEnglish;
  assert.ok(dict && typeof dict === 'object', 'english.js must define globalThis.YogiSiteEnglish');

  const baTexts = [...html.matchAll(/<div class="ba-text">([\s\S]*?)<\/div>/g)].map((m) => m[1].trim());
  assert.ok(baTexts.length >= 6, `Expected >= 6 Before/After ba-text strings, got ${baTexts.length}`);
  for (const ko of baTexts) {
    assert.ok(Object.prototype.hasOwnProperty.call(dict, ko), `english.js is missing a translation for ba-text "${ko}"`);
    assert.doesNotMatch(ko, /\d+\s*(분|초)/, `ba-text "${ko}" must not carry a time claim`);
    assert.doesNotMatch(dict[ko], /\d+\s*(min|sec|minutes|seconds)\b/i, `English ba-text "${dict[ko]}" must not carry a time claim`);
  }
});

test('v2.5.1 landing mobile + studio preview: 480px breakpoint, preview has no working eyes/FX and uses the extension running keyframes', () => {
  const html = read('landing/index.html');
  assert.match(html, /@media\s*\(\s*max-width:\s*480px\s*\)/, 'landing/index.html must contain a @media (max-width: 480px) block');

  assert.doesNotMatch(html, /data-yogi-working-eyes/, 'landing studio preview must not render working eyes');
  assert.doesNotMatch(html, /data-yogi-work-fx/, 'landing studio preview must not render work-fx');
  assert.doesNotMatch(html, /\bbrowMarkup\b/);
  assert.doesNotMatch(html, /\bworkFx\b/);

  const running = animationFor(stripReducedMotionBlocks(read('extension/ui/motion.css')), 'running');
  assert.match(
    html,
    new RegExp(`@keyframes\\s+${running.name}\\s*\\{`),
    `landing inline CSS must reuse the extension running keyframes "${running.name}"`,
  );
});

test('manifest: version >= 2.5.1 (2.7.0) and zero alarms', () => {
  const manifest = JSON.parse(read('extension/manifest.json'));
  assert.equal(manifest.version, '2.7.0');
  assert.ok((manifest.permissions || []).includes('unlimitedStorage'));
  assert.ok(!(manifest.permissions || []).includes('alarms'));
  assert.ok(!(manifest.optional_permissions || []).includes('alarms'));
});

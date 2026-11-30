'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const read = file => readFileSync(join(__dirname, '..', file), 'utf8');
const site = 'https://yogi-yogi.vercel.app';
const settings = 'chrome-extension://pkdhonmhnimkehmfdklgkgjieaeiiolc/settings.html';

test('the feedback address opens the public improvement form', () => {
  const routes = JSON.parse(read('landing/vercel.json')).redirects;
  const route = routes.find(entry => entry.source === '/feedback');
  assert.equal(route?.destination, 'https://docs.google.com/forms/d/e/1FAIpQLSdTcnEsnuaJgMEsd0hAHzB4U4ypmnk_UF6rVmKR1Osv_QBWyA/viewform');
  assert.equal(route.permanent, false);
});

test('feedback is a named, keyboard-operable link at each entry point', () => {
  for (const [file, base, count] of [
    ['extension/companion.js', 'https://example.org/', 1],
    ['extension/settings.html', settings, 1],
    ['extension/start.html', settings, 1],
    ['landing/index.html', site, 2],
  ]) {
    const links = read(file).match(/<a\b[^>]*class="feedbackLink"[^>]*>/g) || [];
    assert.equal(links.length, count, file);
    for (const tag of links) {
      const href = tag.match(/\shref="([^"]+)"/)?.[1];
      assert.equal(new URL(href, base).href, site + '/feedback', file);
      assert.match(tag, /target="_blank"/);
      assert.match(tag, /rel="noopener noreferrer"/);
      assert.match(tag, /aria-label="개선 의견 보내기 \(새 탭에서 열림\)"/);
    }
  }
});

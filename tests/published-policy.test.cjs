'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const version = JSON.parse(read('extension/manifest.json')).version;

test('the privacy policy served on the website names the shipped version', () => {
  const page = read('landing/privacy.html');
  assert.ok(page.includes(`Applies to Yogi ${version} for Chrome`), `landing/privacy.html must apply to ${version}`);
  const updated = /^Updated ([A-Z][a-z]+ \d{1,2}, \d{4})\./m.exec(read('PRIVACY.en.md'));
  assert.ok(updated && page.includes(`Updated ${updated[1]}.`), 'landing/privacy.html must carry the date of PRIVACY.en.md');
});

test('the Supabase config keeps the login redirect of both extension IDs', () => {
  const config = read('supabase/config.toml');
  for (const id of ['pkdhonmhnimkehmfdklgkgjieaeiiolc', 'klhgppkgfeldolidgodhgfnchoakdbol'])
    assert.ok(config.includes(`"https://${id}.chromiumapp.org/supabase"`), `missing redirect for ${id}`);
});

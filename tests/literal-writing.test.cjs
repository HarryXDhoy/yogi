const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const page = vm.createContext({URL, location: new URL('https://example.test')});
vm.runInContext(readFileSync(join(__dirname, '../extension/destinations.js'), 'utf8'), page);
const searchHome = 'https://lookup.example/';
const startURL = goal => page.YogiDestinations.startURL(goal, searchHome);

test('site names and commands inside requested text do not switch tabs', () => {
  assert.equal(startURL('입력칸에 “위키백과 열어줘”를 입력해줘'), searchHome);
  assert.equal(startURL('type "open https://example.org" here'), searchHome);
  assert.equal(startURL('위키백과에서 “다른 편집기 열어줘”를 입력해줘'), searchHome);
});

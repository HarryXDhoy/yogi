const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const page = vm.createContext({location: new URL('https://example.test')});
vm.runInContext(readFileSync(join(__dirname, '../extension/destinations.js'), 'utf8'), page);
const {plan} = page.YogiDestinations;

test('site names and commands inside requested text do not switch tabs', () => {
  assert.equal(plan('입력칸에 “위키백과 열어줘”를 입력해줘').site, undefined);
  assert.equal(plan('type "open https://example.org" here').site, undefined);
  assert.equal(plan('위키백과에서 “Colab 열어줘”를 입력해줘').site?.name, '위키백과');
});

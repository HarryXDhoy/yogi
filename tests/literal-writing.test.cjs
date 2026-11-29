const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const page = vm.createContext({location: new URL('https://example.test')});
for (const name of ['typing.js', 'destinations.js']) {
  vm.runInContext(readFileSync(join(__dirname, '../extension', name), 'utf8'), page);
}
const {literalText} = page.YeopjariTyping;
const {plan} = page.YogiDestinations;

test('literal input keeps the text belonging to the writing verb', () => {
  assert.equal(literalText('“문서 제목”에 “  주간 계획  ”을 입력해줘'), '  주간 계획  ');
  assert.equal(literalText('type "two words" into the search field'), 'two words');
  assert.equal(literalText('검색창에 가을이라고 입력해줘'), '가을');
  assert.equal(literalText('메모란에 간결한 소개글을 써줘'), null);
  assert.equal(literalText('검색창에 고양이 입력해줘'), '고양이');
  assert.equal(literalText('사용자가 “끝”을 입력하면 종료하는 파이썬 프로그램을 작성해줘'), null);
  assert.equal(literalText('검색창에 적당한 단어를 추천해서 입력해줘'), null);
});

test('site names and commands inside requested text do not switch tabs', () => {
  assert.equal(plan('입력칸에 “위키백과 열어줘”를 입력해줘').site, undefined);
  assert.equal(plan('type "open https://example.org" here').site, undefined);
  assert.equal(plan('위키백과에서 “Colab 열어줘”를 입력해줘').site?.name, '위키백과');
});

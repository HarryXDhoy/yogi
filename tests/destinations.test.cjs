const {test} = require('node:test');
const assert = require('node:assert/strict');
require('../extension/destinations.js');
const {plan, matches, openOnly} = global.YogiDestinations;

test('site name, grounded URL, task and local writing are distinct', () => {
  assert.equal(plan('위키백과에서 고래를 찾고 싶어').site.url, 'https://www.wikipedia.org/');
  assert.equal(plan('그래프 그릴 도구를 열어줘').direct, false);
  assert.equal(plan('python.org/doc/ 열어줘').site.url, 'https://python.org/doc/');
  assert.equal(plan('“https://www.python.org/” 열어줘').site.url, 'https://www.python.org/');
  assert.equal(plan('“위키백과 열어줘”라고 작성해줘').site, undefined);
  assert.equal(plan('이 화면에서 example.org 주소를 입력해줘').site, undefined);
  assert.equal(plan('위키백과 열지 말고 여기서 찾아줘').site, undefined);
  assert.equal(openOnly('새 탭에서 Colab 열어줘'), true);
  assert.equal(openOnly('Colab 열고 코드 입력하는 곳을 찾아줘'), false);
});
test('a navigation destination stays a web URL from the current request', () => {
  for (const url of ['javascript:alert(1)', 'data:text/html,example.com', 'file:///tmp/example.com',
    'chrome://settings', 'https://user:secret@example.com', 'ftp://example.com']) {
    assert.equal(plan(url + ' 열어줘').site, undefined, url);
  }
  const site = plan('Desmos 열어줘').site;
  assert(matches(site, 'https://www.desmos.com/calculator/abc'));
  assert(!matches(site, 'https://www.desmos.com.evil.example/calculator'));
  assert(!matches(site, 'https://www.desmos.com/geometry'));
  const deep = plan('https://example.org/page-a 열어줘').site;
  assert(!matches(deep, 'https://example.org/page-b'));
});

test('ambiguous project tabs lead to the service home, not an arbitrary notebook', () => {
  const site = plan('Colab 열어줘').site;
  const urls = ['https://colab.research.google.com/drive/a', 'https://colab.research.google.com/drive/b'];
  assert.equal(YogiDestinations.existing(site, urls, s => s), null);
  assert.equal(YogiDestinations.existing(site, urls.slice(1), s => s), urls[1]);
  assert(plan('새 탭 열어줘').blank);
  assert(plan('문장을 번역할 수 있는 도구를 찾아줘').suggestions.some(s => s.name === 'Google 번역'));
});

test('new tab choices reflect only goal URLs, or a query-free public search when there is no supplied URL',()=>{
  const {tabDestinations,searchHome}=global.YogiDestinations;
  const here='https://example.org/current';
  const next='https://example.net/next?q=hello';
  assert.deepEqual(tabDestinations('compare '+here+' and '+next,here).map(s=>s.url),[next]);
  assert.ok(!tabDestinations('compare '+here+' and '+next,here)[0].name.includes('hello'));
  assert.deepEqual(tabDestinations('자료 좀 찾아줘',here).map(s=>s.url),[searchHome]);
  assert.deepEqual(tabDestinations('검색해 줘',searchHome+'search?q=hello'),[]);
});

const {test} = require('node:test');
const assert = require('node:assert/strict');
require('../extension/destinations.js');
const {plan, matches, openOnly} = global.YogiDestinations;

test('standalone starts use explicit web addresses or locally selected public homepages',()=>{
  const {startURL,searchHome}=YogiDestinations;
  assert.equal(startURL('naver.com'),'https://naver.com/');
  assert.equal(startURL('https://example.org/guide에서 설명을 찾아줘'),'https://example.org/guide');
  assert.equal(startURL('위키백과에서 거미 종류를 찾아줘'),'https://www.wikipedia.org/');
  assert.equal(startURL('한 달 여행 예산 30만원으로 계획을 세워줘'),searchHome);
  assert.equal(startURL('메모에 "https://example.org/private" 라고 입력해줘'),searchHome);
  for (const goal of ['','a'.repeat(1001),'chrome://settings 열어줘','file:///tmp/a','https://password:private@example.org/',
    'https://chromewebstore.google.com/detail/example','https://chrome.google.com/webstore/category']) assert.equal(startURL(goal),'');
});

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

test('Korean particles never become part of an address, and bare domains open only on request',()=>{
  const {explicitURLs}=global.YogiDestinations;
  for (const particle of ['로 이동해줘','에 접속해줘','의 가격 알려줘','이랑 비교해줘','은 어때','에서 찾아줘','을 열어줘','(공식)에서 찾아줘'])
    assert.deepEqual(explicitURLs('https://example.com'+particle),['https://example.com/'],particle);
  assert.deepEqual(explicitURLs('https://example.com:8080/a?b=1로 이동해줘'),['https://example.com:8080/a?b=1']);
  assert.deepEqual(explicitURLs('https://ko.wikipedia.org/wiki/고래를 열어줘'),['https://ko.wikipedia.org/wiki/'+encodeURIComponent('고래')]);
  assert.deepEqual(explicitURLs('https://ko.wikipedia.org/wiki/한국어 열어줘'),['https://ko.wikipedia.org/wiki/'+encodeURIComponent('한국어')]);
  assert.deepEqual(explicitURLs('https://a.com한글.kr 열어줘'),[new URL('https://a.com한글.kr').href]);
  assert.deepEqual(explicitURLs('naver.com 열어줘'),['https://naver.com/']);
  assert.deepEqual(explicitURLs('naver.com에서 날씨 찾아줘'),['https://naver.com/']);
  assert.deepEqual(explicitURLs('naver.com 말고 daum.net/news 열어줘'),['https://daum.net/news']);
  for (const goal of ['report.md 열어줘','main.py에서 오류 찾아줘','me@naver.com 열어줘','naver.com은 어떤 회사야?',
    'naver.com 열지 말고 설명해줘','메모에 naver.com 열어 보라고 적어줘','주소칸에 https://example.com을 입력해줘'])
    assert.deepEqual(explicitURLs(goal),[],goal);
});

test('ordinary rows of years, dates and small numbers are not treated as long identifiers',()=>{
  const {longNumber}=global.YogiDestinations;
  for (const text of ['2026 2025 2024 2023','서울 12 15 18 20 22 25 21','2026-11-29 2026-12-01','매출 1,200 1,350 1,480'])
    assert.equal(longNumber(text),false,text);
  for (const text of ['4111 1111 1111 1111','4111-1111-1111-1111','4111111111111111','3782 822463 10005','900101-1234567',
    '110-123-456789 0','1 85 05 78 006 084 36','4 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1','2026 4111 1111 1111 1111'])
    assert.equal(longNumber(text),true,text);
});

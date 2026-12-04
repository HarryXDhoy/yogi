const {test} = require('node:test');
const assert = require('node:assert/strict');
require('../extension/destinations.js');
const searchHome = 'https://lookup.example/';
const startURL = goal => YogiDestinations.startURL(goal, searchHome);
const tabDestinations = (goal, here) => YogiDestinations.tabDestinations(goal, here, searchHome);

test('standalone starts use explicit web addresses or locally selected public homepages',()=>{
  assert.equal(startURL('naver.com'),'https://naver.com/');
  assert.equal(startURL('https://example.org/guide에서 설명을 찾아줘'),'https://example.org/guide');
  assert.equal(startURL('위키백과에서 거미 종류를 찾아줘'),searchHome);
  assert.equal(startURL('한 달 여행 예산 30만원으로 계획을 세워줘'),searchHome);
  assert.equal(startURL('메모에 "https://example.org/private" 라고 입력해줘'),searchHome);
  for (const goal of ['','a'.repeat(1001),'chrome://settings 열어줘','file:///tmp/a','https://password:private@example.org/',
    'https://chromewebstore.google.com/detail/example','https://chrome.google.com/webstore/category']) assert.equal(startURL(goal),'');
});

test('a requested site or URL opens at its own destination while quoted writing stays private', () => {
  assert.equal(startURL('위키백과에서 고래를 찾고 싶어'), searchHome);
  assert.equal(startURL('그래프 그릴 도구를 열어줘'), searchHome);
  assert.equal(startURL('python.org/doc/ 열어줘'), 'https://python.org/doc/');
  assert.equal(startURL('“https://www.python.org/” 열어줘'), 'https://www.python.org/');
  assert.equal(startURL('“위키백과 열어줘”라고 작성해줘'), searchHome);
  assert.equal(startURL('이 화면에서 example.org 주소를 입력해줘'), searchHome);
  assert.equal(startURL('위키백과 열지 말고 여기서 찾아줘'), searchHome);
});

test('only requested web URLs are eligible as new destinations', () => {
  for (const url of ['javascript:alert(1)', 'data:text/html,example.com', 'file:///tmp/example.com',
    'chrome://settings', 'https://user:secret@example.com', 'ftp://example.com'])
    assert.equal(startURL(url + ' 열어줘'), '', url);
  assert.equal(startURL('처음 듣는 수학 도구 열어줘'), searchHome);
  assert.equal(startURL('https://example.org/page-a 열어줘'), 'https://example.org/page-a');
});

test('the starter chooses a public homepage for an unspecified tool and does not guess a private document', () => {
  assert.equal(startURL('이름만 아는 편집기 열어줘'), searchHome);
  assert.equal(startURL('새 탭 열어줘'), searchHome);
  assert.equal(startURL('문장을 번역할 수 있는 도구를 찾아줘'), searchHome);
});

test('new tab choices reflect only goal URLs, or a query-free public search when there is no supplied URL',()=>{
  const here='https://example.org/current';
  const next='https://example.net/next?q=hello';
  assert.deepEqual(tabDestinations('compare '+here+' and '+next,here).map(s=>s.url),[next]);
  assert.ok(!tabDestinations('compare '+here+' and '+next,here)[0].name.includes('hello'));
  assert.deepEqual(tabDestinations('Open '+here+' in a new tab',here).map(s=>s.url),[here]);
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

test('a goal without an address uses a query-free search homepage by default', () => {
  const goal = 'Find evening classes at a new school';
  assert.equal(YogiDestinations.startURL(goal), 'https://www.google.com/');
  assert.deepEqual(YogiDestinations.tabDestinations(goal, 'https://unknown.example/').map(s => s.url), ['https://www.google.com/']);
  for (const value of ['http://library.example/', 'https://user@library.example/', 'https://library.example/a',
    'https://library.example/?q=private', 'https://library.example/#topic', 'http://127.0.0.1', 'https://host.internal/']) {
    assert.equal(YogiDestinations.searchOrigin(value), '');
    assert.equal(YogiDestinations.startURL(goal, value), 'https://www.google.com/');
  }
  assert.equal(YogiDestinations.startURL(goal, ' library.education '), 'https://library.education/');
  assert.equal(YogiDestinations.startURL('Open unseen.museum/exhibits', searchHome), 'https://unseen.museum/exhibits');
  assert.equal(YogiDestinations.startURL('https://archive.md', searchHome), 'https://archive.md/');
  assert.equal(YogiDestinations.startURL('archive.md', searchHome), searchHome);
  assert.equal(YogiDestinations.startURL('https://chromewebstore.google.com./detail/foo', searchHome), '');
});

test('a recovery offers a known public destination and a query-free chosen search home without leaking paths in labels',()=>{
  const here='https://detour.example/unrelated', expected='https://reference.example/guide?q=literal', home='https://lookup.example/';
  const choices=YogiDestinations.recoveryDestinations({expectedURL:expected,searchHome:home},here);
  assert.deepEqual(choices.map(c=>c.url),[expected,home]);
  assert.ok(choices.every(c=>c.recovery));
  assert.equal(choices[1].searchHome,true);
  assert.ok(!JSON.stringify(choices.map(c=>c.name)).includes('literal'));
  assert.deepEqual(YogiDestinations.recoveryDestinations(null,here),[]);
  assert.deepEqual(YogiDestinations.recoveryDestinations({expectedURL:here,searchHome:'https://detour.example/'},here),[]);
  assert.deepEqual(YogiDestinations.recoveryDestinations({expectedURL:'chrome://settings/',searchHome:'https://lookup.example/?q=private'},here),[]);
});

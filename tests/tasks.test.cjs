const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const page = vm.createContext({location: new URL('https://workspace.test/')});
for (const file of ['typing.js','code-task.js','tasks.js','providers.js']) {
  vm.runInContext(readFileSync(path.join(__dirname,'../extension',file),'utf8'),page,{filename:file});
}
const {detect, prompt, read, slideCount} = page.YogiTasks;

test('the requested deliverable decides between a program, a graph and slides about either', () => {
  const cases = [
    ['광합성에 관한 4장짜리 슬라이드를 만들어줘','slides'],
    ['파이썬 기초를 설명하는 슬라이드 4장을 만들어줘','slides'],
    ['그래프 만드는 방법을 설명하는 발표 자료를 제작해줘','slides'],
    ['이차함수 그래프를 만들어줘','graph'],
    ['데스모스에서 포물선을 그려줘','graph'],
    ['그래프 그리는 파이썬 코드를 만들어줘','code'],
    ['내가 쓸 파이썬 코드로 그래프 그려줘','code'],
    ['슬라이드를 생성하는 파이썬 프로그램을 작성해줘','code'],
    ['파이썬으로 구구단을 출력하는 함수를 작성해줘','code'],
    ['Create a presentation about Python programs','slides'],
    ['Write a program to plot a graph','code'],
  ];
  for (const [question,expected] of cases) assert.equal(detect(question),expected,question);
});

test('instructions, guidance and literal text inputs remain ordinary page requests', () => {
  for (const question of [
    '슬라이드를 만들려면 어디를 눌러야 해?',
    '슬라이드 만들기 버튼을 눌러줘',
    '그래프는 어떻게 그려?',
    '슬라이드를 만들 때 주의할 점을 알려줘',
    '그래프 그리는 방법만 알려줘',
    '그래프를 그리지 말고 설명만 해 줘',
    '파이썬 프로그램은 만들지 마',
    '코딩하는 방법을 알려줘',
    'Do not create slides, just explain the method.',
    '검색창에 고양이 입력해줘',
    '검색창에 “파이썬 프로그램을 만들어줘”를 입력해줘',
    '코드 셀에 “print(3)”을 입력해줘',
    '도움말 펼쳐줘',
    '', null,
  ]) assert.equal(detect(question),null,question);
});

test('slide counts attach to the slide request and preserve a missing count as null', () => {
  for (const [q,expected] of [
    ['광합성을 주제로 4장짜리 슬라이드를 만들어줘',4],
    ['사진 2장을 바탕으로 4장짜리 슬라이드를 만들어줘',4],
    ['사진 2장을 참고해서 발표 자료를 만들어줘',null],
    ['슬라이드 네 장 만들어줘',4], ['슬라이드를 4개 만들어줘',4],
    ['광합성 발표 자료 총 열두 장 만들어줘',12],
    ['Make a 7-slide presentation',7], ['create 12 slides',12],
    ['슬라이드 0장 만들어줘',0], ['제2장의 내용을 주제로 프레젠테이션 만들어줘',null],
  ]) assert.equal(slideCount(q),expected,q);
});

test('prompts describe the shape and the user request within the existing draft transport limit', () => {
  const query = '문'.repeat(500);
  for (const [kind,key] of [['slides','bullets'],['graph','expressions'],['code','language']]) {
    const text = prompt(kind,query);
    assert.match(text,/action=input/u);
    assert(text.includes('"' + key + '"'));
    assert(text.endsWith(query));
    assert(text.length<=900);
  }
});

test('JSON text uses the existing candidate-bound response parser before the task decoder', () => {
  const candidate = {id:'current',name:'코드 결과',role:'textbox'};
  const content = JSON.stringify({title:'테스트',language:'python',code:'print("<a>")\n'});
  const answer = {targetId:'current',action:'input',guide:'코드를 작성해요.',reason:'요청하신 프로그램이에요.',text:content};
  const parser = page.YeopjariProviders.parse;
  const decoded = read(parser(JSON.stringify(answer),[candidate],true).text);
  assert.equal(decoded.title,'테스트');
  assert.equal(decoded.code,'print("<a>")\n');
  assert.throws(()=>parser(JSON.stringify({...answer,targetId:'an-old-question'}),[candidate],true),{code:'target_mismatch'});
  for (const malformed of [null,'', '안내 문장', '[]', '{"title":null}', '{"title":"  "}', JSON.stringify({title:'가'.repeat(181)})])
    assert.throws(()=>read(malformed));
});

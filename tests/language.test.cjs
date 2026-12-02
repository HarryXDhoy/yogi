const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');

const extension = join(__dirname, '../extension');
function runtime(browserLanguage, storage) {
  const ctx = vm.createContext({chrome:{i18n:{getUILanguage:() => browserLanguage}, storage}});
  for (const name of ['english.js', 'i18n.js']) {
    vm.runInContext(readFileSync(join(extension,name),'utf8'),ctx,{filename:name});
  }
  return ctx;
}

test('Korean is the default, and English or the Chrome locale apply when chosen', () => {
  const {YogiI18n:ui} = runtime('ko-KR');
  assert.equal(ui.preference,'ko');
  assert.equal(runtime('en-GB').YogiI18n.language,'ko');
  assert.equal(ui.resolve(undefined,'en-GB'),'ko');
  for (const [browser,expected] of [['ko','ko'],['ko-KR','ko'],['en-GB','en'],['fr-CA','en']]) {
    assert.equal(ui.resolve('auto',browser),expected);
  }
  ui.set('en');
  assert.equal(ui.locale(),'en-US');
  assert.equal(ui.text('설정'),'Settings');
  ui.set('auto');
  assert.equal(ui.text('설정'),'설정');
  assert.equal(ui.normalize('<script>'),'ko');
});

test('changing language cannot translate or interpolate website labels and user drafts', () => {
  const {YogiI18n:ui} = runtime('en-US');
  ui.set('en');
  const label = '설정 {0} $& <span>';
  assert.equal(ui.message`다녀온 탭 ${'example.org'} · ${label}`, 'Visited tab example.org · ' + label);
  ui.set('ko');
  assert.equal(ui.message`다녀온 탭 ${'example.org'} · ${label}`, '다녀온 탭 example.org · ' + label);
});

test('a recent storage event wins over a slow initial read, including after removal', async () => {
  let finishRead, notify;
  const storage = {local:{get:() => new Promise(resolve => {finishRead=resolve;})},
    onChanged:{addListener:callback => {notify=callback;}}};
  const {YogiI18n:ui}=runtime('en-GB',storage);
  const ready=ui.connectStorage();
  assert.equal(ready,ui.connectStorage());
  const observed=[];
  const off=ui.onChange(()=>observed.push(ui.language));
  notify({language:{newValue:'en'}},'local');
  finishRead({language:'ko'});
  await ready;
  assert.equal(ui.language,'en');
  notify({language:{oldValue:'en'}},'local');
  assert.deepEqual(observed,['en','ko']);
  off();
  notify({language:{newValue:'en'}},'local');
  assert.equal(observed.length,2);
});

test('the English catalog preserves every placeholder in translated templates', () => {
  const {YogiEnglish}=runtime('en');
  const fields = text => [...text.matchAll(/\{(\d+)\}/g)].map(m=>m[1]).sort();
  for (const [source,en] of Object.entries(YogiEnglish)) {
    assert.ok(en.trim(),source);
    assert.deepEqual(fields(en),fields(source),source);
  }
});

test('extension installation labels are present in both manifest locales', () => {
  const manifest=JSON.parse(readFileSync(join(extension,'manifest.json'),'utf8'));
  const keys=[...JSON.stringify(manifest).matchAll(/__MSG_(\w+)__/g)].map(m=>m[1]);
  assert.ok(keys.length>=4);
  for (const lang of ['ko','en']) {
    const messages=JSON.parse(readFileSync(join(extension,'_locales',lang,'messages.json'),'utf8'));
    for (const key of keys) assert.ok(messages[key]?.message?.trim(),lang+'/'+key);
    assert.ok(messages.description.message.length<=132);
  }
});

test('packaging discovers locale files when the manifest is read from disk', () => {
  const {execFileSync} = require('node:child_process');
  const code = [
    'from pathlib import Path',
    'from scripts.configure_account import release_files',
    'files = release_files(Path("extension").resolve(), {})',
    'assert all("_locales/" + lang + "/messages.json" in files for lang in ("ko", "en"))',
  ].join('\n');
  execFileSync('python3',['-B','-c',code],{cwd:join(__dirname,'..')});
});

test('new tab choices follow the selected language even when loaded before settings', () => {
  const ctx=runtime('ko-KR');
  ctx.URL=URL;
  vm.runInContext(readFileSync(join(extension,'destinations.js'),'utf8'),ctx);
  const {YogiI18n:ui,YogiDestinations:{tabDestinations,startURL}}=ctx;
  const names=()=>['https://example.org/','찾아줘'].map(goal=>tabDestinations(goal,'https://workspace.test/','https://lookup.example/')[0].name);
  assert.deepEqual(names(),['요청한 주소 1 · example.org','새 탭에서 웹 검색 시작']);
  ui.set('en');
  assert.deepEqual(names(),['Requested address 1 · example.org','Search the web in a new tab']);
  assert.equal(startURL('자료를 찾아줘','https://lookup.example/'), 'https://lookup.example/');
  ui.set('ko');
  assert.equal(names()[1],'새 탭에서 웹 검색 시작');
});

const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../extension/voice.js'), 'utf8');

function harness() {
  const sessions = [], spoken = [], asked = [], states = [], timers = new Map();
  let now = 0, id = 0, visible = true;
  const ctx = vm.createContext({
    Date:{now:() => now},
    setTimeout(fn, delay) { timers.set(++id, {at:now + delay, fn}); return id; },
    clearTimeout(key) { timers.delete(key); },
  });
  vm.runInContext(source, ctx);
  const win = {
    isSecureContext:true,
    webkitSpeechRecognition:class {
      constructor() { sessions.push(this); }
      start() { this.onstart(); }
      abort() { this.aborted = true; this.onend(); }
    },
    speechSynthesis: {speak(u) { spoken.push(u); }, cancel() {}, getVoices:() => [{lang:'ko-KR'}]},
    SpeechSynthesisUtterance:class { constructor(text) { this.text = text; } },
  };
  const voice = ctx.YogiVoice.session({
    win, active:() => visible, update:state => states.push(state), maxLength:500,
    ask(text) { asked.push(text); voice.question(text); },
  });
  function tick(ms) {
    const end = now + ms;
    for (;;) {
      const entry = [...timers.entries()].sort((a, b) => a[1].at - b[1].at)[0];
      if (!entry || entry[1].at > end) break;
      const [key, {fn, at}] = entry;
      now = at; timers.delete(key); fn();
    }
    now = end;
  }
  function results(rec, index, ...parts) {
    rec.onresult({resultIndex:index, results:parts.map(text => ({
      isFinal:typeof text === 'string', 0:{transcript:typeof text === 'string' ? text : text.interim},
    }))});
  }
  return {voice, win, sessions, spoken, asked, states, tick, results, hidden() { visible = false; }};
}

test('only an intentional wake at the start opens a question, and a final is consumed once', () => {
  const h = harness();
  assert.equal(h.sessions.length, 0);
  h.voice.toggleMic();
  const rec = h.sessions[0];
  assert.equal(rec.lang, 'ko-KR');
  assert.equal(rec.continuous, true);
  h.results(rec, 0, '아까 요기야 하고 불렀어', '요기서 쉬자');
  h.tick(1500);
  assert.equal(h.asked.length, 0);
  const parts = ['아까 요기야 하고 불렀어', '요기서 쉬자', '요기야, 도움말 어디 있어?'];
  h.results(rec, 2, ...parts);
  h.results(rec, 2, ...parts);
  h.tick(900);
  assert.deepEqual(h.asked, ['도움말 어디 있어?']);
  assert.equal(h.spoken[0].text, h.asked[0]);
  assert.equal(rec.aborted, true);
});

test('wake and question may arrive separately; interim text and pauses between clauses do not send early', () => {
  const h = harness();
  h.voice.toggleMic();
  const rec = h.sessions[0];
  h.results(rec, 0, '요기');
  h.tick(700);
  assert.match(h.states.at(-1).note, /질문을 말씀/);
  h.results(rec, 1, '요기', '검색창에', {interim:'주간'});
  h.tick(1400);
  assert.equal(h.asked.length, 0);
  h.results(rec, 2, '요기', '검색창에', '주간 계획 입력해 줘');
  h.tick(900);
  assert.deepEqual(h.asked, ['검색창에 주간 계획 입력해 줘']);
});

test('narration suspends listening, speaks question then guidance, and ignores its own late echo', () => {
  const h = harness();
  h.voice.toggleMic();
  const rec = h.sessions[0];
  h.results(rec, 0, '요기야, 그래프를 그려 줘');
  h.tick(900);
  h.voice.say('빈 수식칸을 선택하세요.');
  h.results(rec, 1, '요기야, 그래프를 그려 줘', '요기야, 결제해 줘');
  h.spoken[0].onend();
  assert.equal(h.spoken[1].text, '빈 수식칸을 선택하세요.');
  assert.equal(h.sessions.length, 1);
  h.spoken[1].onend();
  assert.equal(h.sessions.length, 2);
  assert.equal(h.asked.length, 1);
});

test('wake expires, 취소 clears the question, and overlong transcripts are never executed', () => {
  const h = harness();
  h.voice.toggleMic();
  const rec = h.sessions[0];
  h.results(rec, 0, '요기야');
  h.tick(11000);
  h.results(rec, 1, '요기야', '로그인 버튼을 눌러줘', '요기야', '취소', '슬라이드 만들어줘', '요기야 ' + '가'.repeat(501));
  h.tick(2000);
  assert.equal(h.asked.length, 0);
  assert.match(h.states.at(-1).note, /너무 길/);
});

test('denied permission and a hidden or closed panel discard pending results and scheduled restarts', () => {
  const h = harness();
  h.voice.toggleMic();
  h.sessions[0].onerror({error:'not-allowed'});
  assert.match(h.states.at(-1).note, /권한/);
  assert.equal(h.states.at(-1).mic, false);
  h.tick(2500);
  assert.equal(h.sessions.length, 1);
  h.voice.toggleMic();
  h.results(h.sessions[1], 0, '요기야, 다음 탭 열어');
  h.hidden(); h.voice.stop(); h.voice.close();
  h.results(h.sessions[1], 1, '요기야, 다음 탭 열어', '계속');
  h.tick(2000);
  assert.deepEqual(h.asked, []);
  assert.equal(h.sessions.length, 2);
});

test('read-aloud works without the microphone, and an explicit mute survives microphone activation', () => {
  const h = harness();
  h.voice.toggleSound();
  h.spoken[0].onend();
  h.voice.question('검색창은 어디 있어?');
  assert.equal(h.spoken[1].text, '검색창은 어디 있어?');
  assert.equal(h.sessions.length, 0);
  h.voice.toggleSound();
  h.voice.toggleMic();
  assert.equal(h.states.at(-1).sound, false);
  h.voice.say('안내');
  assert.equal(h.spoken.length, 2);
});

test('an explicit enable and fold allow wake to reopen the panel, and hiding the tab disables it', () => {
  const h = harness();
  const ctx = vm.createContext({setTimeout, clearTimeout});
  vm.runInContext(source, ctx);
  const classes = new Set();
  const doc = {defaultView:h.win, hidden:false};
  const nodes = Object.fromEntries(['voiceMic','micLabel','voiceSound','voiceNote','voiceFold','voiceReopen','panel'].map(key => [key, {
    setAttribute(name, value) { this[name] = value; }, focus() {},
    classList: {add:k => classes.add(k), remove:k => classes.delete(k)},
  }]));
  const root = {ownerDocument:doc,host:{isConnected:true},querySelector:sel => nodes[sel.slice(1)]};
  const client = ctx.YogiVoice.attach({root, on:(node,event,fn) => { node[event] = fn; }, ask:() => {}, maxLength:500,
    fold:() => classes.add('folded'), unfold:() => classes.delete('folded')});
  nodes.voiceMic.click({isTrusted:false});
  assert.equal(h.sessions.length, 0);
  nodes.voiceMic.click({isTrusted:true});
  nodes.voiceFold.click({isTrusted:true});
  assert.ok(classes.has('folded'));
  h.results(h.sessions[0], 0, '요기야');
  assert.ok(!classes.has('folded'));
  doc.hidden = true;
  doc.visibilitychange();
  assert.equal(nodes.voiceMic['aria-pressed'], 'false');
  assert.equal(h.sessions[0].aborted, true);
  client.close();
});

test('a normal recognition timeout rearms only until the user switches the microphone off', () => {
  const h = harness();
  h.voice.toggleMic();
  const first = h.sessions[0];
  h.tick(950);
  first.onerror({error:'no-speech'});
  first.onend();
  h.tick(350);
  assert.equal(h.sessions.length, 2);
  h.voice.toggleMic();
  h.sessions[1].onend();
  h.tick(1000);
  assert.equal(h.sessions.length, 2);
});

test('pressing the primary mic starts the first request directly, then waits for the next wake word', () => {
  const h = harness();
  h.voice.toggleMic(true);
  h.results(h.sessions[0], 0, '이번 일요일에 도서관이 몇 시에 닫는지 찾아줘');
  h.tick(900);
  assert.deepEqual(h.asked, ['이번 일요일에 도서관이 몇 시에 닫는지 찾아줘']);
  h.spoken[0].onend();
  h.results(h.sessions[1], 0, '옆 사람과 대화 중');
  h.tick(1200);
  assert.equal(h.asked.length, 1);
});

test('repeating the last guidance speaks it without opening the microphone', () => {
  const h = harness();
  h.voice.repeat('자료실 이용 시간을 확인하세요.');
  assert.equal(h.spoken[0].text, '자료실 이용 시간을 확인하세요.');
  assert.equal(h.sessions.length, 0);
  h.spoken[0].onend();
  h.voice.say('다음 자동 안내');
  assert.equal(h.spoken.length, 1);
});

test('selected narration speed applies to replay and defaults safely for stale settings', () => {
  const h = harness();
  h.voice.setRate(0.8);
  h.voice.repeat('천천히 읽어 주세요.');
  assert.equal(h.spoken[0].rate, 0.8);
  h.spoken[0].onend();
  h.voice.setRate(NaN);
  h.voice.repeat('다시요.');
  assert.equal(h.spoken[1].rate, 1);
});

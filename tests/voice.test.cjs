const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = ['narration.js','voice.js'].map(name => fs.readFileSync(path.join(__dirname, '../extension',name), 'utf8')).join('\n');

function harness({literal=false,shared=false,startCapture=async()=>({started:true}),language=''}={}) {
  const sessions = [], spoken = [], asked = [], states = [], wakes=[], timers = new Map();
  let now = 0, id = 0, visible = true;
  const ctx = vm.createContext({
    Date:{now:() => now},
    setTimeout(fn, delay) { timers.set(++id, {at:now + delay, fn}); return id; },
    clearTimeout(key) { timers.delete(key); },
  });
  if (language) {
    for (const name of ['english.js','i18n.js']) vm.runInContext(fs.readFileSync(path.join(__dirname,'../extension',name),'utf8'),ctx);
    ctx.YogiI18n.set(language);
  }
  vm.runInContext(source, ctx);
  const win = {
    isSecureContext:true,
    webkitSpeechRecognition:class {
      constructor() { sessions.push(this); }
      start(track) { this.input = track; this.started = true; this.onstart(); }
      abort() { this.aborted = true; this.onend(); }
    },
    speechSynthesis: {speak(u) { spoken.push(u); }, cancel() {}, getVoices:() => [{lang:'ko-KR',name:'한국어',voiceURI:'local-ko',localService:true}]},
    SpeechSynthesisUtterance:class { constructor(text) { this.text = text; } },
  };
  const transport = [], handoffs = [];
  let uid = 0, url = 'http://example.test/form', siteRequests = 0;
  const microphone = shared && ctx.YogiVoice.sharedMicrophone({
    newId:()=>String(++uid), url:()=>url, visible:()=>visible,
    async send(type,data) {
      transport.push({type,...data});
      if (type === 'voiceCaptureStart') return startCapture(data);
    },
  });
  if (shared) {
    win.isSecureContext = false;
    win.webkitSpeechRecognition = undefined;
    win.document = {permissionsPolicy:{allowsFeature() { throw Error('visited website policy accessed'); }}};
    win.navigator = {mediaDevices:{getUserMedia() { siteRequests++; throw Error('website microphone accessed'); }}};
  }
  const voice = ctx.YogiVoice.session({
    win, active:() => visible, update:state => states.push(state), maxLength:500, literal, microphone,
    openVoicePage:resume=>handoffs.push(resume),
    onWake:() => wakes.push(now),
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
  return {voice, win, sessions, spoken, asked, states, wakes, tick, results, handoffs, transport, microphone,
    get siteRequests(){return siteRequests;}, navigate(next){url=next;}, hidden() { visible = false; }};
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
  h.tick(1600);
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
  h.tick(1600);
  assert.deepEqual(h.asked, ['검색창에 주간 계획 입력해 줘']);
});

test('English listening wakes on the name, honors a spoken cancel and explains silence in English', () => {
  for (const word of ['Cancel','stop.','Never mind']) {
    const h = harness({language:'en'});
    h.voice.toggleMic();
    const rec = h.sessions[0];
    assert.equal(rec.lang,'en-US');
    h.results(rec,0,'Hey Yogi',word);
    h.tick(1600);
    assert.deepEqual(h.asked,[],word);
    h.results(rec,2,'Hey Yogi',word,'Hey Yogi, stop the music on this page');
    h.tick(1600);
    assert.deepEqual(h.asked,['stop the music on this page']);
  }
  const silent = harness({language:'en'});
  silent.voice.toggleMic(true);
  silent.tick(13000);
  assert.ok(silent.states.at(-1).note);
  assert.doesNotMatch(silent.states.at(-1).note,/[가-힣]/u);
});

test('spaced and split Korean calls wake once and submit the command without the name', () => {
  for (const [parts,goal] of [
    [['요','기야, 오늘 일정 찾아줘'],'오늘 일정 찾아줘'],
    [['요기','야, 도서관 찾아줘'],'도서관 찾아줘'],
    [['요 기 야 이번 주 날씨 알려줘'],'이번 주 날씨 알려줘'],
  ]) {
    const h=harness();
    h.voice.toggleMic();
    h.results(h.sessions[0],0,...parts);
    h.tick(1600);
    assert.deepEqual(h.asked,[goal]);
    assert.equal(h.wakes.length,1);
  }
});

test('interim wake is acknowledged immediately and never executes a provisional command', () => {
  const h=harness();
  h.voice.toggleMic();
  const rec=h.sessions[0];
  h.results(rec,0,{interim:'요기 야 도서관 찾아줘'});
  h.tick(2500);
  assert.deepEqual(h.asked,[]);
  assert.equal(h.wakes.length,1);
  h.results(rec,0,'요기야 도서관 운영시간 찾아줘');
  h.tick(1600);
  assert.deepEqual(h.asked,['도서관 운영시간 찾아줘']);
  assert.equal(h.wakes.length,1);
});

test('a wake-word alternative can correct the name but cannot rewrite the goal or wake on unrelated talk', () => {
  const h=harness();
  h.voice.toggleMic();
  const rec=h.sessions[0];
  assert.equal(rec.maxAlternatives,4);
  function withAlternative(best,other) {
    return Object.assign([{transcript:best},{transcript:other}],{isFinal:true});
  }
  const ambient=withAlternative('여기서 쉬자','요기야 검색');
  rec.onresult({resultIndex:0,results:[ambient]});
  const heard=withAlternative('여기야, 부산역 검색','요기야 서울역 검색');
  rec.onresult({resultIndex:1,results:[ambient,heard]});
  h.tick(1600);
  assert.equal(h.wakes.length,1);
  assert.deepEqual(h.asked,['부산역 검색']);
});

test('speech starting before the quiet period elapses holds the command until the next final result', () => {
  const h=harness();
  h.voice.toggleMic();
  const rec=h.sessions[0];
  h.results(rec,0,'요기야 검색창에');
  h.tick(1100);
  rec.onspeechstart();
  h.tick(1800);
  assert.deepEqual(h.asked,[]);
  h.results(rec,1,'요기야 검색창에','주간 계획을 써 줘');
  h.tick(1600);
  assert.deepEqual(h.asked,['검색창에 주간 계획을 써 줘']);
});

test('a network interruption reconnects without losing the wake, but repeated failures stop and remain visible', () => {
  const h=harness();
  h.voice.toggleMic();
  h.results(h.sessions[0],0,'요기야');
  h.sessions[0].onerror({error:'network'});
  h.tick(800);
  h.results(h.sessions[1],0,'미술관 찾아줘');
  h.tick(1600);
  assert.deepEqual(h.asked,['미술관 찾아줘']);
  h.spoken[0].onend();
  let index=2;
  for (const delay of [800,1400,2500]) {
    h.sessions[index++].onerror({error:'network'});
    h.tick(delay);
  }
  assert.equal(h.sessions.length,5);
  assert.equal(h.states.at(-1).mic,false);
  assert.match(h.states.at(-1).note,/연결/);
});

test('narration suspends listening, speaks question then guidance, and ignores its own late echo', () => {
  const h = harness();
  h.voice.toggleMic();
  const rec = h.sessions[0];
  h.results(rec, 0, '요기야, 그래프를 그려 줘');
  h.tick(1600);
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
  h.tick(13000);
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
  h.voice.setSound(true);
  h.voice.question('검색창은 어디 있어?');
  assert.equal(h.spoken[0].text, '검색창은 어디 있어?');
  assert.equal(h.sessions.length, 0);
  h.spoken[0].onend();
  h.voice.setSound(false);
  h.voice.toggleMic();
  assert.equal(h.states.at(-1).sound, false);
  h.voice.say('안내');
  assert.equal(h.spoken.length, 1);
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

test('switching the display language relabels the microphone after the tab was hidden', () => {
  const h = harness();
  const ctx = vm.createContext({setTimeout, clearTimeout});
  for (const name of ['english.js','i18n.js']) vm.runInContext(fs.readFileSync(path.join(__dirname,'../extension',name),'utf8'),ctx);
  vm.runInContext(source, ctx);
  const doc = {defaultView:h.win, hidden:false}, opened = [];
  const nodes = Object.fromEntries(['voiceMic','micLabel','voiceNote','voiceFold','voicePageFallback','yogi-logo'].map(key => [key, {
    setAttribute(name, value) { this[name] = value; }, toggleAttribute() {}, focus() {},
  }]));
  const root = {ownerDocument:doc,host:{isConnected:true},querySelector:sel => nodes[sel.slice(1)]};
  const client = ctx.YogiVoice.attach({root, on:(node,event,fn) => { node[event] = fn; }, ask:() => {}, maxLength:500,
    fold() {}, unfold:() => opened.push(1), fallback() {}});
  // Opening Settings in another tab hides this one before the language changes.
  doc.hidden = true;
  doc.visibilitychange();
  assert.equal(nodes.micLabel.textContent,'말로 부탁하기');
  ctx.YogiI18n.set('en');
  client.refresh();
  assert.equal(nodes.micLabel.textContent,'Speak to Yogi');
  assert.doesNotMatch(nodes['yogi-logo']['aria-label'],/[가-힣]/u);
  doc.hidden = false;
  nodes.voiceMic.click({isTrusted:true});
  client.refresh();
  assert.equal(nodes.micLabel.textContent,'Turn off microphone');
  client.stop('Microphone unavailable.',true);
  const before = opened.length;
  client.refresh();
  assert.equal(nodes.voiceNote.textContent,'Microphone unavailable.');
  assert.equal(nodes.voicePageFallback.hidden,false);
  assert.equal(opened.length,before);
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
  h.tick(1600);
  assert.deepEqual(h.asked, ['이번 일요일에 도서관이 몇 시에 닫는지 찾아줘']);
  h.spoken[0].onend();
  h.results(h.sessions[1], 0, '옆 사람과 대화 중');
  h.tick(1200);
  assert.equal(h.asked.length, 1);
});

function microphone() {
  const tracks = ['audio', 'audio'].map(kind => ({
    kind, readyState:'live', stop() { this.readyState = 'ended'; },
  }));
  return {tracks, getTracks:() => tracks, getAudioTracks:() => tracks};
}

test('explicit microphone audio reaches recognition and ends before speech output and stop', async () => {
  const h = harness(), streams = [];
  h.win.navigator = {mediaDevices:{async getUserMedia(options) {
    assert.equal(options.audio, true);
    const stream = microphone();
    streams.push(stream);
    return stream;
  }}};
  h.voice.toggleMic(true);
  await new Promise(setImmediate);
  assert.equal(h.sessions[0].input, streams[0].tracks[0]);
  h.results(h.sessions[0], 0, '아래로 내려 줘');
  h.tick(1600);
  assert.deepEqual(h.asked, ['아래로 내려 줘']);
  assert.ok(streams[0].tracks.every(t => t.readyState === 'ended'));
  h.spoken[0].onend();
  await new Promise(setImmediate);
  assert.equal(h.sessions[1].input, streams[1].tracks[0]);
  h.voice.close();
  assert.ok(streams[1].tracks.every(t => t.readyState === 'ended'));
});

test('a delayed microphone permission grant cannot restart a stopped session or claim the next one', async () => {
  const h = harness(), grants = [];
  h.win.navigator = {mediaDevices:{getUserMedia() { return new Promise(resolve => grants.push(resolve)); }}};
  h.voice.toggleMic(true);
  h.voice.stop();
  h.voice.toggleMic(true);
  const old = microphone(), current = microphone();
  grants[0](old);
  grants[1](current);
  await new Promise(setImmediate);
  assert.ok(old.tracks.every(t => t.readyState === 'ended'));
  assert.equal(h.sessions[0].started, undefined);
  assert.equal(h.sessions[1].input,current.tracks[0]);
  h.voice.stop();
  assert.ok(current.tracks.every(t => t.readyState === 'ended'));
});

test('denied microphone capture offers the alternative without starting a second recognizer', async () => {
  const h = harness();
  h.win.navigator = {mediaDevices:{async getUserMedia() { throw Object.assign(Error(), {name:'NotAllowedError'}); }}};
  h.voice.toggleMic(true);
  await new Promise(setImmediate);
  h.tick(30000);
  assert.equal(h.sessions.length,1);
  assert.equal(h.sessions[0].started,undefined);
  assert.equal(h.states.at(-1).mic,false);
  assert.equal(h.states.at(-1).fallbackAvailable,true);
  assert.match(h.states.at(-1).note,/권한/);
});

test('a recognizer that never starts and repeated silent restarts have bounded recovery', () => {
  const stuck = harness();
  stuck.win.webkitSpeechRecognition.prototype.start = function() {};
  stuck.voice.toggleMic(true);
  stuck.tick(21000);
  assert.equal(stuck.states.at(-1).mic,false);
  assert.equal(stuck.states.at(-1).fallbackAvailable,true);
  assert.equal(stuck.sessions.length,1);
  const quiet = harness();
  quiet.voice.toggleMic(true);
  quiet.tick(7000);
  quiet.sessions[0].onend();
  quiet.tick(5800);
  assert.equal(quiet.sessions.length,2);
  assert.equal(quiet.states.at(-1).mic,false);
  assert.match(quiet.states.at(-1).note,/말소리/);
  assert.deepEqual(quiet.asked,[]);
});

test('ambiguous Korean calls open a confirmation but never execute a misheard instruction', () => {
  for (const call of ['욕이야 페이지 맨 아래로 내려 줘','여기야']) {
    const h = harness();
    h.voice.toggleMic();
    const rec = h.sessions[0];
    const parts = [call];
    h.results(rec,0,...parts);
    assert.equal(h.wakes.length,1);
    assert.match(h.states.at(-1).note,/네/);
    parts.push('페이지 맨 아래로 내려 줘');
    h.results(rec,1,...parts);
    h.tick(1600);
    assert.deepEqual(h.asked,[]);
    parts.push('네');
    h.results(rec,2,...parts);
    assert.match(h.states.at(-1).note,/질문을 말씀/);
    parts.push('오늘 날씨 찾아 줘');
    h.results(rec,3,...parts);
    h.tick(1600);
    assert.deepEqual(h.asked,['오늘 날씨 찾아 줘']);
  }
  const expired = harness();
  expired.voice.toggleMic();
  expired.results(expired.sessions[0],0,'욕이야');
  expired.tick(6100);
  expired.results(expired.sessions[0],1,'욕이야','네','시설 검색');
  expired.tick(1600);
  assert.deepEqual(expired.asked,[]);
});

test('network retry can use an already available Korean on-device recognizer', async () => {
  const h = harness();
  const Recognition = h.win.webkitSpeechRecognition;
  Recognition.prototype.processLocally = false;
  Recognition.available = async options => {
    assert.deepEqual(Array.from(options.langs), ['ko-KR']);
    assert.equal(options.processLocally, true);
    return 'available';
  };
  h.voice.toggleMic(true);
  await new Promise(setImmediate);
  h.sessions[0].onerror({error:'network'});
  h.tick(700);
  assert.equal(h.sessions[1].processLocally,true);
});

test('dictation returns even command-like words as literal text and releases the microphone once', () => {
  const h=harness({literal:true});
  h.voice.toggleMic(true);
  h.results(h.sessions[0],0,'요기야','취소');
  h.tick(1600);
  assert.deepEqual(h.asked,['요기야 취소']);
  assert.deepEqual(h.wakes,[]);
  assert.equal(h.sessions[0].aborted,true);
  assert.equal(h.states.at(-1).mic,false);
});

test('a page microphone policy immediately directs the user to the alternative without requesting a device', () => {
  const h=harness();
  h.win.document={featurePolicy:{allowsFeature:()=>false}};
  h.win.navigator={mediaDevices:{getUserMedia(){assert.fail('must respect policy');}}};
  h.voice.toggleMic(true);
  assert.equal(h.states.at(-1).fallbackAvailable,true);
  assert.equal(h.states.at(-1).mic,false);
  assert.match(h.states.at(-1).note,/페이지.*제한/);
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

test('changing the read-aloud setting is silent and does not activate the microphone', () => {
  const h=harness();
  h.voice.setSound(true);
  assert.equal(h.spoken.length,0);
  assert.equal(h.sessions.length,0);
  h.voice.say('안내를 시작해요.');
  assert.equal(h.spoken.length,1);
  h.voice.setSound(false);
  h.voice.say('다음 안내');
  assert.equal(h.spoken.length,1);
  assert.equal(h.sessions.length,0);
});


test('websites use the extension microphone even over HTTP; command, narration and wake retain separate capture IDs', async () => {
  const h = harness({shared:true});
  h.voice.toggleMic(true);
  const send = (id,event,data={}) => h.microphone.receive({requestId:id,event,...data});
  const row = (...alternatives) => ({final:true,alternatives});
  assert.equal(h.transport[0].observedURL,'http://example.test/form');
  assert.ok(send('1','start'));
  assert.ok(send('1','result',{resultIndex:0,results:[row('첫 번째')]}));
  assert.ok(send('1','result',{resultIndex:1,results:[row('명령')]}));
  h.tick(1600);
  assert.deepEqual(h.asked,['첫 번째 명령']);
  assert.equal(h.transport.at(-1).type,'voiceCaptureStop');
  assert.equal(send('1','result',{resultIndex:2,results:[row('소리의 메아리')]}),false);
  h.spoken[0].onend();
  assert.ok(send('2','start'));
  assert.ok(send('2','result',{resultIndex:0,results:[row('주변 대화')]}));
  assert.ok(send('2','result',{resultIndex:1,results:[row('여기야, 부산역 검색','요기야 서울역 검색')]}));
  h.tick(1600);
  assert.deepEqual(h.asked,['첫 번째 명령','부산역 검색']);
  assert.deepEqual(h.wakes,[1600]);
  assert.deepEqual(h.handoffs,[]);
  assert.equal(h.siteRequests,0);
});

test('automatic enrollment opens once for a direct request; delayed or revoked permissions never reopen it', async () => {
  let reply;
  const h = harness({shared:true,startCapture:()=>new Promise(resolve=>{reply=resolve;})});
  h.voice.toggleMic(true);
  h.voice.stop();
  reply({permissionRequired:true});
  await new Promise(setImmediate);
  assert.deepEqual(h.handoffs,[]);
  h.voice.toggleMic(true);
  reply({permissionRequired:true});
  await new Promise(setImmediate);
  assert.deepEqual(h.handoffs,[true]);
  assert.equal(h.states.at(-1).mic,false);
  h.voice.resumeWake();
  reply({permissionRequired:true});
  await new Promise(setImmediate);
  assert.deepEqual(h.handoffs,[true]);
  assert.equal(h.states.at(-1).mic,false);
  assert.equal(h.siteRequests,0);
});

test('unavailable offscreen capture uses the foreground window once; late matches after navigation or hiding are rejected', async () => {
  const h = harness({shared:true,startCapture:async()=>({useVoicePage:true})});
  h.voice.toggleMic(true);
  await new Promise(setImmediate);
  assert.deepEqual(h.handoffs,[false]);
  for (const invalidate of [s=>s.hidden(),s=>s.navigate('http://example.test/another-form')]) {
    const s=harness({shared:true,literal:true});
    s.voice.toggleMic(true);
    assert.equal(s.microphone.receive({requestId:'1',event:'listening'}),true);
    invalidate(s);
    assert.equal(s.microphone.receive({requestId:'1',event:'listening'}),false);
    assert.equal(s.microphone.receive({requestId:'1',event:'result',resultIndex:0,
      results:[{final:true,alternatives:['새 입력']}]}),false);
    assert.deepEqual(s.asked,[]);
    assert.equal(s.states.at(-1).mic,false);
    assert.equal(s.transport.at(-1).type,'voiceCaptureStop');
  }
});


test('silent extension recognition rearms for a wake, and losing the microphone owner ends that session', () => {
  const h=harness({shared:true});
  h.voice.toggleMic(false);
  h.microphone.receive({requestId:'1',event:'start'});
  h.tick(1000);
  h.microphone.receive({requestId:'1',event:'error',error:'no-speech'});
  h.tick(310);
  assert.equal(h.transport.at(-1).requestId,'2');
  assert.equal(h.transport.at(-1).type,'voiceCaptureStart');
  h.microphone.receive({requestId:'2',event:'error',error:'aborted'});
  h.tick(20000);
  assert.equal(h.states.at(-1).mic,false);
  assert.equal(h.states.at(-1).fallbackAvailable,false);
  assert.deepEqual(h.asked,[]);
});


test('an engine that requires a visible view opens the extension window only before the first actual start', () => {
  const h=harness({shared:true});
  h.voice.toggleMic(true);
  h.microphone.receive({requestId:'1',event:'error',error:'service-not-allowed'});
  assert.deepEqual(h.handoffs,[false]);
  h.voice.toggleMic(true);
  h.microphone.receive({requestId:'2',event:'start'});
  h.microphone.receive({requestId:'2',event:'error',error:'not-allowed'});
  assert.deepEqual(h.handoffs,[false]);
  assert.equal(h.states.at(-1).mic,false);
});


test('the extension permission dialog can stay open for a minute; the recognition watchdog starts only after the grant', async () => {
  const h=harness();
  let grant;
  h.win.navigator={mediaDevices:{getUserMedia:()=>new Promise(resolve=>{grant=resolve;})}};
  h.voice.toggleMic(true);
  h.tick(65000);
  assert.equal(h.states.at(-1).mic,true);
  assert.equal(h.sessions[0].started,undefined);
  const granted=microphone();
  grant(granted);
  await new Promise(setImmediate);
  assert.equal(h.sessions[0].input,granted.tracks[0]);
  assert.match(h.states.at(-1).note,/듣고 있어요/);
  h.voice.close();
  assert.ok(granted.tracks.every(track=>track.readyState==='ended'));
});


test('pressing the mic keeps a command after an approximate Korean wake word, including split finals', () => {
  const goal='페이지 맨 아래로 내려 줘';
  for (const parts of [['여기야 '+goal],['여기야, '+goal],['여기야',goal]]) {
    const h=harness();
    h.voice.toggleMic(true);
    h.results(h.sessions[0],0,...parts);
    h.tick(1600);
    assert.deepEqual(h.asked,[goal]);
    assert.deepEqual(h.wakes,[]);
  }
  const h=harness({literal:true});
  h.voice.toggleMic(true);
  h.results(h.sessions[0],0,'여기야, '+goal);
  h.tick(1600);
  assert.deepEqual(h.asked,['여기야, '+goal]);
});

test('live guidance and manual replay use the current voice and recover when a Korean voice becomes available', () => {
  const h = harness();
  const eddy = {lang:'ko-KR',name:'Eddy (Korean (South Korea))',voiceURI:'eddy',localService:true};
  const yuna = {lang:'ko-KR',name:'Yuna',voiceURI:'yuna',localService:true};
  h.win.speechSynthesis.getVoices = () => [];
  h.voice.setSound(true); h.voice.say('안내를 시작해요.');
  h.tick(2000);
  assert.equal(h.spoken.length,0);
  assert.equal(h.states.at(-1).sound,true);
  assert.match(h.states.at(-1).note,/한국어 읽기 음성/);
  h.win.speechSynthesis.getVoices = () => [eddy,yuna];
  h.voice.say('안내를 다시 시작해요.');
  assert.equal(h.spoken[0].voice,yuna);
  h.spoken[0].onend();
  h.voice.setVoice('eddy');
  h.voice.repeat('도움말을 여세요.');
  assert.equal(h.spoken[1].voice,eddy);
});

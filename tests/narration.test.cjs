const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const vm = require('node:vm');
const source = readFileSync(require.resolve('../extension/narration.js'), 'utf8');

const voice = (voiceURI, name = voiceURI, extra = {}) => ({
  voiceURI, name, lang:'ko-KR', localService:true, ...extra,
});
const yuna = voice('Yuna');
const eddy = voice('Eddy (Korean (South Korea))');
const premium = voice('device-premium-1', '유나 (프리미엄)', {lang:'ko_KR'});
const cloud = voice('cloud-ko', '한국어', {localService:false});
const english = voice('en', 'English', {lang:'en-US',default:true});

function browser(initial = []) {
  const spoken = [], errors = [], timers = new Map();
  const synth = new EventTarget();
  let list = initial, timerId = 0, canceled = 0, ended = 0, started = 0;
  synth.getVoices = () => list;
  synth.speak = u => { spoken.push(u); };
  synth.cancel = () => { canceled++; };
  const win = {speechSynthesis:synth, SpeechSynthesisUtterance:class {constructor(text) { this.text = text; }}};
  const ctx = vm.createContext({
    setTimeout(fn, ms) { timers.set(++timerId, {fn,ms}); return timerId; },
    clearTimeout(id) { timers.delete(id); },
  });
  vm.runInContext(source, ctx);
  const api = ctx.YogiNarration;
  return {
    api,synth,spoken,errors,
    listen(voiceURI = '') { return api.speak(win,{text:'다음 버튼을 누르세요.',voiceURI,rate:0.8,
      onstart:() => started++, onend:() => ended++, onerror:code => errors.push(code)}); },
    replace(next) { list = next; synth.dispatchEvent(new Event('voiceschanged')); },
    expire() {
      const [id, timer] = [...timers].sort((a,b) => a[1].ms-b[1].ms)[0];
      timers.delete(id); timer.fn();
    },
    get canceled() { return canceled; }, get ended() { return ended; }, get started() { return started; },
    get timers() { return timers.size; },
  };
}

test('automatic narration ranks neutral Korean device voices independently of Chrome enumeration order', () => {
  const h = browser([eddy,english,cloud,yuna,premium,{...yuna}]);
  const sorted = h.api.voices(h.synth);
  assert.equal(sorted.filter(v => v.voiceURI === yuna.voiceURI).length,1);
  assert.equal(h.api.select(sorted),premium);
  assert.equal(h.api.select(sorted,'unknown'),premium);
  assert.equal(sorted.includes(english),false);
  assert.equal(h.api.select(sorted,eddy.voiceURI),eddy);
  assert.equal(h.api.select([cloud,eddy]),null);
  h.listen();
  const u = h.spoken[0];
  assert.equal(u.voice,premium);
  assert.equal(u.lang,premium.lang);
  assert.equal(u.rate,0.8);
  u.onstart(); u.onend();
  assert.equal(h.started,1); assert.equal(h.ended,1); assert.equal(h.timers,0);
});

test('waits for the exact saved voice when Chrome returns partial catalogs', () => {
  const h = browser([]);
  h.listen(yuna.voiceURI);
  h.replace([eddy,english,premium]);
  assert.equal(h.spoken.length,0);
  h.replace([eddy,english,premium,yuna]);
  assert.equal(h.spoken[0].voice,yuna);
  h.replace([english,cloud]);
  assert.equal(h.spoken.length,1);
});

test('an uninstalled choice falls back to a neutral device voice, never to an implicit online voice', () => {
  const h = browser([cloud,yuna,eddy]);
  h.listen('uninstalled-voice');
  h.expire();
  assert.equal(h.spoken[0].voice,yuna);
  const remote = browser([cloud]);
  remote.listen();
  remote.expire();
  assert.deepEqual(remote.errors,['voice-selection-required']);
  assert.equal(remote.spoken.length,0);
  remote.listen(cloud.voiceURI);
  assert.equal(remote.spoken[0].voice,cloud);
});

test('no Korean language yields an actionable error and never speaks with the English default', () => {
  const h = browser([english]);
  h.listen();
  h.expire();
  h.replace([yuna]);
  assert.deepEqual(h.errors,['voice-unavailable']);
  assert.equal(h.spoken.length,0);
  assert.equal(h.timers,0);
});

test('canceling before discovery prevents delayed audio and canceling after start silences stale callbacks', () => {
  const h = browser();
  h.listen().cancel();
  h.replace([yuna]);
  assert.equal(h.spoken.length,0);
  assert.equal(h.canceled,0);
  assert.equal(h.timers,0);
  const audio = h.listen();
  audio.cancel(); audio.cancel();
  h.spoken[0].onstart(); h.spoken[0].onerror({error:'canceled'}); h.spoken[0].onend();
  assert.equal(h.canceled,1); assert.equal(h.started,0); assert.equal(h.ended,0);
  assert.deepEqual(h.errors,[]);
});

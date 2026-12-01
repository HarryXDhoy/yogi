const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const source = name => readFileSync(join(__dirname,'../extension',name),'utf8');
const settled = () => new Promise(resolve => setImmediate(resolve));

function element() {
  return {
    dataset:{}, style:{}, children:[], hidden:false, value:'',
    setAttribute(){}, append(...children){ this.children.push(...children); },
    replaceChildren(...children){ this.children = children; }, addEventListener(){},
  };
}

async function openSettings(permissions = {}, {window = new EventTarget(), saved = {}, unreadable = false, translated = false} = {}) {
  // Simulate opening an old bookmarked connection link after upgrading the extension.
  const row = {provider:'custom', personalModel:true, modelRevision:4, profiles:{custom:{model:'previous-model'}}, ...saved};
  const account = {state:'pro', defaultModel:'included-pro-model'};
  const html = source('settings.html');
  const nodes = new Map(Array.from(html.matchAll(/\bid="([^"]+)"/g), match => [match[1],element()]));
  const changes = [], calls = [];
  const noEvents = {addListener(){}};
  const chrome = {
    storage:{local:{
      setAccessLevel:async()=>{}, set:async changes=>Object.assign(row,changes),
      get:async keys => {
        if (unreadable) throw Error('storage is unavailable');
        return Object.fromEntries([keys].flat().map(k=>[k,structuredClone(row[k])]));
      },
    },onChanged:{addListener:f=>changes.push(f)}},
    permissions:{contains:async()=>false,onAdded:noEvents,onRemoved:noEvents,...permissions},
    runtime:{sendMessage:async msg=>{
      calls.push(msg.type);
      assert.equal(msg.type,'accountStatus');
      return {ok:true,value:{account:{...account},modelRevision:row.modelRevision,info:{provider:'yogi'},includedAI:true,monthlyQuota:true}};
    }},
  };
  const doc = Object.assign(new EventTarget(), {
    body:element(),getElementById:id=>nodes.get(id),querySelector:()=>element(),createElement:element,
  });
  const ctx = vm.createContext({chrome,document:doc,window,location:{hash:'#provider=custom&mode=api'},
    clearTimeout, setTimeout, queueMicrotask, YogiCursor:{create:()=>({idle(){},color(){}})},
  });
  for (const file of [...(translated ? ['english.js','i18n.js'] : []),'config.js','account-ui.js','narration.js','settings.js']) await vm.runInContext(source(file),ctx);
  return {calls, nodes, row, account, doc, ui:ctx.YogiI18n, async change(details) {
    for (const listener of changes) listener(details,'local');
    await settled();
  }};
}

test('existing Pro users get their included AI in settings even with a saved provider and an old connection link',async()=>{
  const app=await openSettings();
  const [status,buttons]=app.nodes.get('account-controls').children;
  assert.equal(status.textContent,'요기 Pro 이용 중');
  assert.equal(app.nodes.has('key'),false);
  assert.equal(app.nodes.has('model-select'),false);
  assert.deepEqual(buttons.children.filter(b=>!b.hidden).map(b=>b.textContent),['로그아웃']);
  await app.change({profiles:{newValue:{custom:{model:'other-personal-model'}}}});
  assert.deepEqual(app.calls,['accountStatus']);
});

test('settings refresh the included model when the server entitlement changes',async()=>{
  const app=await openSettings();
  const [status]=app.nodes.get('account-controls').children;
  app.row.modelRevision++;
  Object.assign(app.account,{state:'free',defaultModel:'included-free-model',monthlyPriceKrw:4900,proAllowance:{limit:70,unit:'tasks'}});
  await app.change({modelRevision:{newValue:app.row.modelRevision}});
  assert.match(status.textContent,/요기 무료.*월 4,900원.*70건/);
  assert.doesNotMatch(status.textContent,/included-(free|pro)-model/);
  assert.deepEqual(app.calls,['accountStatus','accountStatus']);
});

test('the settings usage meter follows a charge in another tab and clears after logout',async()=>{
  const app=await openSettings();
  const summary=app.nodes.get('plan-summary');
  app.account.usage={used:1200,limit:4500,unit:'krw',resetsAt:'2020-05-01T00:00:00Z'};
  await app.change({accountBinding:{newValue:{}}});
  const [amount,meter,period]=summary.children;
  assert.equal(summary.hidden,false);
  assert.equal(amount.textContent,'남은 사용량 73%');
  assert.ok(meter.value>=73 && meter.value<74);
  assert.match(period.textContent,/2020/);
  assert.doesNotMatch(period.textContent,/원/);
  app.account.usage.used=4500;
  await app.change({accountBinding:{newValue:{}}});
  assert.match(period.textContent,/이번 회차의 Pro 사용량을 다 썼어요/);
  assert.equal(amount.textContent,'남은 사용량 0%');
  assert.equal(meter.value,0);
  app.row.modelRevision++;
  app.account.state='signed_out';
  await app.change({modelRevision:{newValue:app.row.modelRevision}});
  assert.equal(summary.hidden,true);
  assert.equal(amount.textContent,'');
});

test('users can grant or revoke access to new sites without enabling the always-visible logo',async()=>{
  let granted=false, allow=false, requestCount=0;
  const permissions={contains:async()=>granted,request:async p=>{
    assert.deepEqual([...p.origins],['http://*/*','https://*/*']);
    requestCount++; granted=allow; return granted;
  },remove:async()=>{granted=false;return true;}};
  const {nodes,row}=await openSettings(permissions), toggle=nodes.get('tab-access');
  assert.equal(requestCount,0);
  toggle.checked=true;await toggle.onchange();assert.equal(toggle.checked,false);
  allow=true;toggle.checked=true;await toggle.onchange();
  assert.equal(toggle.checked,true);
  assert.ok(!row.logoEverywhere);
  toggle.checked=false;await toggle.onchange();
  assert.equal(toggle.checked,false);
  assert.equal(granted,false);
  assert.equal(row.logoEverywhere,false);
});

test('reading settings store text size, speed and speech independently and show changes from another settings tab',async()=>{
  const app=await openSettings();
  for (const [key,value] of [['guideTextSize',22],['speechRate',0.8],['readAloud',true]]) {
    const control=app.nodes.get(key);
    if (key==='readAloud') control.checked=value; else control.value=String(value);
    await control.onchange();
    assert.equal(app.row[key],value);
    assert.equal(control.disabled,false);
  }
  await app.change({readAloud:{newValue:false},speechRate:{newValue:1.15}});
  assert.equal(app.nodes.get('readAloud').checked,false);
  assert.equal(app.nodes.get('speechRate').value,'1.15');
});

function speechEnvironment(voices) {
  const spoken = [];
  const synth = Object.assign(new EventTarget(), {
    getVoices:() => voices,
    speak(utterance) { spoken.push(utterance); utterance.onstart?.(); },
    cancels:0, cancel() { this.cancels++; },
  });
  const window = Object.assign(new EventTarget(), {
    speechSynthesis:synth,
    SpeechSynthesisUtterance:class { constructor(text) { this.text = text; } },
  });
  return {spoken, window, replaceVoices(next) {
    voices = next;
    synth.dispatchEvent(new Event('voiceschanged'));
  }};
}

test('preview sends the chosen Korean voice and rate to the synthesizer even with read-aloud switched off', async () => {
  const installed = {lang:'ko-KR', name:'기본 음성', voiceURI:'local-1', localService:true};
  const online = {lang:'ko-KR', name:'다른 목소리', voiceURI:'remote-2', localService:false};
  const speech = speechEnvironment([installed, online]);
  const {nodes,row,change} = await openSettings({}, {window:speech.window});
  const menu = nodes.get('narrationVoice'), play = nodes.get('narration-preview');
  assert.match(menu.children[0].textContent, /자동 선택.*기본 음성/);
  assert.match(menu.children.find(v=>v.value==='remote-2').textContent, /온라인/);
  menu.value = 'remote-2';
  await menu.onchange();
  assert.equal(row.narrationVoice,'remote-2');
  assert.match(nodes.get('narration-hint').textContent,/음성 서비스/);
  assert.equal(nodes.get('readAloud').checked,false);
  await change({speechRate:{newValue:0.8}});
  play.onclick();
  await settled();
  assert.equal(speech.spoken.length,1);
  assert.equal(speech.spoken[0].voice.voiceURI,'remote-2');
  assert.equal(speech.spoken[0].rate,0.8);
  assert.match(speech.spoken[0].text,/요기/);
  play.onclick();
  assert.equal(play.textContent,'미리 듣기');
  await change({narrationVoice:{newValue:'local-1'}});
  assert.equal(menu.value,'local-1');
});

test('late and missing Korean voices update the settings menu without erasing the previous selection', async () => {
  const saved = {lang:'ko-KR', name:'선택한 음성', voiceURI:'chosen', localService:true};
  const other = {lang:'ko-KR', name:'다른 기기 음성', voiceURI:'other', localService:true};
  const speech = speechEnvironment([]);
  const {nodes,row} = await openSettings({}, {window:speech.window, saved:{narrationVoice:'chosen'}});
  const menu = nodes.get('narrationVoice'), play = nodes.get('narration-preview');
  assert.equal(menu.value,'chosen');
  assert.equal(play.disabled,true);
  speech.replaceVoices([other]);
  assert.match(nodes.get('narration-hint').textContent,/다른 기기 음성/);
  assert.equal(play.disabled,false);
  assert.equal(menu.children.find(v=>v.value==='chosen').disabled,true);
  speech.replaceVoices([other, saved]);
  assert.equal(menu.value,'chosen');
  assert.equal(row.narrationVoice,'chosen');
  assert.equal(menu.children.find(v=>v.value==='chosen').textContent,'선택한 음성');
  speech.window.dispatchEvent(new Event('pagehide'));
});

test('switching away from the settings tab cancels its preview once and does not resume it on return', async () => {
  const voice = {lang:'ko-KR', name:'요기 음성', voiceURI:'ko', localService:true};
  const speech = speechEnvironment([voice]);
  const {nodes, doc} = await openSettings({}, {window:speech.window});
  const preview = nodes.get('narration-preview');
  preview.onclick();
  doc.hidden = true;
  doc.dispatchEvent(new Event('visibilitychange'));
  speech.window.dispatchEvent(new Event('pagehide'));
  assert.equal(speech.window.speechSynthesis.cancels,1);
  assert.equal(preview.textContent,'미리 듣기');
  doc.hidden = false;
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(speech.spoken.length,1);
  preview.onclick();
  assert.equal(speech.spoken.length,2);
  preview.onclick();
});

test('settings that cannot be opened say so instead of showing an empty alert',async()=>{
  const app=await openSettings({}, {unreadable:true});
  const alert=app.nodes.get('settings-error');
  assert.equal(alert.hidden,false);
  assert.equal(alert.textContent,'설정을 열 수 없어요. 확장 프로그램을 다시 불러와 주세요.');
});

test('color names follow a language chosen while settings are open',async()=>{
  const app=await openSettings({}, {translated:true});
  const names=()=>app.nodes.get('presets').children.map(button=>button.title);
  assert.deepEqual(names(),['보라','민트','코랄','파랑','흰색','먹색']);
  app.ui.set('en');
  assert.deepEqual(names(),['Purple','Mint','Coral','Blue','White','Ink']);
  app.ui.set('ko');
  assert.deepEqual(names(),['보라','민트','코랄','파랑','흰색','먹색']);
});

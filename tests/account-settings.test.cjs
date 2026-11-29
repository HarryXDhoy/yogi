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
    setAttribute(){}, append(...children){ this.children.push(...children); }, addEventListener(){},
  };
}

async function openSettings(permissions = {}) {
  // Simulate opening an old bookmarked connection link after upgrading the extension.
  const row = {provider:'custom', personalModel:true, modelRevision:4, profiles:{custom:{model:'previous-model'}}};
  const account = {state:'pro', defaultModel:'included-pro-model'};
  const html = source('settings.html');
  const nodes = new Map(Array.from(html.matchAll(/\bid="([^"]+)"/g), match => [match[1],element()]));
  const changes = [], calls = [];
  const noEvents = {addListener(){}};
  const chrome = {
    storage:{local:{
      setAccessLevel:async()=>{}, set:async changes=>Object.assign(row,changes),
      get:async keys => Object.fromEntries([keys].flat().map(k=>[k,structuredClone(row[k])])),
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
  const ctx = vm.createContext({chrome,document:doc,window:new EventTarget(),location:{hash:'#provider=custom&mode=api'},
    clearTimeout, setTimeout, YogiCursor:{create:()=>({idle(){},color(){}})},
  });
  for (const file of ['config.js','account-ui.js','settings.js']) await vm.runInContext(source(file),ctx);
  return {calls, nodes, row, account, async change(details) {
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
  const [amount,share,meter,period]=summary.children;
  assert.equal(summary.hidden,false);
  assert.equal(amount.textContent,'AI 예산 3,300원 남음');
  assert.equal(share.textContent,'73%');
  assert.equal(meter.value,3300);
  assert.match(period.textContent,/4,500원.*2020/);
  app.account.usage.used=4500;
  await app.change({accountBinding:{newValue:{}}});
  assert.match(amount.textContent,/이번 회차의 Pro AI 예산을 다 썼어요/);
  assert.equal(share.textContent,'0원 남음');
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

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

async function openSettings() {
  // Simulate opening an old bookmarked connection link after upgrading the extension.
  const row = {provider:'custom', personalModel:true, modelRevision:4, profiles:{custom:{model:'previous-model'}}};
  const account = {state:'pro', defaultModel:'included-pro-model'};
  const html = source('settings.html');
  const nodes = new Map(Array.from(html.matchAll(/\bid="([^"]+)"/g), match => [match[1],element()]));
  const changes = [], calls = [];
  const noEvents = {addListener(){}};
  const chrome = {
    storage:{local:{
      setAccessLevel:async()=>{},
      get:async keys => Object.fromEntries([keys].flat().map(k=>[k,structuredClone(row[k])])),
    },onChanged:{addListener:f=>changes.push(f)}},
    permissions:{contains:async()=>false,onAdded:noEvents,onRemoved:noEvents},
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
    clearTimeout, setTimeout, YeopjariCursor:{create:()=>({idle(){},color(){}})},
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
  assert.match(status.textContent,/Pro 이용 중.*상위 AI 포함.*included-pro-model/);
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
  assert.match(status.textContent,/요기 무료.*included-free-model.*월 4,900원.*70건/);
  assert.doesNotMatch(status.textContent,/included-pro-model/);
  assert.deepEqual(app.calls,['accountStatus','accountStatus']);
});

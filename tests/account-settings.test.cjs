const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const source = name => readFileSync(join(__dirname,'../extension',name),'utf8');
const settled = () => new Promise(resolve=>setImmediate(resolve));

async function settings() {
  const row = {accountBinding:{owner:'user-a',session:'login-a',state:'pro'},provider:'custom',profiles:{},
    personalModel:true,modelRevision:4};
  const elements = new Map(), changes=[], messages=[];
  function element(id) {
    if (!elements.has(id)) elements.set(id,{
      value:'',dataset:{},style:{},children:[],options:[],setAttribute(){},append(el){this.children.push(el);},
      replaceChildren(){this.options=[];},add(option){this.options.push(option);},focus(){},
    });
    return elements.get(id);
  }
  const noEvents={addListener(){}};
  const chrome={
    storage:{local:{
      setAccessLevel:async()=>{},
      get:async keys=>Object.fromEntries([keys].flat().map(k=>[k,structuredClone(row[k])])),
    },onChanged:{addListener:f=>changes.push(f)}},
    permissions:{contains:async()=>false,onAdded:noEvents,onRemoved:noEvents},
    runtime:{sendMessage:async msg=>{
      messages.push(msg);
      if(msg.type==='patchProfile')return {ok:true,value:{}};
      if(msg.type==='hasSecret')return {ok:true,value:{hasSecret:false}};
      throw Error('Unexpected '+msg.type);
    }},
  };
  const document={body:{},getElementById:element,querySelector:element,querySelectorAll:()=>[],
    createElement:()=>element(Symbol())};
  const ctx=vm.createContext({chrome,document,window:new EventTarget(),URL,URLSearchParams,
    location:{hash:''},Option:class {constructor(text,value){Object.assign(this,{text,value});}},
    YeopjariCursor:{create:()=>({idle(){},color(){}})},YeopjariProviders:{},
    YogiAccountUI:{bind:(_,opts)=>({check:async()=>opts.onChange({account:{state:row.accountBinding.state},
      info:{provider:row.provider,name:'커스텀 API',model:'model'}})})},
  });
  vm.runInContext(source('config.js'),ctx);
  await vm.runInContext(source('settings.js'),ctx);
  await settled();
  return {row,el:element,messages,changes};
}

test('settings keep queued credential writes tied to the login where the key was entered',async()=>{
  const app=await settings();
  app.el('key').value='test-only-first-user-value';
  await app.el('save').onclick();
  const first=app.messages.find(m=>m.type==='patchProfile');
  assert.equal(first.secret,'test-only-first-user-value');
  assert.equal(first.expectedRevision,4);
  app.messages.length=0;
  app.el('key').value='test-only-stale-value';
  const saving=app.el('save').onclick();
  app.row.accountBinding={owner:'user-b',session:'login-b',state:'pro'};
  app.row.modelRevision=5;
  await saving;await settled();
  assert.equal(app.messages.some(m=>m.type==='patchProfile'),false);
  assert.equal(app.el('key').value,'');
  app.el('key').value='test-only-new-value';
  await app.el('save').onclick();
  const next=app.messages.find(m=>m.type==='patchProfile');
  assert.equal(next.secret,'test-only-new-value');assert.equal(next.expectedRevision,5);
});

test('switching between active Pro accounts clears the unsaved API key even with the same provider and endpoint',async()=>{
  const app=await settings();
  app.el('key').value='test-only-unsaved-value';
  app.row.modelRevision++;
  app.row.accountBinding={owner:'user-b',session:'login-b',state:'pro'};
  for(const listener of app.changes) listener({modelRevision:{newValue:app.row.modelRevision}},'local');
  await settled();
  assert.equal(app.el('key').value,'');
  assert.equal(app.messages.some(m=>m.type==='patchProfile'),false);
});

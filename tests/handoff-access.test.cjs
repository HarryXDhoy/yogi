const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');

const script = readFileSync(join(__dirname,'../extension/handoff-access.js'),'utf8');
async function popup({origin = 'https://docs.example.org', granted = true, verified = granted, expires = false, expiresAfterClick = false, missingTicket = false} = {}) {
  const controls = {'#allow':{hidden:true,disabled:false}, '#status':{}, '#close':{}};
  const messages = [], permissions = [];
  let closed = false;
  const window = {close() { closed = true; }, addEventListener() {}};
  const chrome = {
    runtime:{id:'yogi', async sendMessage(msg) {
      messages.push({...msg});
      if (expires || (expiresAfterClick && msg.type === 'agentAccessFinish')) return {ok:false,message:'이미 끝난 작업이에요.'};
      return {ok:true,value:msg.type === 'agentAccessInfo' ? {origin} : {granted:verified}};
    }},
    permissions:{async request(permission) {
      permissions.push(JSON.parse(JSON.stringify(permission)));
      return granted;
    }},
  };
  vm.runInNewContext(script,{URL,URLSearchParams,window,chrome,document:{querySelector:key=>controls[key]},
    location:new URL('chrome-extension://yogi/handoff-access.html' + (missingTicket ? '' : '?request=ticket'))});
  await new Promise(resolve=>setImmediate(resolve));
  return {allow:controls['#allow'], status:controls['#status'], messages, permissions, closed:()=>closed};
}

test('only a user click requests exactly the verified host and a success closes the permission window',async()=>{
  const ui=await popup();
  assert.equal(ui.allow.hidden,false);
  assert.match(ui.status.textContent,/https:\/\/docs\.example\.org/);
  await ui.allow.onclick({isTrusted:false});
  assert.equal(ui.permissions.length,0);
  const click=ui.allow.onclick({isTrusted:true});
  assert.deepEqual(ui.permissions,[{origins:['https://docs.example.org/*']}]);
  await ui.allow.onclick({isTrusted:true});
  await click;
  assert.deepEqual(ui.messages,[{type:'agentAccessInfo',requestId:'ticket'},
    {type:'agentAccessFinish',requestId:'ticket',granted:true}]);
  assert.equal(ui.closed(),true);
});

test('a declined request tells the worker and leaves the explanation visible',async()=>{
  const ui=await popup({granted:false});
  await ui.allow.onclick({isTrusted:true});
  assert.equal(ui.messages.at(-1).granted,false);
  assert.equal(ui.allow.hidden,true);
  assert.match(ui.status.textContent,/취소/);
  assert.equal(ui.closed(),false);
});

test('a granted permission is acknowledged even if the task expires during the Chrome prompt',async()=>{
  const ui=await popup({expiresAfterClick:true});
  await ui.allow.onclick({isTrusted:true});
  assert.match(ui.status.textContent,/사이트 접근은 허용됐어요/);
  assert.match(ui.status.textContent,/끝난 작업/);
  assert.equal(ui.closed(),false);
});

test('the page stays open when Chrome returned success but the worker cannot verify access',async()=>{
  const ui=await popup({granted:true,verified:false});
  await ui.allow.onclick({isTrusted:true});
  assert.match(ui.status.textContent,/권한을 확인할 수 없어요/);
  assert.equal(ui.closed(),false);
});

test('expired, missing and malformed destinations never offer a Chrome permission prompt',async()=>{
  for (const opts of [{expires:true},{missingTicket:true},{origin:'https://*.example.org'},{origin:'<all_urls>'},
    {origin:'https://docs.example.org/page'},{origin:'https://account:password@example.org'},{origin:'file:///'}]) {
    const ui=await popup(opts);
    assert.equal(ui.allow.hidden,true);
    assert.equal(ui.allow.onclick,undefined);
    assert.equal(ui.permissions.length,0);
    assert.ok(ui.status.textContent);
  }
});

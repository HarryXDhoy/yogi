const test=require('node:test');
const assert=require('node:assert/strict');
const load=()=>import('../supabase/functions/yogi-api/computer.mjs');
const ctx={secret:'a-test-secret',user:'qa-a',task:'task-a',goal:'Draw a shape',turn:1};
const payload={goal:ctx.goal,language:'en',history:[],observation:['Drawing surface']};
const call={id:'cu_123',type:'computer_call',call_id:'call_123',status:'completed',pending_safety_checks:[],actions:[{type:'drag',path:[{x:4,y:5},{x:50,y:50}]}]};
test('computer turns use the native Responses tool and bind the follow-up screenshot to the issued call',async()=>{
  const {computerInput,computerResult}=await load();
  const ask=part=>computerInput({...ctx,payload,part,image:'test-image'});
  const first=await ask({});
  assert.deepEqual(first.request.tools,[{type:'computer'}]);
  assert.equal(first.request.input[0].content[1].type,'input_image');
  const answer=await computerResult({status:'completed',output:[call]},ctx);
  assert.equal(answer.status,'actions');
  const next=await ask({ticket:answer.ticket});
  assert.equal(next.turn,2);
  assert.deepEqual(next.request.input.at(-1),{type:'computer_call_output',call_id:'call_123',output:{type:'computer_screenshot',image_url:'test-image'}});
  for(const overrides of [{user:'someone-else'},{task:'new-task'},{payload:{...payload,goal:'different'}}])
    await assert.rejects(computerInput({...ctx,payload,...overrides,part:{ticket:answer.ticket},image:'x'}),e=>e.code==='invalid');
  const changed=answer.ticket.replace(/^./,c=>c==='a'?'b':'a');
  await assert.rejects(ask({ticket:changed}));
});
test('native safety checks, unsupported actions, and partial output never become pointer input',async()=>{
  const {computerResult}=await load();
  const result=patch=>computerResult({status:'completed',output:[{...call,...patch}]},ctx);
  assert.equal((await result({actions:[{type:'click',x:4,y:5,keys:null}]})).status,'actions');
  await assert.rejects(result({pending_safety_checks:{unexpected:true}}));
  assert.equal((await result({pending_safety_checks:[{id:'s'}]})).status,'blocked');
  for(const action of [{type:'keypress',keys:['CTRL','L']},{type:'drag',path:[{x:-1,y:2},{x:3,y:2}]},{type:'click',x:4,y:5,button:'right'}])
    assert.equal((await result({actions:[action]})).status,'handoff');
  await assert.rejects(computerResult({status:'incomplete',output:[call]},ctx));
});

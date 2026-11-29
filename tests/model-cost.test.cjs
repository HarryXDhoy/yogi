const test = require('node:test');
const assert = require('node:assert/strict');
const modulePath = '../supabase/functions/yogi-api/cost.mjs';

function config(overrides={}) {
  const values={YOGI_PRO_PRICED_MODEL:'operator-model',YOGI_PRO_CONTEXT_TOKENS:'64000',
    YOGI_PRO_INPUT_KRW_PER_MILLION:'125.5',YOGI_PRO_OUTPUT_KRW_PER_MILLION:'812.75',
    YOGI_PRO_CACHED_INPUT_KRW_PER_MILLION:'12.55',...overrides};
  return name=>values[name];
}
const model={model:'operator-model'};

test('paid receipts use micro-won precision, cached prompt tokens and total completion tokens',async()=>{
  const {reserveCost,actualCost,MAX_COMPLETION_TOKENS}=await import(modulePath);
  const env=config();
  const amount=actualCost(env,model,{prompt_tokens:100,completion_tokens:20,total_tokens:120,
    prompt_tokens_details:{cached_tokens:31},completion_tokens_details:{reasoning_tokens:18}});
  assert.equal(amount,Math.ceil(69*125.5+31*12.55+20*812.75));
  const maximum=reserveCost(env,model);
  assert.equal(maximum,64000*125.5+MAX_COMPLETION_TOKENS*812.75);
  assert.equal(actualCost(env,model,{prompt_tokens:64000,completion_tokens:MAX_COMPLETION_TOKENS}),maximum);
  assert.equal(actualCost(config({YOGI_PRO_CACHED_INPUT_KRW_PER_MILLION:'0'}),model,{
    prompt_tokens:12,completion_tokens:0,prompt_tokens_details:{cached_tokens:12}}),0);
});

test('invalid rates or unverified receipts leave no path to unreserved model spend',async()=>{
  const {costReady,reserveCost,actualCost}=await import(modulePath);
  for (const overrides of [{YOGI_PRO_PRICED_MODEL:'previous-model'},{YOGI_PRO_CONTEXT_TOKENS:'NaN'},
    {YOGI_PRO_INPUT_KRW_PER_MILLION:'0'},{YOGI_PRO_OUTPUT_KRW_PER_MILLION:'0.0000001'},
    {YOGI_PRO_CACHED_INPUT_KRW_PER_MILLION:'900'},{YOGI_PRO_INPUT_KRW_PER_MILLION:'999999999',YOGI_PRO_CONTEXT_TOKENS:'99999999'}]) {
    assert.equal(costReady(config(overrides),model),false);
    assert.throws(()=>reserveCost(config(overrides),model),{code:'setup'});
  }
  const base={prompt_tokens:35,completion_tokens:8};
  for (const usage of [null,{}, {...base,prompt_tokens:0},{...base,total_tokens:50},
    {...base,completion_tokens:4097},{...base,prompt_tokens:64001},{...base,prompt_tokens_details:{cached_tokens:36}}]) {
    assert.equal(actualCost(config(),model,usage),null);
  }
});

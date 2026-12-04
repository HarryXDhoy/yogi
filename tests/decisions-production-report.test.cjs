const test=require('node:test');
const assert=require('node:assert/strict');
const {compareActions}=require('./decisions-production-chrome.cjs');

const destination='https://www.iana.org/domains/reserved';
const target='Reserved Domains';
function selection(n,result) {
  const observationId='obs-'+n, requestId='req-'+n, selected='click_candidate_2_1';
  const call={observationId,action:'click',targetId:String(n),target,httpStatus:200,decisionRequired:true,
    responseAt:'2026-12-04T08:00:0'+n+'.000Z',decision:{engine:'decisions',model:'model',selected,requestId}};
  return {call,trace:{observationId,action:'click',targetId:String(n),selected,requestId,result:target+' · '+result}};
}
function fixture(...records) {
  return {calls:records.map(r=>r.call),trace:records.map(r=>r.trace),destinationLinkNames:[target],
    finalPage:{documentId:'arrival',url:destination},navigation:[{documentId:'arrival',url:destination,at:'2026-12-04T08:00:03.000Z'}]};
}

const arrival='Previous page · Read more · www.iana.org · Confirmed the destination address and document.';
const skip='The target was replaced before the action.';
const missed='Expected change not verified. The site did not respond.';

test('attributes independently observed navigation only to the matching selected action',()=>{
  const report=fixture(selection(1,skip),selection(2,arrival));
  compareActions(report);
  assert.equal(report.navigation[0].observationId,'obs-2');
  assert.deepEqual(report.calls.map(c=>c.traceOutcomes),[['skipped'],['observed']]);
});

test('a stale action, an unconfirmed attempt or arbitrary text cannot prove that the click happened',()=>{
  for (const result of [skip,missed,'The model recommended proceeding.']) {
    const report=fixture(selection(1,result));
    assert.throws(()=>compareActions(report));
  }
  const lateRejected=fixture(selection(1,arrival),selection(2,skip));
  assert.throws(()=>compareActions(lateRejected));
});

test('a different target, an old destination document, or arrival before the response cannot count',()=>{
  for (const change of [r=>{r.navigation[0].documentId='old';},r=>{r.destinationLinkNames=['Other'];},
    r=>{r.navigation[0].at='2026-12-04T07:59:59.000Z';},r=>{r.navigation=[];},r=>{r.finalPage.url='https://www.iana.org/other';}]) {
    const report=fixture(selection(1,arrival));
    change(report);
    assert.throws(()=>compareActions(report));
  }
});

// Run explicitly with node tests/list-lookup-chrome.cjs. Use GOOGLE_CHROME_BIN
// for installations outside the usual system location.
const {readFileSync,mkdtempSync,rmSync,existsSync} = require('node:fs');
const {join} = require('node:path');
const {tmpdir} = require('node:os');
const {spawn} = require('node:child_process');
const {createServer} = require('node:http');
const {once} = require('node:events');
const assert = require('node:assert/strict');

const chrome = process.env.GOOGLE_CHROME_BIN || [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome-stable',
  process.env.ProgramFiles && join(process.env.ProgramFiles,'Google/Chrome/Application/chrome.exe'),
].filter(Boolean).find(existsSync);
if (!chrome) throw Error('Set GOOGLE_CHROME_BIN to the installed stable Google Chrome executable.');
const dir=mkdtempSync(join(tmpdir(),'yogi-list-'));
function exercise() {
  const expect=(condition,label)=>{if (!condition) throw Error(label);};
  const page=YogiPageAgent.create();
  page.observe('Find Kim in the volunteer list');
  expect(page.inspectLists('Kim').length===0,'An unopened link must not establish a result');
  document.querySelector('a').click();
  page.observe('Find Kim in the volunteer list');
  const found=page.inspectLists('Kim').find(r=>r.found);
  expect(found?.element.textContent==='Kim' && found.currentMatch(),'Locate the live matching name');
  const missing=page.inspectLists('Lee').find(r=>r.found===false);
  expect(missing?.line.includes('Workshop volunteers') && missing.line.includes('3'),'Name the inspected source and row count');
  found.element.textContent='Kimberly';
  expect(!found.currentMatch(),'Drop a changed source');
  expect(page.inspectLists('Kim').some(r=>r.found===false),'A longer word must not count as a name match');
  const body=document.querySelector('tbody');
  body.lastElementChild.hidden=true;
  expect(!page.inspectLists('Lee').some(r=>r.found===false),'Do not certify a partially hidden list');
  body.lastElementChild.hidden=false;
  body.parentElement.setAttribute('aria-rowcount','100');
  expect(!page.inspectLists('Lee').some(r=>r.found===false),'An incomplete virtual table cannot certify absence');
  body.parentElement.removeAttribute('aria-rowcount');
  const pane=document.querySelector('main');
  pane.style.cssText='height:77px;overflow:auto';
  body.lastElementChild.style.height='180px';
  page.observe('Look for May');
  const partial=page.inspectLists('May');
  expect(!partial.some(r=>r.found===false),'Clipped unread text cannot prove absence');
  pane.style.cssText='';body.lastElementChild.style.height='';
  const pager=document.createElement('nav');pager.setAttribute('aria-label','Pagination');pager.textContent='Next';pane.appendChild(pager);
  expect(!page.inspectLists('Lee').some(r=>r.found===false),'Do not report no match from only one page');
  pager.remove();
  const more=document.createElement('button'); more.textContent='Load more results';pane.append(more);
  expect(!page.inspectLists('Lee').some(r=>r.found===false),'A plain load-more button can hide uninspected entries');
  more.textContent='다음 페이지';
  expect(!page.inspectLists('Lee').some(r=>r.found===false),'A next-page button needs no dedicated navigation wrapper');
  more.remove();
  const search=document.createElement('input');search.type='search';search.value='Another name';pane.prepend(search);
  expect(!page.inspectLists('Lee').some(r=>r.found===false),'A filtered table cannot establish absence');
  search.remove();
  const extra=body.parentElement.cloneNode(true);extra.hidden=true;pane.appendChild(extra);
  expect(!page.inspectLists('Lee').some(r=>r.found===false),'An indistinguishable hidden source remains unchecked');
  extra.remove();
  const long=body.parentElement.cloneNode(false);pane.append(long);
  for (let index=0;index<1005;index++) long.insertRow().insertCell().textContent=index===1004?'Sora':'Participant '+index;
  long.rows[1004].scrollIntoView({block:'center',behavior:'instant'});
  expect(page.inspectLists('Sora').some(r=>r.found && r.element.textContent==='Sora'),'Read a visible entry beyond the first thousand rows');
  long.remove();window.scrollTo({top:0,behavior:'instant'});
  const old=document.querySelector('td');
  old.setAttribute('data-private','1');
  expect(!page.inspectLists('Joanna').some(r=>r.found),'A private cell must not reveal a match');
}
async function runLookups() {
  const main=document.querySelector('main');
  main.style.cssText='';
  const shadowHost=document.body.appendChild(document.createElement('div'));
  const root=shadowHost.attachShadow({mode:'open'}), cursor=YogiCursor.create({root});
  async function run(term,locked) {
    let clicks=0;
    main.innerHTML='<h1>Workshop volunteers</h1><button type="button" aria-expanded="false" aria-controls="members">View participants</button><section id="members" hidden></section>';
    const button=main.querySelector('button'), members=main.querySelector('section');
    members.appendChild(document.querySelector('template').content.cloneNode(true));
    button.onclick=event=>{
      if (document.elementFromPoint(event.clientX,event.clientY)!==button) throw Error('Click missed the live control');
      if (locked) throw Error('The locked list was clicked');
      if (root.querySelector('[pathLength]')?.style.strokeDashoffset!=='0') throw Error('The outline did not reach the current control before clicking');
      clicks++;
      button.setAttribute('aria-expanded','true');
      members.hidden=false;
    };
    const page=YogiPageAgent.create({host:shadowHost});
    const result=await YogiAgentRunner.run({
      goal:'Check whether '+term+' is in Workshop volunteers',runId:'test',page,current:()=>true,
      signal:new AbortController().signal,mode:'browser',allowNewTabs:false,update(){},
      control:(_,go)=>go(),arm:async()=>{},disarm:async()=>{},waitForNavigation:async()=>'stayed',
      point:(hit,answer,signal,stillMatches)=>new Promise((resolve,reject)=>cursor.guide(hit.anchor || hit.element,
        {stillMatches,onArrive:resolve,onLost:()=>reject(Error('Lost source'))})),
      assess:async payload=>({observationId:payload.observationId,...(payload.phase==='intent'
        ? {action:'list_lookup',value:term} : {action:'done',value:payload.observation[0],guide:'Verified'})}),
      decide:async payload=>{
        const id=payload.observationId;
        const source=payload.observation.find(line=>line.startsWith('원문 '));
        if (locked) return {observationId:id,action:'blocked',reason:'Sign-in permission is required to open the list.'};
        if (source) return {observationId:id,action:'done',value:source,guide:'Finished',reason:'Visible list'};
        const open=payload.candidates.find(row=>row.name==='View participants');
        if (!open || !/^\d+$/u.test(open.id)) throw Error('Missing live number for the roster control: '+JSON.stringify(payload));
        return {observationId:id,action:'click',targetId:open.id,value:'',guide:'View participants',reason:'Read the list'};
      },
    });
    if (clicks!==(locked?0:1)) throw Error('Unexpected click count');
    return result;
  }
  try {
    const found=await run('Kim',false);
    if (found.status!=='done' || !found.holdPointer || !found.message.includes('“Kim” 확인')) throw Error('Present lookup failed: '+JSON.stringify(found));
    const absent=await run('Lee',false);
    if (absent.status!=='done' || !absent.message.includes('3개 행') || !absent.message.includes('Workshop volunteers')) throw Error('Absent lookup failed: '+JSON.stringify(absent));
    const locked=await run('Lee',true);
    if (locked.status!=='blocked' || !locked.message.includes('permission')) throw Error('Unopened lookup failed');
  } finally { cursor.destroy(); }
}
const modules=['elements','typing','destinations','agent-keys','page-agent','task-limits','agent-runner','cursor'].map(name=>
  '<script>'+readFileSync(join(__dirname,'../extension',name+'.js'),'utf8').replaceAll('</script','<\\/script')+'</script>').join('\n');
const html='<!doctype html><meta charset=utf-8><title>Community notice</title><main><a href="#participants">Workshop volunteers</a></main>'+
  '<template><table aria-label="Workshop volunteers"><tbody><tr><td>Joanna</td></tr><tr><td>Kim</td></tr><tr><td>Pat</td></tr></tbody></table></template>'+
  '<script>document.querySelector("a").onclick=e=>{e.preventDefault();document.querySelector("main").replaceChildren(document.querySelector("template").content.cloneNode(true))}</script>'+
  modules+'<script>(async()=>{('+exercise.toString()+')();await ('+runLookups.toString()+')()})().then(()=> "passed",e=>String(e.stack)).then(body=>fetch("/result",{method:"POST",body}))</script>';

async function verify() {
  let browser, timer, report;
  const result=new Promise(resolve=>{report=resolve;});
  const server=createServer(async(req,res)=>{
    if (req.method==='POST' && req.url==='/result') {
      const parts=[];
      for await (const part of req) parts.push(part);
      res.end();report(Buffer.concat(parts).toString());
    } else if (req.url==='/') {res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(html);}
    else {res.writeHead(404);res.end();}
  });
  try {
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    browser=spawn(chrome,['--headless','--disable-gpu','--no-first-run','--disable-background-networking',
      '--user-data-dir='+join(dir,'profile'),'http://127.0.0.1:'+server.address().port],{stdio:'ignore'});
    browser.once('error',err=>report(err.message));
    browser.once('exit',code=>report('Chrome exited '+code));
    timer=setTimeout(()=>report('Chrome did not complete the lookup'),30000);
    assert.equal(await result,'passed');
    console.log('Stable Chrome: executed a highlighted click, reported the exact entry or inspected rows, and blocked on an unopened list.');
  } finally {
    clearTimeout(timer);
    if (browser?.pid && browser.exitCode===null) {const gone=once(browser,'exit');browser.kill();await gone;}
    server.close();
    rmSync(dir,{recursive:true,force:true,maxRetries:3});
  }
}
verify().catch(err=>{console.error(err.message);process.exitCode=1;});

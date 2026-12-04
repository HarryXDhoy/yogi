// Run with installed stable Chrome: node tests/decision-elements-chrome.cjs
const assert = require('node:assert/strict');
const {mkdtempSync, cpSync, writeFileSync, rmSync} = require('node:fs');
const {createServer} = require('node:http');
const {once} = require('node:events');
const {tmpdir} = require('node:os');
const {join} = require('node:path');
const {launch, until} = require('./stable-chrome.cjs');

async function run() {
  const dir = mkdtempSync(join(tmpdir(), 'yogi-ax-'));
  const ext = join(dir,'extension');
  const server = createServer((req,res)=>{
    res.setHeader('Content-Type','text/html');
    res.end('<button aria-expanded="false" id="menu">Show details</button><input type="password" aria-label="Password"><script>globalThis.YogiPageAgent={decisionNodes:()=>[document.querySelector("input")]}</script>');
  });
  let browser;
  try {
    server.listen(0,'127.0.0.1'); await once(server,'listening');
    const url = 'http://127.0.0.1:'+server.address().port+'/';
    cpSync(join(__dirname,'../extension'),ext,{recursive:true});
    const manifest = require(join(ext,'manifest.json'));
    manifest.host_permissions.push('http://127.0.0.1/*');
    writeFileSync(join(ext,'manifest.json'),JSON.stringify(manifest));
    browser = launch(join(dir,'profile'),['--headless=new']);
    const {id} = await browser.send('Extensions.loadUnpacked',{path:ext});
    const target = await browser.send('Target.createTarget',{url});
    const page = await browser.attach(target.targetId);
    await until('test page',()=>browser.evaluate(page,'document.readyState==="complete" && !!document.querySelector("button")'));
    const worker = await browser.attach((await until('Yogi worker',async()=>(await browser.targets('service_worker')).find(t=>t.url.startsWith('chrome-extension://'+id+'/')))).targetId);
    await until('worker ready',()=>browser.evaluate(worker,'!!globalThis.chrome?.scripting && !!globalThis.YogiDecisionElements'));
    const observationId = '00000000-0000-4000-8000-000000000001';
    const tabId = await browser.evaluate(worker,`chrome.tabs.query({url:${JSON.stringify(url)}}).then(t=>t[0].id)`);
    const tab = {tabId};
    const inject = (func,args=[])=>browser.evaluate(worker,`chrome.scripting.executeScript({target:${JSON.stringify(tab)},func:${func.toString()},args:${JSON.stringify(args)}}).then(r=>r[0].result)`);
    await browser.evaluate(worker,`chrome.scripting.executeScript({target:${JSON.stringify(tab)},files:['elements.js','destinations.js','typing.js','page-agent.js']}).then(()=>true)`);
    const bind = id=>{
      const page = YogiPageAgent.create({backgroundAllowed:()=>true});
      const frame = page.observe('Show details');
      const row = frame.candidates.find(c=>c.name==='Show details');
      page.bindDecisionTargets(id,frame.candidates);
      return row.id;
    };
    const button = await inject(bind,[observationId]);
    const read = ids=>browser.evaluate(worker,`YogiDecisionElements.read({tab:{id:${tabId}},url:${JSON.stringify(url)}},${JSON.stringify(observationId)},${JSON.stringify(ids)},async()=>{})`);
    const [before] = await read([button,'999999']);
    assert.equal(before.role,'button');
    assert.equal(before.states.expanded,'false');
    const [again] = await read([button]);
    assert.equal(again.nodeId,before.nodeId);
    await browser.evaluate(page,"document.querySelector('button').replaceWith(document.querySelector('button').cloneNode(true))");
    assert.deepEqual(await read([button]),[]);
    const replacement = await inject(bind,[observationId]);
    assert.notEqual((await read([replacement]))[0].nodeId,before.nodeId);
    console.log((await browser.send('Browser.getVersion')).product+' verified AX role, state, node identity across reattachment, replacement and isolated-world ownership.');
  } finally {
    if (browser) await browser.close();
    server.close();
    rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100});
  }
}
run().catch(error=>{console.error(error);process.exitCode=1;});

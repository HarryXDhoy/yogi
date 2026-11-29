// Opt-in component integration, using installed Google Chrome, real public pages
// and the local Codex account. No changes to account configuration or entitlement.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {chromium} = require('playwright-core');
const base=path.resolve(__dirname,'..');
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));

function model(worker,request) {
  return worker.evaluate(async ({payload,layout})=>{
    const data=YogiAgentModel.checked(payload);
    const image=await YogiAgentLayout.render(layout,data.candidates);
    return YeopjariProviders.request({provider:'chatgpt',mode:'subscription'},data,{image});
  },request);
}

async function check(context,browserCDP,id,example) {
  const page=await context.newPage();
  try {
    await page.goto(example.url,{waitUntil:'domcontentloaded',timeout:30000});
    const client=await context.newCDPSession(page);
    const worlds=[];
    client.on('Runtime.executionContextCreated',({context:c})=>worlds.push(c));
    await client.send('Runtime.enable');
    await page.bringToFront();
    const {targetInfos}=await browserCDP.send('Target.getTargets',{filter:[{type:'tab'}]});
    const {targetId}=targetInfos.find(t=>t.url===page.url());
    await browserCDP.send('Extensions.triggerAction',{id,targetId});
    await page.locator('[data-yeopjari]').waitFor({state:'attached'});
    const world=worlds.find(c=>c.name===id || c.origin==='chrome-extension://'+id);
    assert.ok(world,'Installed extension isolated world must be available');
    const contextId=world.id;
    async function evaluate(expression) {
      const r=await client.send('Runtime.evaluate',{expression,contextId,awaitPromise:true,returnByValue:true});
      if(r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    }
    assert.ok(await evaluate('typeof YogiPageAgent==="object" && typeof YogiAgentRunner==="object"'));
    await browserCDP.send('Extensions.triggerAction',{id,targetId});
    await page.locator('[data-yeopjari]').waitFor({state:'detached'});
    const worker=context.serviceWorkers().find(w=>w.url().startsWith('chrome-extension://'+id+'/'));
    assert.ok(worker,'Installed service worker is required');
    await evaluate('('+begin.toString()+')('+JSON.stringify(example.goal)+','+JSON.stringify(example.mode)+')');
    const end=Date.now()+240000;
    let decisions=0,points=0,images=0,approvals=0;
    while(Date.now()<end) {
      const state=await evaluate('({request:live.request,point:live.point,approval:live.approval,result:live.result,error:live.error})');
      if(state.error) throw Error(state.error);
      if(state.result) {
        console.log(example.mode,state.result.status,state.result.evidence || state.result.message,{decisions,points,images,approvals});
        assert.equal(state.result.status,'done',state.result.message);
        assert.ok(decisions>=3);
        await example.verify(page);
        if(example.mode==='ask') {
          assert.ok(approvals>=3);
          assert.equal(approvals,await evaluate('live.executions'));
        }
        if(example.mode==='guide') assert.equal(await evaluate('live.executions'),0);
        return;
      }
      if(state.request) {
        await evaluate('live.request=null');
        const answer=await model(worker,state.request);
        const parsed=answer.reply;
        console.log(example.mode,++decisions,answer.model,parsed.action,parsed.guide);
        if(answer.usedImage) images++;
        await evaluate('live.receive('+JSON.stringify(parsed)+')');
      } else if(state.approval) {
        // A delayed approval must leave the actual page unchanged until released.
        const before=await evaluate('live.executions');await sleep(360);
        assert.equal(await evaluate('live.executions'),before);
        approvals++;await evaluate('live.permit()');
      } else if(state.point && example.mode==='guide') {
        await evaluate('live.point=null');
        const {action,x,y,value}=state.point;
        if(points++===0) {
          // The wrong user click must not count as the instructed action.
          await page.mouse.click(2,2);await sleep(300);
          assert.equal(await evaluate('!!live.request || !!live.result'),false);
        }
        if(action==='click' || action==='focus') await page.mouse.click(x,y);
        else if(action==='scroll') {await page.mouse.move(x,y);await page.mouse.wheel(0,value==='up'?-620:620);}
        else if(['type','replace'].includes(action)) {
          await page.mouse.click(x,y);
          if(action==='replace') await page.keyboard.press('ControlOrMeta+a');
          const split=Math.ceil(value.length/2);
          await page.keyboard.type(value.slice(0,split));
          if(split<value.length) {
            await sleep(350);
            assert.equal(await evaluate('!!live.request || !!live.result'),false,'Partial input cannot advance guidance');
            await page.keyboard.type(value.slice(split));
          }
        } else if(action==='press') await page.keyboard.press(value);
        else throw Error('Unexpected manual action: '+action);
      } else await sleep(70);
    }
    throw Error('No verified completion before timeout');
  } finally {await page.close();}
}

// This function runs in Chrome's isolated world. Only Yogi chooses the action
// and calls its own executor; the harness supplies real user input in guide mode.
function begin(goal,mode) {
  const live=globalThis.live={executions:0}, controller=new AbortController(), signal=controller.signal;
  const host=document.createElement('div');
  Object.assign(host.style,{position:'fixed',inset:'0',pointerEvents:'none',zIndex:'2147483647'});
  document.documentElement.append(host);
  const cursor=YeopjariCursor.create({root:host.attachShadow({mode:'closed'})});
  const page=YogiPageAgent.create({host,signal});
  YogiAgentRunner.run({goal,mode,page,signal,current:()=>document.visibilityState==='visible',
    runId:crypto.randomUUID(),update:()=>{},authorize:(_,step)=>new Promise(resolve=>{
      live.approval=step.action;
      live.permit=()=>{live.approval=null;resolve(true);};
    }),
    arm:()=>{throw Error('Unexpected navigation for this task');},control:(_,execute)=>{live.executions++;return execute();},
    decide(payload,icons,layout) {
      return new Promise(resolve=>{
        live.receive=resolve;
        live.request={payload,layout};
      });
    },
    async point(hit,step) {
      const el=hit.anchor || hit.element;
      if(el!==document.documentElement && el!==document.body)
        await new Promise(resolve=>cursor.guide(el,{text:step.guide,reason:step.reason,onArrive:resolve}));
      const r=el.getBoundingClientRect();
      live.point={action:step.action,value:step.value,x:hit.scroll?160:r.left+r.width/2,y:hit.scroll?180:r.top+r.height/2};
    },
  }).then(result=>{live.result=result;}).catch(e=>{live.error=e.message;});
}
const examples=[
  {mode:'browser',url:'https://www.unitconverters.net/length-converter.html',
    goal:'Kilometer를 From 단위로, Meter를 To 단위로 고르고 From에 2를 넣어 2킬로미터가 몇 미터인지 변환 결과를 확인해줘.',
    async verify(p){assert.match(await p.locator('#ucresult').innerText(),/2[ ,]?000/);assert.equal(await p.locator('#ucfrom').inputValue(),'2');}},
  {mode:'guide',url:'https://www.textfixer.com/tools/alphabetical-order.php',
    goal:'이 페이지에서 내가 직접 Ascii Sorting을 고르고 Reverse Sorting Order도 켜도록 그 순서대로 안내해줘. 두 옵션이 모두 선택되면 끝이야.',
    async verify(p){assert.ok(await p.locator('#sortAscii').isChecked());assert.ok(await p.locator('#reverseSort').isChecked());}},
  {mode:'guide',url:'https://webaim.org/resources/contrastchecker/',
    goal:'내가 직접 Foreground의 Hex Value 입력칸을 000000으로 교체하고, 그다음 Background의 Hex Value를 FF0000으로 교체하도록 안내해줘. 둘 다 바꾼 뒤 대비율을 확인해줘.',
    async verify(p){assert.equal((await p.locator('#Hex1').inputValue()).toUpperCase(),'000000');assert.equal((await p.locator('#Hex0').inputValue()).toUpperCase(),'FF0000');assert.match(await p.locator('#ratio').innerText(),/5\.25/);}},
  {mode:'ask',url:'https://www.textfixer.com/tools/alphabetical-order.php',
    goal:'Ascii Sorting을 고르고 Reverse Sorting Order를 켜고, 정렬 전 원문 입력칸에 pear와 apple을 각각 한 줄에 입력해줘. 실행 전에 이 두 옵션과 입력한 두 줄을 확인하면 끝이야.',
    async verify(p){
      assert.ok(await p.locator('#sortAscii').isChecked());assert.ok(await p.locator('#reverseSort').isChecked());
      assert.equal(await p.locator('#oldText').inputValue(),'pear\napple');
    }},
];
(async()=>{
  const profile=fs.mkdtempSync(path.join(os.tmpdir(),'yogi-guided-'));
  let context;
  try {
    if(process.platform!=='win32') {
      const data=process.platform==='darwin' ? path.join(os.homedir(),'Library/Application Support/Google/Chrome') :
        path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(),'.config'),'google-chrome');
      const file=path.join('NativeMessagingHosts','com.yeopjari.codex.json');
      fs.mkdirSync(path.dirname(path.join(profile,file)),{recursive:true});
      fs.copyFileSync(path.join(data,file),path.join(profile,file));
    }
    context=await chromium.launchPersistentContext(profile,{channel:'chrome',headless:false,
      viewport:{width:1480,height:1000},reducedMotion:'reduce',ignoreDefaultArgs:['--disable-extensions'],
      args:['--enable-unsafe-extension-debugging','--no-first-run','--no-default-browser-check']});
    const cdp=await context.browser().newBrowserCDPSession();
    const {id}=await cdp.send('Extensions.loadUnpacked',{path:path.join(base,'extension')});
    console.log('Installed Google Chrome',context.browser().version(),id);
    for(const example of examples.filter(e=>!process.argv[2] || e.mode===process.argv[2])) {
      try {await check(context,cdp,id,example);} catch(e){console.error(example.mode,e.message);process.exitCode=1;}
    }
  } finally {await context?.close();fs.rmSync(profile,{recursive:true,force:true});}
})().catch(e=>{console.error(e.message);process.exitCode=1;});

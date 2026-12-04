const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {webcrypto} = require('node:crypto');

// In-memory DOM contract doubles. No browser, fixture website, file or HTTP server.
function environment(language = '', {discoverRoots = false} = {}) {
  const location=new URL('https://reading.example/articles/intro'), nodes=[];
  function matches(el,spec) {
    return spec.split(',').some(part=>{
      let s=part.trim();
      if (/^\.[\w-]+$/u.test(s)) return (el.attrs.class||'').split(/\s+/u).includes(s.slice(1));
      if (/\s(?![^[]*\])|>|^\.|:modal/u.test(s)) return false;
      const nots=[...s.matchAll(/:not\(([^)]+)\)/gu)];
      if (nots.some(m=>matches(el,m[1]))) return false;
      s=s.replace(/:not\([^)]+\)/gu,'');
      const tag=/^[a-z][a-z0-9-]*/iu.exec(s)?.[0];
      if (tag && tag!==el.localName) return false;
      const attrs=[...s.matchAll(/\[([\w-]+)(\^?=)?["']?([^\]"']*)["']?\]/gu)];
      return (tag || attrs.length) && attrs.every(([,k,op,v])=>
        op==='='?el.getAttribute(k)===v:op==='^='?el.getAttribute(k)?.startsWith(v):el.hasAttribute(k));
    });
  }
  const document={
    visibilityState:'visible',scrollingElement:null,querySelectorAll:s=>nodes.filter(n=>n.matches(s)),
    querySelector:s=>document.querySelectorAll(s)[0]||null,getElementById:id=>nodes.find(n=>n.id===id),
  };
  function node(tag,text='',attrs={},parent=null) {
    const n={localName:tag,tagName:tag.toUpperCase(),attrs:{...attrs},innerText:text,textContent:text,visible:true,
      isConnected:true,ownerDocument:document,parentElement:parent,children:[],events:[],disabled:false,
      type:attrs.type || (tag==='button'?'submit':tag==='input'?'text':''),selectionStart:0,selectionEnd:0,
      scrollTop:0,scrollHeight:0,clientHeight:0,value:attrs.value||'',tabIndex:Number(attrs.tabindex ?? -1),
      getRootNode:()=>document,getAttributeNames:()=>Object.keys(n.attrs),getAttribute:k=>n.attrs[k]??null,hasAttribute:k=>Object.hasOwn(n.attrs,k),
      matches:s=>matches(n,s),get id(){return n.attrs.id||'';},get name(){return n.attrs.name||'';},
      get href(){return n.attrs.href?new URL(n.attrs.href,location.href).href:'';},
      closest(s){for(let p=this;p;p=p.parentElement) if(p.matches(s)) return p;return null;},
      querySelectorAll(s){return nodes.filter(e=>e!==n&&n.contains(e)&&(s==='*'||e.matches(s)));},
      querySelector(s){return n.querySelectorAll(s)[0]||null;},
      contains(el){for(let p=el;p;p=p.parentElement) if(p===this)return true;return false;},
      getBoundingClientRect(){return n.rect || {left:4,top:4,right:28,bottom:28,width:24,height:24};},
      checkVisibility(){return n.visible;},dispatchEvent(e){n.events.push(e.type);n.handleEvent?.(e);if(e.type==='click') n.onClick?.();},
      click(){n.events.push('click');n.onClick?.();},
      cloneNode(){return {validity:{stepMismatch:false},valueAsNumber:Number(n.value)};},
      get valueAsNumber(){return Number(n.value);},set valueAsNumber(v){n.value=String(v);},
      get previousElementSibling(){return parent?.children[parent.children.indexOf(n)-1];},
      get nextElementSibling(){return parent?.children[parent.children.indexOf(n)+1];},
    };
    nodes.push(n);parent?.children.push(n);return n;
  }
  const elementLibrary = vm.createContext({document});
  vm.runInContext(readFileSync(path.join(__dirname, '../extension/elements.js'),'utf8'), elementLibrary);
  const controls=()=>nodes.filter(n=>n.matches('button,input,textarea,[contenteditable=true],select,a[href],summary,[role=button]'));
  const elements={...elementLibrary.YogiElements,...(discoverRoots?{}:{controls,roots:()=>[document]}),anchor:n=>n.visible?n:null,hitPoint:n=>n.visible?{x:10,y:10}:null,visible:n=>!!n?.isConnected&&n.visible&&!n.disabled,
    label:n=>n.getAttribute('aria-label')||n.innerText,role:n=>n.getAttribute('role')||({input:'textbox',select:'combobox',a:'link',button:'button'}[n.localName]||'textbox'),safeButton:()=>false};
  const typing={surface:n=>n.closest('input,textarea,[contenteditable=true]'),
    allowed:n=>n.matches('input[type=text],input[type=search],textarea,[contenteditable=true]'),
    capture:n=>({el:n,field:n,before:n.value,start:n.selectionStart,end:n.selectionEnd}),
    current:m=>m.el.value===m.before,insert:(m,value)=>{m.el.value=m.before.slice(0,m.start)+value+m.before.slice(m.end);},name:elements.label};
  document.hasFocus=()=>true;document.elementFromPoint=()=>document.hit;
  const context=vm.createContext({location,document,URL,URLSearchParams,Event,AbortController,crypto:webcrypto,
    innerWidth:800,innerHeight:600,devicePixelRatio:2,clearTimeout:clearImmediate,setTimeout:fn=>setImmediate(fn),
    MutationObserver:class {observe(){}disconnect(){}takeRecords(){return [];}},
    getComputedStyle:()=>({display:'block',visibility:'visible',cursor:'default',backgroundImage:'none',maskImage:'none',filter:'none'}),
    YogiElements:elements,YogiTyping:typing,YogiScroll:{move:n=>{n.scrollTop+=20;}}});
  context.window=context;context.MouseEvent=class extends Event {};
  if (language) {
    for (const name of ['english.js','i18n.js']) vm.runInContext(readFileSync(path.join(__dirname,'../extension',name),'utf8'),context);
    context.YogiI18n.set(language);
  }
  vm.runInContext(readFileSync(path.join(__dirname,'../extension/destinations.js'),'utf8'),context);
  vm.runInContext(readFileSync(path.join(__dirname,'../extension/agent-keys.js'),'utf8'),context);
  vm.runInContext(readFileSync(path.join(__dirname,'../extension/page-agent.js'),'utf8'), context);
  return {node,document,context,api:context.YogiPageAgent,page:context.YogiPageAgent.create()};
}

test('each observation discovers page roots once and picks up newly attached components',()=>{
  const {node,api,document}=environment('',{discoverRoots:true});
  const host=node('aside'),component=node('section'),light=node('button','Today',{type:'button'});
  const publicControl=node('button','Tomorrow',{type:'button'}),privateControl=node('button','Yogi settings',{type:'button'});
  const scans=[];
  function queryRoot(name,children) {
    return selector=>{
      if (selector==='*') { scans.push(name);return children; }
      return children.filter(child=>child.matches(selector));
    };
  }
  document.querySelectorAll=queryRoot('document',[host,component,light]);
  host.shadowRoot={host,querySelectorAll:queryRoot('extension',[privateControl])};
  const page=api.create({host});
  assert.ok(page.observe('Find tomorrow').candidates.some(c=>c.name==='Today'));
  assert.deepEqual(scans,['document']);

  component.shadowRoot={host:component,querySelectorAll:queryRoot('component',[publicControl])};
  scans.length=0;
  const next=page.observe('Find tomorrow');
  assert.ok(next.candidates.some(c=>c.name==='Tomorrow'));
  assert.ok(!next.candidates.some(c=>c.name==='Yogi settings'));
  assert.deepEqual(scans,['document','component']);
});

test('a selected control and its fresh candidates use the rendered label without hidden descendants or field values',()=>{
  const {node,api,document}=environment();
  document.body=node('body');
  const label=node('span','공개 이름',{id:'caption'},document.body);
  label.textContent='공개 이름 숨은메모';
  node('span','숨은메모',{},label).visible=false;
  const el=node('button','',{'aria-labelledby':'caption',type:'button'},document.body);
  const input=node('input','',{type:'text','aria-label':'이름',value:'민감한 입력값'},document.body);
  const protectedField=node('input','',{type:'password','aria-label':'별명',value:'비밀값'},document.body);
  assert.equal(api.describeSubject(protectedField),null);
  assert.equal(api.describeSubject(input).name,'이름');
  const info=api.describeSubject(el);
  assert.equal(info.name,'공개 이름');
  const page=api.create({subject:{mode:'locate',read:()=>[{...info,element:el}]}});
  const a=page.observe('어디를 눌러?'), b=page.observe('어디를 눌러?');
  assert.equal(a.candidates[0].name,'공개 이름');
  assert.notEqual(a.candidates[0].id,b.candidates[0].id);
  assert.doesNotMatch(JSON.stringify(b),/숨은메모|민감한 입력값|비밀값/);
  assert.equal(page.resolve(a.candidates[0].id),null);
  assert.equal(page.resolve(b.candidates[0].id).element,el);
});

test('a follow-up explanation identifies the selected label separately from the surrounding heading',()=>{
  const {api}=environment();
  const row={role:'link',name:'IETF',context:'main · The official home of RFCs'};
  const page=api.create({subject:{mode:'explain',read:()=>[row]}});
  const observation=page.observe('지금 선택한 부분이 무엇인지 설명해 줘.');
  assert.equal(observation.evidence[0],'사용자가 선택한 link의 표시 문구 "IETF" | 주변 구역 제목 및 위치 "main · The official home of RFCs"');
  assert.equal(observation.candidates.length,0);
});

test('automated recovery can scroll a visible text-only reader in a fixed page',async()=>{
  const {node,document,context,page}=environment();
  document.scrollingElement=node('html');
  document.body=node('body','',{},document.scrollingElement);
  const pane=node('main','',{'aria-label':'안내서 본문'},document.body);
  const paragraph=node('p','신청 절차는 문서 아래에 있어요.',{},pane);
  pane.clientHeight=300;pane.scrollHeight=1200;
  context.getComputedStyle=el=>({overflowY:el===pane?'auto':'visible'});
  document.hit=paragraph;
  const first=page.observe('안내서에서 신청 절차 찾아줘');
  const row=first.candidates.find(c=>c.role==='scrollbar');
  assert.equal(row.name,'안내서 본문');
  assert.match(row.state,/맨 위, 아래로 가능/);
  assert.equal((await page.execute({id:row.id,action:'scroll',direction:'down'})).changed,true);
  assert.ok(pane.scrollTop>0);
  pane.scrollTop=900;
  const bottom=page.observe().candidates.find(c=>c.role==='scrollbar');
  assert.match(bottom.state,/위로 가능, 맨 아래/);
  const dialog=node('aside','',{'aria-modal':'true'},document.body);
  assert.equal(page.resolve(bottom.id),null);
  delete dialog.attrs['aria-modal'];
  pane.attrs['data-private']='';
  assert.equal(page.observe().candidates.some(c=>c.role==='scrollbar'),false);
});

test('a real local button requires a changed neighboring output; unrelated changes and replay are rejected',async()=>{
  const {node,page}=environment(),area=node('section'),button=node('button','분류별 보기',{type:'button'},area);
  const output=node('output','항목 2개',{},area);
  button.onClick=()=>{output.innerText='항목 3개';};
  let frame=page.observe('분류별 보기');
  const row=frame.candidates[0],key=page.key(row.id);
  assert.deepEqual([...row.actions],['click']);
  const result=await page.execute({id:row.id,action:'click'});
  assert.equal(result.ok,true);assert.match(result.evidence.join(' '),/항목 3개/);
  frame=page.observe('분류별 보기');
  assert.equal(page.resolve(row.id),null);assert.equal(page.key(frame.candidates[0].id),key);
  assert.equal((await page.execute({id:frame.candidates[0].id,action:'click'})).ok,false);
  assert.equal(button.events.length,1);
  const other=node('section'),unrelated=node('output','준비',{},other),dead=node('button','이전 보기',{type:'button'},area);
  dead.onClick=()=>{unrelated.innerText='다른 영역 완료';};
  const c=page.observe('이전 보기').candidates.find(c=>c.name==='이전 보기');
  assert.equal((await page.execute({id:c.id,action:'click'})).changed,false);
});

test('only a live, eligible, observed button gets a scripted navigation checkpoint',()=>{
  const {node,page,api,context}=environment();
  const button=node('button','다음 페이지',{type:'button'});
  node('button','결제하기',{type:'button'});
  const link=node('a','도움말',{href:'https://reading.example/help'});link.href='https://reading.example/help';
  const frame=page.observe('다음 페이지'), id=frame.candidates.find(c=>c.name==='다음 페이지').id;
  assert.ok(page.canArmClick(id));assert.ok(api.canArmClick(id));
  for (const row of frame.candidates.filter(c=>c.id!==id)) assert.equal(api.canArmClick(row.id),false);
  button.disabled=true;assert.equal(api.canArmClick(id),false);button.disabled=false;
  page.observe('다음 페이지');assert.equal(api.canArmClick(id),false);
  const controller=new AbortController(), next=api.create({signal:controller.signal});
  const latest=next.observe('다음 페이지').candidates.find(c=>c.name==='다음 페이지').id;
  assert.ok(api.canArmClick(latest));controller.abort();assert.equal(api.canArmClick(latest),false);
  const url='https://reading.example/articles/2?page=2#contents';
  assert.equal(context.YogiPageAgent.publicNavigationURL(url),url);
  for (const value of ['/relative','https://reading.example/checkout','https://reading.example/#/delete','https://reading.example/?code=one',
    'https://reading.example/#access_token=opaque','https://reading.example/oauth/return','https://user@reading.example/page'])
    assert.equal(api.publicNavigationURL(value),'');
});

test('a verified native search permits opaque hidden defaults only on its exact public result',()=>{
  const {api}=environment(), search='https://reading.example/find?q=cloud';
  const result=search+'&tracking='+'z'.repeat(64);
  assert.equal(api.publicNavigationURL(result),'');
  assert.equal(api.publicNavigationURL(result,search),result);
  for (const url of [result.replace('/find','/login'),result.replace('q=cloud','q=rain'),
    result.replace('reading.example','other.example'),result+'#account',result+'&q=cloud',
    result+'&token=x',result+'&code=x',result+'&state=x',result+'&next=account',
    result+'&value=https%3A%2F%2Fother.example',result+'&action=delete']) {
    assert.equal(api.publicNavigationURL(url,search),'',url);
  }
});

test('a non-submitting wizard button can continue its same-site route, while form submissions and private steps cannot',()=>{
  const {node,page}=environment();
  const form=node('form');
  const next=node('button','다음 화면',{type:'button'},form);
  const submit=node('button','응답 제출',{type:'submit'},form);
  const privateForm=node('form');
  node('input','',{type:'password'},privateForm);
  const privateNext=node('button','계속',{type:'button'},privateForm);
  for (const el of [next,submit,privateNext]) el.form=el.closest('form');
  const frame=page.observe('다음 화면으로 넘어가 줘');
  const issued=el=>frame.candidates.find(c=>c.name===el.innerText)?.id;
  assert.equal(page.canArmClick(issued(next)),true);
  assert.equal(page.canArmClick(issued(submit)),false);
  assert.equal(page.canArmClick(issued(privateNext)),false);
});

test('an ordinary Next gives control back when its form changes to verification or payment',async()=>{
  const {node,page}=environment(),form=node('form');
  const next=node('button','계속',{type:'button'},form);
  // A form-associated field outside the form still participates in the same step.
  const field=node('input','',{type:'text',autocomplete:'off'});
  next.form=field.form=form;form.elements=[next,field];
  const candidate=()=>page.observe('다음 단계로 진행해 줘').candidates.find(c=>c.name==='계속');
  for (const purpose of ['section-login one-time-code','section-card billing CC-NUMBER','username webauthn','transaction-amount']) {
    field.attrs.autocomplete='off';
    const issued=candidate();
    assert.ok(issued.actions.includes('click'));
    field.attrs.autocomplete=purpose;
    assert.equal(page.canArmClick(issued.id),false,purpose);
    assert.equal((await page.execute({id:issued.id,action:'click'})).ok,false,purpose);
    assert.deepEqual([...candidate().actions],[],purpose);
  }
  form.elements=node('input','',{type:'text',name:'elements'},form);
  assert.deepEqual([...candidate().actions],[]);
  assert.equal(next.events.length,0);
});

test('closing an ordinary help dialog stays available but a verification dialog is left to its user',()=>{
  const {node,page}=environment(),dialog=node('div','',{role:'dialog'});
  node('button','닫기',{type:'button'},dialog);
  const close=()=>page.observe('창을 닫아 줘').candidates.find(c=>c.name==='닫기');
  assert.ok(close().actions.includes('click'));
  node('input','',{type:'text',autocomplete:'one-time-code'},dialog);
  assert.deepEqual([...close().actions],[]);
});

test('structural div disclosure, delayed related panel state, stale, aborted and consequential controls',async()=>{
  const {node,page}=environment(),div=node('div','차례',{'aria-expanded':'false','aria-controls':'pane'});
  const panel=node('section','',{id:'pane'});panel.visible=false;
  const hidden=node('button','보이지 않는 버튼');hidden.visible=false;
  node('button','결제하기',{type:'button','aria-label':'다음'});
  div.onClick=()=>{div.attrs['aria-expanded']='true';panel.visible=true;};
  let frame=page.observe('차례를 열어줘'),c=frame.candidates.find(c=>c.name==='차례');
  assert.equal(c.role,'button');assert.ok(c.actions.includes('click'));
  assert.equal(frame.candidates.find(c=>c.name==='다음').actions.length,0);
  assert.ok(!frame.candidates.some(c=>c.name==='보이지 않는 버튼'));
  div.attrs['aria-expanded']='true';assert.equal(page.resolve(c.id),null);
  div.attrs['aria-expanded']='false';
  assert.equal((await page.execute({id:c.id,action:'click'},{signal:AbortSignal.abort()})).ok,false);
  assert.equal((await page.execute({id:c.id,action:'click'})).ok,true);
  assert.equal(div.events.length,1);
});

test('only currently observed harmless hyperlinks navigate, including informational payment documents',async()=>{
  const {node,page,api}=environment();
  const doc=node('a','결제 방법',{href:'/help/articles/payment-methods',target:'_blank'});
  const disabled=node('a','판매자 인증 준비',{href:'/help/verify'});disabled.visible=false;
  const unsafe=node('a','결제 방법',{href:'/checkout'});
  const forwarded=node('a','문서로',{href:'https://127.0.0.1/info'});
  const revoke=node('a','요청 취소',{href:'/article?action=delete'});
  const command=node('a','다른 위치',{href:'javascript:void(0)'});
  assert.equal(api.navigationFor(disabled),null);
  for (const x of [unsafe,forwarded,command,revoke]) assert.equal(api.navigationFor(x),null);
  const c=page.observe('결제 방법 문서를 열어줘').candidates.find(c=>c.name===doc.innerText&&c.actions.includes('click'));
  assert.ok(c);const nav=page.resolve(c.id).navigation;
  assert.equal(nav.newTab,true);
  assert.equal((await page.execute({id:c.id,action:'click'})).ok,false);
  doc.attrs.href='/help/changed';assert.equal(page.resolve(c.id),null);doc.attrs.href='/help/articles/payment-methods';
  assert.equal((await page.execute({id:c.id,action:'click'},{navigation:nav})).navigationPending,true);
  assert.equal(doc.events.length,1);
});

test('GET search target uses the sole local search field and excludes forms with extra data or POST',()=>{
  const {node,api}=environment(),form=node('form','',{role:'search'}),query=node('input','검색창',{type:'search',name:'q'},form);
  const submit=node('button','검색',{type:'submit'},form);
  form.method='get';form.action='https://reading.example/search';form.elements=[query,submit];submit.form=form;query.value='빛 굴절';
  assert.equal(new URL(api.navigationFor(submit).url).searchParams.get('q'),'빛 굴절');
  form.method='post';assert.equal(api.navigationFor(submit),null);form.method='get';
  form.elements.push(node('input','',{name:'csrf',type:'hidden'},form));assert.equal(api.navigationFor(submit),null);
});

test('native search serialization follows successful control order, charset and line endings',()=>{
  const {node,api}=environment(), form=node('form','',{role:'search'});
  const hidden=(name,value,parent=form)=>node('input','',{type:'hidden',name,value},parent);
  const field=node('input','Search',{type:'search',name:'q',value:'clouds'},form);
  const disabled=hidden('excluded','no'), matches=disabled.matches;
  disabled.matches=selector=>selector===':disabled' || matches(selector);
  field.form=form; form.method='get'; form.action='https://reading.example/search';
  form.elements=[hidden('language','en'),disabled,field,hidden('_charset_','old'),
    hidden('line','one\ntwo'),hidden('option','no',node('datalist','',{},form))];
  assert.equal(api.searchNavigation(field).url,form.action+'?q=clouds');
  assert.equal(api.searchNavigation(field,true).url,form.action+'?language=en&q=clouds&_charset_=UTF-8&line=one%0D%0Atwo');
});

test('semantic GET search issues Enter for an alternate query parameter and an unlabeled submit button',async()=>{
  const {node,page,api}=environment(),form=node('form','',{role:'search'});
  const query=node('input','Suche',{type:'text',role:'searchbox',name:'searchTerm'},form);
  const submit=node('button','',{type:'submit'},form);
  form.method='get'; form.action='https://reading.example/de/search';
  query.form=submit.form=form; form.elements=[query,submit];
  query.value='Museum & Park';
  let submitted=0; form.requestSubmit=()=>{submitted++;};
  const {candidates}=page.observe('박물관을 검색해줘');
  const input=candidates.find(c=>c.name==='Suche');
  assert.ok(input.keys.includes('Enter'));
  const nav=page.navigation(input.id,'press','Enter');
  assert.equal(nav.url,'https://reading.example/de/search?searchTerm=Museum+%26+Park');
  assert.equal(api.navigationFor(submit).url,nav.url);
  assert.equal((await page.execute({id:input.id,action:'press',value:'Enter'},{navigation:nav})).navigationPending,true);
  assert.equal(submitted,1);
  query.attrs.name='folio_793'; form.action='https://reading.example/';
  assert.equal(api.searchNavigation(query).url,'https://reading.example/?folio_793=Museum+%26+Park');
  form.action = new URL('/資料/探す', form.action).href;
  const localized = new URL(api.searchNavigation(query).url);
  assert.equal(decodeURIComponent(localized.pathname), '/資料/探す');
  assert.equal(localized.searchParams.get('folio_793'), query.value);
});

test('alternate query parameters require a pure lookup with a single safe field',()=>{
  const {node,api}=environment(),form=node('form','',{role:'search'});
  const field=node('input','Find',{type:'search',name:'fullText'},form);
  const submit=node('button','',{type:'submit'},form);
  form.action='https://reading.example/lookup'; form.method='get'; field.form=submit.form=form;
  form.elements=[field,submit]; field.value='timetable';
  const canSubmit=()=>Boolean(api.searchNavigation(field) || api.navigationFor(submit));
  assert.ok(canSubmit());
  for (const name of ['comment','message','action','email','token','address']) {
    field.attrs.name=name;
    assert.equal(canSubmit(),false,name);
  }
  field.attrs.name='fullText';
  for (const path of ['/post','/api/messages','/checkout','/delete/search','/write']) {
    form.action='https://reading.example'+path;
    assert.equal(canSubmit(),false,path);
  }
  form.action='https://reading.example/lookup';
  field.attrs.dirname='extraValue';
  assert.equal(canSubmit(),false);delete field.attrs.dirname;
  form.elements.push(node('input','',{type:'hidden',name:'token'},form));
  assert.equal(canSubmit(),false);form.elements.pop();
  form.attrs.role='';field.type=field.attrs.type='text';
  assert.equal(canSubmit(),false);
});

test('a same-document TOC scrolls to the live matching heading without a click, hash navigation or clipboard action',async()=>{
  const {node,page,api,context}=environment();
  const label='판매 시작하고 링크 공유하기', nav=node('nav');
  const toc=node('a',label,{href:'#share'},nav);
  const mobile=node('a',label,{href:'#share'},nav);mobile.visible=false;
  const heading=node('h2',label+' #',{id:'share'});
  const permalink=node('a','#',{href:'#share','aria-label':'이 절의 링크 복사'},heading);
  const submit=node('button','링크 공유하기',{type:'button'});
  const placed=(top)=>({left:0,right:300,top,bottom:top+28,width:300,height:28});
  heading.rect=placed(1607);
  const visible=context.YogiElements.visible;
  context.YogiElements.visible=el=>visible(el) && el.getBoundingClientRect().top<context.innerHeight;
  let calls=0;
  heading.scrollIntoView=options=>{calls++;assert.equal(options.block,'center');heading.rect=placed(240);};
  const observe=()=>page.observe('문서에서 해당 절로 이동해줘');
  const frame=observe();
  const jumps=frame.candidates.filter(row=>row.name===label);
  assert.equal(jumps.length,1);
  const row=jumps[0];assert.deepEqual([...row.actions],['click']);
  assert.match(row.state,/제목으로 스크롤/);assert.ok(!frame.evidence.some(line=>line.includes('제목으로 스크롤')));
  assert.deepEqual([...frame.candidates.find(c=>c.name==='이 절의 링크 복사').actions],[]);
  assert.deepEqual([...frame.candidates.find(c=>c.name===submit.innerText).actions],[]);
  assert.equal(page.navigation(row.id,'click'),null);assert.equal(api.navigationFor(toc),null);
  assert.equal((await page.execute({id:row.id,action:'click'},{navigation:{url:toc.href}})).ok,false);
  const result=await page.execute({id:row.id,action:'click'});
  assert.equal(result.ok,true);assert.equal(result.changed,true);assert.ok(!result.navigationPending);
  assert.match(result.evidence.join(),/해당 제목이 화면에 표시/);
  assert.equal(context.location.hash,'');assert.equal(calls,1);
  assert.deepEqual(toc.events,[]);assert.deepEqual(permalink.events,[]);assert.deepEqual(submit.events,[]);
});

test('section jumps reject changed destinations, replaced headings, label mismatch and unverified scrolls',async()=>{
  const {node,page,context}=environment();
  const label='Delete account', link=node('a',label,{href:'#old'},node('nav'));
  const first=node('h2',label,{id:'old'}),replacement=node('h2',label,{id:'new'});
  let calls=0;
  first.scrollIntoView=()=>calls++;replacement.scrollIntoView=()=>calls++;
  const visible=context.YogiElements.visible;
  context.YogiElements.visible=el=>el!==first && el!==replacement && visible(el);
  const row=()=>page.observe('Find the heading').candidates.find(c=>c.name===label);
  let id=row().id;
  link.attrs.href='#new';assert.equal(page.resolve(id),null);
  link.attrs.href='/elsewhere#old';assert.deepEqual([...row().actions],[]);
  link.attrs.href='#old';id=row().id;
  first.attrs.id='replaced';replacement.attrs.id='old';
  assert.equal((await page.execute({id,action:'click'})).ok,false);assert.equal(calls,0);
  replacement.innerText='Something else';assert.deepEqual([...row().actions],[]);
  replacement.innerText=label;
  const result=await page.execute({id:row().id,action:'click'});
  assert.equal(calls,1);assert.equal(result.ok,false);assert.equal(result.changed,false);
  assert.deepEqual(link.events,[]);
});

test('select accepts only a unique enabled option and verifies the live selected value',async()=>{
  const {node,page}=environment(),select=node('select','글꼴');
  select.options=['고딕','명조','숨김','중복','중복'].map((name,i)=>{
    const option=node('option',name,{},select); option.label=name;option.index=i;option.hidden=name==='숨김';
    Object.defineProperty(option,'selected',{get:()=>select.selectedIndex===i});return option;
  });
  select.selectedIndex=0;Object.defineProperty(select,'selectedOptions',{get:()=>[select.options[select.selectedIndex]]});
  const c=page.observe('글꼴').candidates[0];
  assert.equal(page.valueEvidence('명조').length,0);
  assert.ok(page.valueEvidence('고딕').some(line=>line.includes('글꼴') && line.includes('고딕')));
  for (const v of ['숨김','중복','없음']) assert.equal((await page.execute({id:c.id,action:'select',value:v})).ok,false);
  assert.equal((await page.execute({id:c.id,action:'select',value:'명조'})).ok,true);
  assert.deepEqual(select.events,['input','change']);assert.equal(select.selectedIndex,1);
});

test('a switched-away automatic task can finish on its issued element until its grant ends',async()=>{
  const {node,document,api}=environment();
  const slider=node('input','밝기',{type:'range',value:'1',min:'1',max:'9',step:'1'});
  let granted=true;
  const page=api.create({backgroundAllowed:()=>granted});
  const frame=page.observe('밝기를 7로 바꿔 줘');
  document.visibilityState='hidden';
  const result=await page.execute({id:frame.candidates[0].id,action:'select',value:'7'});
  assert.equal(result.changed,true);
  assert.equal(slider.value,'7');
  const next=page.observe('밝기 확인');
  assert.match(next.evidence.join(' '),/현재 값 7/);
  assert.ok(!next.viewportMap);
  assert.equal(page.resolve(frame.candidates[0].id),null);
  granted=false;
  assert.equal(page.resolve(next.candidates[0].id),null);
  assert.equal(page.observe().candidates.length,0);
  assert.equal(api.create().observe().candidates.length,0);
});

test('background text goes directly to the marked field and respects beforeinput cancellation',async()=>{
  const {document,context,node}=environment();
  delete context.YogiTyping;
  context.InputEvent=Event;
  vm.runInContext(readFileSync(path.join(__dirname,'../extension/typing.js'),'utf8'),context);
  const field=node('input','검색창',{type:'search'});
  const other=node('input','다른 입력칸',{type:'text'});
  document.activeElement=other;
  document.visibilityState='hidden';
  const typing=context.YogiTyping;
  field.setRangeText=(text,start,end)=>{ field.value=field.value.slice(0,start)+text+field.value.slice(end); };
  let accept=true;
  field.dispatchEvent=event=>{field.events.push(event.type);return event.type!=='beforeinput' || accept;};
  await assert.rejects(typing.insert(typing.capture(field),'검색'));
  await typing.insert(typing.capture(field),'검색',()=>true);
  assert.equal(field.value,'검색');
  assert.equal(document.activeElement,other);
  assert.equal(other.value,'');
  accept=false;
  await assert.rejects(typing.insert(typing.capture(field),'취소',()=>true));
  assert.deepEqual(field.events,['beforeinput','input','beforeinput']);
  assert.equal(field.value,'검색');
});

test('runner completes from fresh DOM evidence when the tab changes during the first model decision',async()=>{
  const {document,context,node,api}=environment();
  context.TextEncoder=TextEncoder;
  for (const name of ['task-limits','agent-runner']) vm.runInContext(readFileSync(path.join(__dirname,'../extension',name+'.js'),'utf8'),context);
  node('input','밝기',{type:'range',value:'1',min:'1',max:'9',step:'1'});
  const signal=new AbortController().signal;
  const page=api.create({signal,backgroundAllowed:()=>true});
  let steps=0;
  const result=await context.YogiAgentRunner.run({
    goal:'밝기를 7로 바꿔줘',runId:'brightness',page,signal,current:()=>true,
    update(){},point:async()=>{},control:(_kind,action)=>action(),
    decide:async frame=>{
      steps++;
      if (steps===1) {
        document.hidden=true;document.visibilityState='hidden';
        return {action:'select',targetId:frame.candidates.find(row=>row.name==='밝기').id,value:'7',observationId:frame.observationId};
      }
      const evidence=frame.observation.find(text=>text.includes('현재 값 7'));
      assert.ok(evidence);
      return {action:'done',guide:'밝기를 바꿨어요.',value:evidence,observationId:frame.observationId};
    },
  });
  assert.equal(steps,2);
  assert.equal(result.status,'done');
  assert.match(result.evidence,/현재 값 7/);
});

test('range enforces native effective step base and does not snap an invalid request',async()=>{
  const {node,page}=environment(),slider=node('input','밝기',{type:'range',value:'1',max:'12',step:'3'});
  const c=page.observe('밝기').candidates[0];assert.deepEqual({...c.range},{min:1,max:10,step:3});
  for (const v of ['0','5','13','NaN']) assert.equal((await page.execute({id:c.id,action:'select',value:v})).ok,false);
  assert.deepEqual(slider.events,[]);
  const result=await page.execute({id:c.id,action:'select',value:'7'});assert.equal(result.changed,true);assert.match(result.evidence.join(' '),/현재 값 7/);
});

test('existing contents, private fields and generated text removed after verification never enter the observation',async()=>{
  const {node,page}=environment(),input=node('input','검색창',{type:'search'});input.value='사용자의 기존 문장';
  node('input','비밀번호',{type:'password'});node('input','확인',{type:'text',autocomplete:'one-time-code'});
  node('output','team@example.org');
  let frame=page.observe('검색창에 써줘'),c=frame.candidates[0];
  assert.equal(frame.candidates.length,1);assert.doesNotMatch(JSON.stringify(frame),/기존 문장|one-time|example.org/);
  assert.equal((await page.execute({id:c.id,action:'type',value:'점검'},{allowWrite:true})).ok,false);
  const result=await page.execute({id:c.id,action:'type',value:'점검'},{allowWrite:true,allowExisting:true});
  assert.equal(result.ok,true);assert.doesNotMatch(result.evidence.join(' '),/기존 문장|점검/);
  frame=page.observe('검색창에 써줘');assert.match(frame.evidence.join(' '),/입력 확인 점검/);
  input.value='다른 내용';assert.doesNotMatch(JSON.stringify(page.observe('확인')),/점검|다른 내용|기존 문장/);
});

test('rechecks only earlier confirmed controls across scrolling and drops an edited or detached receipt',async()=>{
  const {node,page}=environment();
  const checkbox=node('input','정렬 방향',{type:'checkbox'});
  checkbox.checked=false;checkbox.onClick=()=>{checkbox.checked=true;};
  const input=node('input','원문',{type:'text'});
  let rows=page.observe('옵션과 초안').candidates;
  assert.ok((await page.execute({id:rows.find(c=>c.name==='정렬 방향').id,action:'click'})).ok);
  checkbox.visible=false;checkbox.checkVisibility=()=>true; // rendered, outside the viewport
  rows=page.observe('옵션과 초안').candidates;
  assert.ok(!rows.some(c=>c.name==='정렬 방향'));
  assert.ok((await page.execute({id:rows.find(c=>c.name==='원문').id,action:'type',value:'abc'},{allowWrite:true})).ok);
  assert.match(page.observe('최종 확인').evidence[0],/재확인.*입력 확인 abc.*checked=true/);
  checkbox.checked=false;input.isConnected=false;
  assert.ok(!page.observe('최종 확인').evidence.some(s=>s.includes('checked=true') || s.includes('abc')));
});

test('document evidence reads the rendered portion of long nested list paragraphs across languages',()=>{
  const {node,page,document}=environment();
  const article=node('article'), list=node('ol','',{},article), item=node('li','',{},list);
  const paragraph=node('p','',{},item), emphasis=node('em','',{},paragraph);
  const placed=[];
  function addText(parent,rows) {
    const data=rows.map(([,value])=>value).join('');
    const text={data,length:data.length,nodeType:3,parentElement:parent};
    (parent.childNodes ||= []).push(text);
    let offset=0;
    for (const [top,value,covered] of rows) {
      placed.push({text,top,start:offset,end:offset+value.length,covered});offset+=value.length;
    }
    parent.innerText=data;parent.textContent=data;
    return text;
  }
  document.createRange=()=>{
    let text,start,end;
    const rects=()=>placed.filter(l=>l.text===text && l.start<end && l.end>start).map(l=>{
      const left=10+Math.max(0,start-l.start)*2;
      const width=(Math.min(end,l.end)-Math.max(start,l.start))*2;
      return {left,right:left+width,width,top:l.top,bottom:l.top+16,height:16};
    });
    return {setStart(t,i){text=t;start=i;},setEnd(t,i){assert.equal(t,text);end=i;},getClientRects:rects,
      getBoundingClientRect(){
        const rs=rects(),left=Math.min(...rs.map(r=>r.left)),right=Math.max(...rs.map(r=>r.right));
        const top=Math.min(...rs.map(r=>r.top)),bottom=Math.max(...rs.map(r=>r.bottom));
        return {left,right,width:right-left,top,bottom,height:bottom-top};
      }};
  };
  document.elementFromPoint=(_,y)=>placed.find(l=>!l.covered && y>=l.top && y<l.top+16)?.text.parentElement;
  const middle='Reports completed during the active term can still be distributed after the term ends. ';
  addText(paragraph,[[-45,'Offscreen preamble. '.repeat(12)],[80,middle],[110,'Editor-only overlay text. ',true],[800,'Offscreen appendix. '.repeat(10)]]);
  emphasis.nodeType=1;paragraph.childNodes.push(emphasis);
  addText(emphasis,[[140,'No subsequent fee applies to those completed reports.']]);
  addText(node('li','',{},list),[[180,'Create a separate grant for future reports.']]);
  const protectedParents=[node('form'),node('div','',{'role':'log'}),node('section','',{'data-private':''}),node('nav')];
  for(const parent of protectedParents) {
    const p=node('p','',{},node('article','',{},parent));
    addText(p,[[200,'Confidential fixture material.']]);
  }
  const messages=node('main'), message=node('p','',{},messages);
  addText(message,[[240,'Confidential conversation material.']]);
  node('textarea','',{},messages);
  const facts=[...page.observe('구독이 끝난 뒤에도 예전에 만든 자료를 쓸 수 있을까요?').evidence];
  assert.ok(facts.some(line=>line.includes(middle.trim())),JSON.stringify(facts));
  assert.match(facts.join(' '),/No subsequent fee/);
  assert.match(facts.join(' '),/separate grant/);
  assert.doesNotMatch(facts.join(' '),/Offscreen|overlay|Confidential/);
  assert.ok(facts.every(s=>s.length<=300));assert.equal(new Set(facts).size,facts.length);
});

test('whole-field replace preserves prior user content in auto and supports natural requests in browser mode',async()=>{
  const {node,page}=environment(),search=node('input','검색창',{type:'search'}),memo=node('input','프로젝트 메모',{type:'text'});
  memo.value='기존 메모';
  const frame=()=>page.observe('검색창에 단어를 입력해줘').candidates;
  let rows=frame(),s=rows.find(c=>c.name==='검색창'),m=rows.find(c=>c.name==='프로젝트 메모');
  assert.equal(page.canReplace(m.id,'auto'),false);
  assert.equal(page.canReplace(m.id,'browser','내일 나갈 때 챙길 세 가지 정리해줘'),true);
  assert.equal(page.canReplace(m.id,'browser','프로젝트 메모를 수정해줘'),true);
  assert.equal(page.canReplace(m.id,'ask'),true);
  assert.equal((await page.execute({id:s.id,action:'type',value:'첫째'},{mode:'auto',allowWrite:true})).ok,true);
  rows=frame();s=rows.find(c=>c.name==='검색창');
  assert.equal(page.canReplace(s.id,'auto'),true);
  const result=await page.execute({id:s.id,action:'replace',value:'둘째'},{mode:'auto',allowWrite:true,allowExisting:true});
  assert.equal(result.changed,true);assert.equal(search.value,'둘째');
  s=frame().find(c=>c.name==='검색창'); search.value='사용자가 편집';
  assert.equal(page.canReplace(s.id,'auto'),false);
});

test('implicit GET search Enter uses the exact observed URL and delivers a pending navigation receipt',async()=>{
  const {node,page,api}=environment(),form=node('form','',{role:'search'}),field=node('input','검색창',{type:'search',name:'q'},form);
  const submit=node('button','검색',{type:'submit'},form);form.method='get';form.action='https://reading.example/search';
  form.elements=[field,submit];form.requestSubmit=()=>{form.submitted=true;};field.form=submit.form=form;field.value='굴절';
  const c=page.observe('검색해줘').candidates.find(c=>c.name==='검색창');
  assert.ok(c.keys.includes('Enter'));const nav=page.navigation(c.id,'press','Enter');assert.ok(nav);
  assert.equal((await page.execute({id:c.id,action:'press',value:'Enter'})).ok,false);
  assert.equal((await page.execute({id:c.id,action:'press',value:'Enter'},{navigation:nav})).navigationPending,true);
  assert.equal(form.submitted,true);submit.attrs.formaction='/upload';assert.equal(api.searchNavigation(field),null);
});

test('vision geometry requires a small isolated visible SVG, current IDs and a visible control',()=>{
  const {node,page,document,api}=environment(),b=node('button','',{'aria-label':'메뉴',type:'button'}),svg=node('svg','',{},b);
  const icon=node('path','',{},svg);document.hit=icon;
  let frame=page.observe('메뉴를 열어줘');assert.equal(frame.viewportMap.items.length,1);
  assert.deepEqual([...frame.layoutMap.items[0].rect],[4,4,24,24]);
  assert.equal(frame.viewportMap.items[0].id,frame.candidates[0].id);
  assert.deepEqual(Object.keys(frame.viewportMap.items[0]),['id','rect']);
  assert.ok(api.visualMap(frame.viewportMap.batch,'before','request'));
  document.hit=node('div','가려진 영역');assert.equal(api.visualMap(frame.viewportMap.batch,'after','request'),null);
  assert.equal(page.observe('메뉴').viewportMap,undefined);
  document.hit=icon;node('image','',{},svg);assert.equal(page.observe('메뉴').viewportMap,undefined);
  assert.equal(api.visualMap(frame.viewportMap.batch,'after','request'),null);
});

test('an unlabeled icon keeps its restrictions and reaches local vision in either display language',()=>{
  for (const language of ['','ko','en']) {
    const {node,page,document}=environment(language),b=node('button','',{type:'button'}),svg=node('svg','',{},b);
    document.hit=node('path','',{},svg);
    const frame=page.observe('메뉴를 열어줘');
    assert.equal(frame.candidates.length,1,language);
    // Nothing says what this icon does, so it cannot be pressed before vision describes it.
    assert.deepEqual([...frame.candidates[0].actions],[],language);
    assert.equal(frame.viewportMap?.items.length,1,language);
    b.attrs['aria-haspopup']='menu';
    assert.deepEqual([...page.observe('메뉴를 열어줘').candidates[0].actions],['click'],language);
  }
});

test('confirmed edits and current selections outrank page text in either display language',async()=>{
  for (const language of ['','ko','en']) {
    const {node,page}=environment(language);
    for (let i=0;i<12;i++) node('h2','제목 '+i);
    for (let i=0;i<8;i++) node('output','알림 '+i);
    for (let i=0;i<10;i++) node('input','선택지 '+i,{type:'checkbox'}).checked=false;
    const input=node('input','검색창',{type:'search'});
    node('input','밝기',{type:'range',value:'7',min:'1',max:'9',step:'1'});
    const select=node('select','글꼴');
    select.options=['고딕','명조'].map((label,index)=>({label,index,disabled:false,hidden:false,closest:()=>null,get selected(){return select.selectedIndex===index;}}));
    select.selectedIndex=1;
    Object.defineProperty(select,'selectedOptions',{get:()=>[select.options[select.selectedIndex]]});
    const field=page.observe('검색').candidates.find(c=>c.name==='검색창');
    assert.ok((await page.execute({id:field.id,action:'type',value:'점검'},{allowWrite:true})).ok,language);
    const seen=page.observe('확인').evidence.slice(0,8);
    const expected=language==='en' ? ['검색창 · Input verified 점검','밝기 · Current value 7','글꼴 · Selected 명조'] :
      ['검색창 · 입력 확인 점검','밝기 · 현재 값 7','글꼴 · 선택 명조'];
    for (const line of expected) assert.ok(seen.includes(line),language+' lacks '+line+' in '+seen.join(' | '));
    assert.equal(input.value,'점검');
  }
});

test('auto can draft in a verified empty code surface without executing it, while existing code needs the higher mode',async()=>{
  const {node,page,context}=environment(),editor=node('textarea','',{'aria-label':'소스 코드 편집기'});
  const writes=[];
  context.YogiCodeTask={
    isCodeSurface:el=>el===editor,
    capture:mark=>({mark}),
    prepare:(_text,snapshot)=>snapshot,
    insert:async(result,text)=>{writes.push(text);editor.value=text;},
  };
  const goal='매일 읽을 문장을 표시하는 짧은 예시 하나면 좋겠어';
  let row=page.observe(goal).candidates[0];
  assert.equal(page.canType(row.id,'auto',goal),true);
  const result=await page.execute({id:row.id,action:'type',value:'print("오늘")'},{mode:'auto',allowWrite:true,allowExisting:false});
  assert.equal(result.changed,true);assert.deepEqual(writes,['print("오늘")']);
  row=page.observe(goal).candidates[0];
  assert.equal(page.canType(row.id,'auto',goal),false);assert.equal(page.canType(row.id,'browser',goal),true);
  assert.equal(page.canReplace(row.id,'browser',goal),false);
});

test('typing into an unlabeled text field verifies the exact text and excludes sensitive fields',async()=>{
  const {node,page}=environment();
  const field=node('input','',{type:'text'});
  node('input','',{type:'text',autocomplete:'one-time-code'});
  const goal='Écris un petit bonjour';
  const fields=page.observe(goal).candidates.filter(c=>c.actions.includes('type'));
  assert.equal(fields.length,1);
  const result=await page.execute({id:fields[0].id,action:'type',value:'안녕, Chrome!'},{mode:'auto',allowWrite:true});
  assert.equal(field.value,'안녕, Chrome!');
  assert.equal(result.changed,true);
});

test('the model gets separate caret and end targets and only its issued end target appends',async()=>{
  const {node,page,context}=environment(), editor=node('textarea','',{'aria-label':'Source code editor',value:'existing'});
  const writes=[];
  context.YogiCodeTask={
    isCodeSurface:el=>el===editor,
    capture:mark=>({mark,canAppend:true}),
    prepare:(_text,_snapshot,{append})=>({append,requiresConfirmation:true}),
    insert:async({append},value)=>{writes.push(append);editor.value+=value;},
  };
  const first=page.observe('ajoute à la fin').candidates;
  const end=first.find(row=>row.state.includes('맨 끝'));
  assert.ok(end);assert.notEqual(end.id,first[0].id);
  assert.equal(page.canType(end.id,'auto'),false);
  const result=await page.execute({id:end.id,action:'type',value:' more'},{mode:'browser',allowExisting:true,allowWrite:true});
  assert.equal(result.changed,true);assert.deepEqual(writes,[true]);
  page.observe('continue');
  assert.equal(page.resolve(end.id),null);
});

test('an SVG role=button neither crashes observation nor loses its click (SVG has no innerText or click())',async()=>{
  const {node,page,context}=environment();
  context.window=context;context.MouseEvent=class MouseEvent extends Event {};
  const icon=node('svg','',{role:'button','aria-label':'메뉴'});
  icon.innerText=undefined;icon.click=undefined;
  const c=page.observe('메뉴를 열어줘').candidates.find(c=>c.name==='메뉴');
  assert.ok(c);assert.deepEqual([...c.actions],['click']);
  await page.execute({id:c.id,action:'click'});
  assert.deepEqual(icon.events,['click']);
});

test('an SVG <a> exposes href as an object, so its real target is never skipped by the URL check',()=>{
  // A harmless label over a dangerous target: the old code vetted "[object SVGAnimatedString]" instead.
  const {node,page,api}=environment(),link=node('a','더 보기',{href:'/account/delete'});
  const svgHref={baseVal:'/account/delete',animVal:'/account/delete',toString:()=>'[object SVGAnimatedString]'};
  Object.defineProperty(link,'href',{get:()=>svgHref});
  assert.equal(api.navigationFor(link),null);
  assert.ok(!page.observe('더 보기').candidates.some(c=>c.name==='더 보기'&&c.actions.includes('click')));
});

test('a GET search in a legacy-charset form is not predicted with a UTF-8 URL for non-ASCII text',()=>{
  const {node,api,document}=environment(),form=node('form','',{role:'search'}),query=node('input','검색창',{type:'search',name:'q'},form);
  const submit=node('button','검색',{type:'submit'},form);
  form.method='get';form.action='https://reading.example/search';form.elements=[query,submit];submit.form=form;
  document.characterSet='EUC-KR';
  query.value='빛 굴절';assert.equal(api.navigationFor(submit),null);
  query.value='light';assert.equal(new URL(api.navigationFor(submit).url).searchParams.get('q'),'light');
  form.acceptCharset='utf-8';query.value='빛 굴절';
  assert.equal(new URL(api.navigationFor(submit).url).searchParams.get('q'),'빛 굴절');
});

test('a non-submitting Close can dismiss an authentication modal; only its observed disappearance is accepted',async()=>{
  const {node,page}=environment();
  const dlg=node('div','Sign up to the service',{role:'dialog','aria-label':'Sign up to the service'});
  node('h2','Sign up to the service',{},dlg);
  const field=node('input','Email',{type:'email'},dlg);
  const submit=node('button','Continue',{type:'submit'},dlg);submit.disabled=true;
  const login=node('button','Log in',{type:'button'},dlg);
  const close=node('button','×',{type:'button','aria-label':'Close'},dlg);
  const rows=page.observe('장르별 음악 탐색').candidates;
  assert.deepEqual([...rows.find(c=>c.name==='Close').actions],['click']);
  assert.equal(rows.find(c=>c.name==='Continue'),undefined);
  assert.deepEqual([...rows.find(c=>c.name==='Log in').actions],[]);
  close.onClick=()=>{dlg.isConnected=close.isConnected=field.isConnected=submit.isConnected=login.isConnected=false;};
  const answer=await page.execute({id:rows.find(c=>c.name==='Close').id,action:'click'});
  assert.equal(answer.changed,true);assert.match(answer.evidence.join(),/대화상자가 닫혔어요/);
  assert.equal(close.events.length,1);assert.equal(submit.events.length+login.events.length,0);
});

test('modal dismissal cannot submit, approve, cancel a transaction or discard edits; rechecks before clicking',async()=>{
  const {node,page}=environment();
  const dlg=node('div','Sign up',{role:'dialog','aria-label':'Sign up'});
  const close=node('button','Close',{type:'button'},dlg);
  const id=page.observe('닫기').candidates[0].id;
  for(const unsafe of ['Are you sure?','Delete account','Confirm payment','Discard unsaved changes','정말 이체할까요?']) {
    dlg.innerText=unsafe;
    const result=await page.execute({id,action:'click'});
    assert.equal(result.ok,false);assert.equal(close.events.length,0);
    assert.deepEqual([...page.observe('닫기').candidates[0].actions],[]);
  }
  dlg.innerText='Sign up';
  close.attrs.formaction='/submit';
  assert.deepEqual([...page.observe('닫기').candidates[0].actions],[]);
  delete close.attrs.formaction;
  close.form=node('form');close.form.method='post';close.type='submit';close.attrs.type='submit';
  assert.deepEqual([...page.observe('닫기').candidates[0].actions],[]);
  close.form=null;close.type='button';close.attrs.type='button';
  close.attrs['aria-label']='Close';close.innerText='Delete account';
  assert.deepEqual([...page.observe('닫기').candidates[0].actions],[]);
  close.innerText='Close';
  const draft=node('input','Email',{type:'email'},dlg);
  const open=page.observe('닫기').candidates[0];
  draft.value='unsubmitted draft';
  assert.equal((await page.execute({id:open.id,action:'click'})).ok,false);
  assert.deepEqual([...page.observe('닫기').candidates[0].actions],[]);
  draft.value='';
  node('button','',{type:'button','aria-label':'Confirm payment'},dlg);
  assert.deepEqual([...page.observe('닫기').candidates[0].actions],[]);
  dlg.attrs.role='alertdialog';
  assert.deepEqual([...page.observe('닫기').candidates[0].actions],[]);
});

test('removing only a Close button, changing unrelated text, or replacing the dialog is not dismissal evidence',async()=>{
  for (const kind of ['button','replacement','hidden']) {
    const {node,page}=environment(),dlg=node('div','Sign in',{role:'dialog','aria-label':'Sign in'});
    const close=node('button','닫기',{type:'button'},dlg), output=node('output','시작',{},dlg);
    const row=page.observe('안내를 닫아줘').candidates[0];
    close.onClick=()=>{
      output.innerText='변경됨';
      close.isConnected=false;
      if(kind==='replacement'){
        dlg.isConnected=false;
        node('div','Sign in',{role:'dialog','aria-label':'Sign in'});
      }
      if(kind==='hidden')dlg.visible=false;
    };
    assert.equal((await page.execute({id:row.id,action:'click'})).changed,kind==='hidden');
  }
});

test('only live navigable anchors can be deliberately opened in another tab',()=>{
  const {node,page}=environment();
  const source=node('a','참고 문서',{href:'/reference/info'});
  node('a','상품 결제',{href:'/checkout'});
  const rows=page.observe('자료를 비교해줘').candidates;
  const row=rows.find(c=>c.name==='참고 문서');
  assert.ok(row.actions.includes('open_tab'));
  assert.equal(page.navigation(row.id,'click').newTab,false);
  assert.equal(page.navigation(row.id,'open_tab').newTab,true);
  assert.ok(!rows.find(c=>c.name==='상품 결제')?.actions.includes('open_tab'));
  source.attrs.href='/another/link';
  assert.equal(page.navigation(row.id,'open_tab'),null);
});

test('same-label links expose their declared tab behavior separately from the actions Yogi can perform',()=>{
  const {node,page}=environment();
  const ordinary=node('a','소개',{href:'/about'});
  const external=node('a','소개',{href:'/other',target:'_blank'});
  const overridden=node('a','소개',{href:'/here',target:'_self'});
  node('a','이름 있는 창',{href:'/named',target:'preview'});
  node('summary','도움말');
  for (const inherited of [false,true]) {
    if (inherited) node('base','',{target:'_blank'});
    const frame=page.observe('사이트가 새 탭에서 여는 소개 링크를 찾아줘');
    for (const [element,newTab] of [[ordinary,inherited],[external,true],[overridden,false]]) {
      const row=frame.candidates.find(c=>page.resolve(c.id)?.element===element);
      assert.equal(row.state,newTab ? '링크 기본 동작 · 새 탭에서 열림' : '링크 기본 동작 · 현재 탭에서 열림');
      assert.equal(page.navigation(row.id,'click').newTab,newTab);
      // The site's own new-tab link is followed with its one click, never a second worker-made tab.
      assert.equal(row.actions.includes('open_tab'),!newTab);
      assert.equal(page.navigation(row.id,'open_tab')?.newTab,newTab ? undefined : true);
    }
    assert.ok(frame.candidates.some(c=>c.name==='도움말'));
    assert.ok(frame.candidates.filter(c=>c.name!=='소개').every(c=>!c.state.includes('링크 기본 동작')));
    assert.ok(!frame.evidence.some(line=>line.includes('링크 기본 동작')));
  }
});

test('crowded pages keep visible result controls and open menus for goals in another language',()=>{
  const {node,page}=environment(),nav=node('nav');
  for (let i=1;i<=70;i++) node('a','Category '+i,{href:'/topics/'+i},nav);
  const main=node('main'),list=node('ul','',{},main);
  for (const title of ['Spring workshop','Autumn workshop']) {
    const item=node('li','',{},list);
    node('h2',title,{},item);
    node('a','Read more',{href:'/workshops/'+title.split(' ')[0]},node('div','',{},item));
  }
  const menu=node('div','',{role:'menu'},main);
  node('button','Alphabetical',{type:'button'},menu);
  const rows=page.observe('가을 행사 일정을 찾아줘').candidates;
  assert.equal(rows.length,64);
  assert.ok(rows.some(r=>r.name==='Category 1'));
  assert.ok(rows.some(r=>r.name==='Alphabetical'));
  const more=rows.filter(r=>r.name==='Read more');
  assert.equal(more.length,2);
  assert.match(more[0].context,/Spring workshop/);
  assert.match(more[1].context,/Autumn workshop/);
  assert.ok(page.key(more[0].id)!==page.key(more[1].id));
  assert.equal(page.observe('Autumn workshop').candidates[0].context.split(' / ')[0],'Autumn workshop');
});

test('table actions use their own visible row headers without reading fields or private labels',()=>{
  const {node,page}=environment(),table=node('table');
  for (const [title,attrs] of [['Morning session',{}],['Evening session',{}],['Hidden client',{'data-private':''}]]) {
    const tr=node('tr','',{},table);
    node('th',title,{scope:'row',...attrs},tr);
    node('input','',{type:'text',value:'unpublished draft'},tr);
    node('button','Details',{type:'button'},node('td','',{},tr));
  }
  const frame=page.observe('Show the evening program');
  const rows=frame.candidates.filter(r=>r.name==='Details');
  assert.equal(rows.length,3);
  assert.match(rows[0].context,/Evening session/);
  assert.ok(rows.some(r=>r.context.includes('Morning session')));
  assert.doesNotMatch(JSON.stringify(frame),/Hidden client|unpublished draft/);
});

test('accordion IDs and year tables are readable while card fields and card numbers stay private',()=>{
  const {node,page}=environment();
  for (const [name,id] of [['배송 안내','acc-1'],['교환 안내','faq-acc-toggle'],['자주 묻는 질문','acc-expand'],['카드 칸','cc-number'],['유효기간','billing-cc-exp']])
    node('button',name,{id,type:'button','aria-expanded':'false','aria-controls':'p-'+id});
  for (const text of ['2026 2025 2024 2023','4111 1111 1111 1111']) node('output',text);
  const text=JSON.stringify(page.observe('안내를 열어줘'));
  for (const shown of ['배송 안내','교환 안내','자주 묻는 질문','2026 2025 2024 2023']) assert.ok(text.includes(shown),shown);
  for (const hidden of ['카드 칸','유효기간','4111']) assert.ok(!text.includes(hidden),hidden);
});

test('painted text outside paragraphs is read in page order, while private, covered and written areas stay out',()=>{
  function screen(withComposer) {
    const {node,page,document}=environment(), body=node('body'), placed=[];
    document.body=body;
    let y=10;
    const put=(parent,data,covered=false)=>{
      const el=node('div',data,{},parent);
      const text={data,length:data.length,nodeType:3,parentElement:el};
      el.childNodes=[text];placed.push({text,top:y,covered});y+=18;
      return el;
    };
    document.createRange=()=>{
      let text,start,end;
      const box=()=>{const p=placed.find(l=>l.text===text),left=10+start*2,width=(end-start)*2;
        return {left,right:left+width,width,top:p.top,bottom:p.top+16,height:16};};
      return {setStart(t,i){text=t;start=i;},setEnd(t,i){end=i;},getBoundingClientRect:box,getClientRects:()=>[box()]};
    };
    document.elementFromPoint=(_,top)=>placed.find(l=>!l.covered && top>=l.top && top<l.top+16)?.text.parentElement;
    const card=node('article','',{},body);
    put(card,'고래 책');put(card,'£51.77');put(body,'7.8°');
    put(body,'Covered material',true);put(body,'9,000원 team@example.org');
    for (const [tag,attrs] of [['form',{}],['pre',{}],['nav',{}],['div',{'data-private':''}],['div',{role:'dialog'}]])
      put(node(tag,'',attrs,body),'Confidential material');
    const split=node('li','',{},body);
    for (const part of ['4111','1111','1111','1111']) put(split,part);
    if (withComposer==='message') node('textarea','',{},body);
    if (withComposer==='log') put(node('div','',{role:'log'},body),'Confidential material');
    if (withComposer==='search') node('textarea','',{role:'combobox'},body);
    for (const el of body.querySelectorAll('*')) el.childNodes ||= [];
    return page.observe('가장 싼 책을 찾아줘').evidence.join(' / ');
  }
  for (const kind of ['none','search']) {
    const text=screen(kind);
    assert.ok(text.includes('고래 책 · £51.77 | 7.8°'),text);
    assert.doesNotMatch(text,/Confidential|Covered|example\.org|4111/);
  }
  for (const kind of ['message','log']) assert.doesNotMatch(screen(kind),/7\.8°|Confidential/);
});

test('a destination receipt corroborates a public rendered heading locally without issuing targets from the new page',()=>{
  const {document,node,page,context}=environment();
  const main=node('main'), heading=node('h1','A visible article',{},main);
  const href=new URL('/reference',context.location).href;
  document.title='A visible article | Publisher';
  assert.equal(page.destinationMarker(href),'A visible article');
  heading.visible=false;
  assert.equal(page.destinationMarker(href),'');
  heading.visible=true;
  document.title='A different tab title';
  assert.equal(page.destinationMarker(href),'');
  heading.attrs['data-private']='';
  document.title='A visible article';
  assert.equal(page.destinationMarker(href),'');
  delete heading.attrs['data-private'];
  heading.attrs.id='section';
  const resource=context.location.href;
  assert.equal(page.destinationMarker(resource+'#missing'),'');
  assert.equal(page.destinationMarker(resource+'#section'),'A visible article');
});

test('unknown privacy-marker attributes exclude nested text from observed headings and result readouts', () => {
  const {node, page} = environment();
  const output = node('output', 'private test content');
  node('span', 'private test content', {'data-local-ignore':''}, output);
  const thread = node('div', '', {'data-record-kind':'conversation-entry'});
  node('button','private button', {type:'button'}, thread);
  const readout = node('output','General result');
  const snapshot = page.observe('Show the result');
  assert.ok(JSON.stringify(snapshot.evidence).includes(readout.innerText));
  assert.doesNotMatch(JSON.stringify(snapshot), /private test content|private button/);
});

test('a generic search caption on the submit button keeps Enter available, while consequential captions still remove it',()=>{
  const {node,page,api}=environment(),form=node('form','',{class:'search-the-site'});
  const field=node('input','Search This Site',{type:'search',name:'q'},form);
  const go=node('button','GO',{type:'submit',name:'submit',title:'Submit this Search'},form);
  form.method='get'; form.action='https://reading.example/search/';
  field.form=go.form=form; form.elements=[field,go]; field.value='asyncio';
  let submitted=0; form.requestSubmit=()=>{submitted++;};
  const row=page.observe('asyncio를 검색해줘').candidates.find(c=>c.name==='Search This Site');
  assert.deepEqual([...row.keys],['Enter']);
  assert.equal(page.navigation(row.id,'press','Enter').url,'https://reading.example/search/?q=asyncio');
  // The named button itself stays unavailable: clicking it would add its own name to the request.
  assert.equal(api.navigationFor(go),null);
  for (const title of ['Submit order','Submit this Search and pay','Delete this search','검색 결과 삭제','Send']) {
    go.attrs.title=title;
    assert.equal(api.searchNavigation(field),null,title);
  }
  go.attrs.title='검색어 제출';
  assert.ok(api.searchNavigation(field));
  go.attrs.title='Submit this Search';
  go.attrs.formaction='/upload';
  assert.equal(api.searchNavigation(field),null);
  delete go.attrs.formaction;
  const secret=node('input','',{type:'password',name:'pw'},form);
  secret.form=form; form.elements=[field,go,secret];
  assert.equal(api.searchNavigation(field),null);
});

test('semantic target numbers expire on a new observation or a changed role',()=>{
  const {node,page}=environment();
  const button=node('button','Event details',{type:'button',role:'button'});
  const first=page.observe('Open details').candidates[0];
  assert.match(first.id,/^\d+$/u);
  button.attrs.role='link';
  assert.equal(page.resolve(first.id),null);
  button.attrs.role='button';
  const next=page.observe('Open details').candidates[0];
  assert.notEqual(next.id,first.id);
  assert.equal(page.resolve(first.id),null);
});

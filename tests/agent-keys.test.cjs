const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {randomUUID} = require('node:crypto');

function setup() {
  const location = new URL('https://'+randomUUID()+'.example/'+randomUUID());
  const tree = {activeElement:null};
  const events = [];
  const form = {method:'get',action:new URL('/'+randomUUID(),location).href,elements:[],
    getAttribute:()=>null,querySelector:()=>null,submits:0,requestSubmit(){this.submits++;}};
  function node(tag, attrs={}) {
    const el = {tagName:tag.toUpperCase(),attrs,isConnected:true,visible:true,innerText:attrs.label || '',
      type:attrs.type || '',name:attrs.name || '',value:attrs.value || '',child:null,
      getAttribute:k=>attrs[k] ?? null,hasAttribute:k=>Object.hasOwn(attrs,k),
      getRootNode:()=>tree,querySelector:()=>null,
      closest:s=>el.disabledContainer && s.includes('[aria-disabled=true]') ? {} : null,
      contains:n=>n===el || (!!el.child && n===el.child),
      matches:selector=>selector.split(',').some(s=>s===tag || s===tag+'[type='+el.type+']' ||
        s==='[role='+attrs.role+']' || (s==='input:not([type])' && tag==='input' && !el.type)),
      focus(options){el.focused=options;tree.activeElement=el;},
      dispatchEvent(event){events.push({el,event});return true;},
    };
    return el;
  }
  class KeyboardEvent {
    constructor(type,init) {Object.assign(this,{type,...init});}
  }
  const ctx=vm.createContext({location,URL,URLSearchParams,KeyboardEvent,
    YogiElements:{visible:el=>el.visible,label:el=>el.innerText}});
  for(const filename of ['destinations.js','page-agent.js','agent-keys.js'])
    vm.runInContext(fs.readFileSync(path.join(__dirname,'../extension',filename),'utf8'),ctx,{filename});
  return {api:ctx.YogiAgentKeys,tree,events,node,form};
}

test('Enter submits one validated, visible, same-origin GET search using native requestSubmit',()=>{
  const {api,events,node,form}=setup(), field=node('input',{type:'search',name:'q',value:'grün blau',label:'Search'});
  field.form=form;form.elements=[field];
  assert.deepEqual([...api.keysFor(field)],['Enter']);
  const nav=api.navigationFor(field,'Enter');
  assert.equal(new URL(nav.url).searchParams.get('q'),field.value);
  assert.equal(nav.newTab,false);assert.equal(api.navigationFor(field,'ArrowDown'),null);
  assert.equal(api.press(field,'Enter',()=>true),true);
  assert.equal(form.submits,1);assert.equal(events.length,0);
});

test('ordinary fields, hidden payloads, secret values and non-search forms cannot use Enter',()=>{
  for(const kind of ['editor','not-search','hidden','post','foreign','secret','converted submit button','stale','inert']) {
    const {api,events,node,form}=setup();
    const query=node(kind==='editor'?'textarea':'input',{type:'search',name:'q',value:'needle',label:'Search'});
    query.form=form;form.elements=[query];
    if(kind==='not-search')query.name='comment';
    if(kind==='hidden')form.elements.push(node('input',{type:'hidden',name:'csrf_token',value:'x'}));
    if(kind==='post')form.method='post';
    if(kind==='foreign')form.action='https://'+randomUUID()+'.example/';
    if(kind==='secret')query.value='password';
    if(kind==='converted submit button')form.elements.push(node('button',{type:'submit',formaction:'/elsewhere'}));
    if(kind==='stale')query.isConnected=false;
    if(kind==='inert')query.disabledContainer=true;
    assert(!api.keysFor(query).includes('Enter'),kind);
    assert.equal(api.press(query,'Enter',()=>true),false,kind);
    assert.equal(form.submits,0);assert.equal(events.length,0);
  }
});

test('ARIA navigation dispatches keydown and keyup only inside the selected live widget',()=>{
  for(const role of ['menu','listbox','tablist','tree','radiogroup','slider','menuitem','option','treeitem','tab']){
    const {api,node,tree,events}=setup(), widget=node('div',{role}), child=node('span');
    widget.child=child;tree.activeElement=child;
    assert.deepEqual([...api.keysFor(widget)],['ArrowDown','ArrowUp','ArrowLeft','ArrowRight','Home','End']);
    assert.equal(api.press(widget,'ArrowDown',()=>true),true);
    assert.deepEqual(events.map(({el,event})=>[el===child,event.type,event.key,event.code,event.bubbles,event.cancelable,event.composed]),
      [[true,'keydown','ArrowDown','ArrowDown',true,true,true],[true,'keyup','ArrowDown','ArrowDown',true,true,true]]);
    assert.equal(widget.focused,undefined);
  }
  const {api,node,tree,events}=setup(), widget=node('div',{role:'listbox'});
  tree.activeElement=node('input');
  assert.equal(api.press(widget,'End',()=>true),true);
  assert.equal(widget.focused.preventScroll,true);assert(events.every(({el})=>el===widget));
});

test('combobox Escape is available only while expanded and browser shortcuts and arbitrary Enter are refused',()=>{
  const {api,node,events}=setup(), combo=node('input',{role:'combobox'});
  assert.deepEqual([...api.keysFor(combo)],['ArrowDown','ArrowUp']);
  combo.attrs['aria-expanded']='true';
  assert.deepEqual([...api.keysFor(combo)],['ArrowDown','ArrowUp','Escape']);
  assert.deepEqual([...api.keysFor(node('select',{role:'combobox'}))],[]);
  for(const key of ['Enter','Tab','Meta+L','Control+Enter','F12','a','ArrowDown,Enter'])
    assert.equal(api.press(combo,key,()=>true),false,key);
  assert.equal(events.length,0);
});

test('the guard is rechecked before submission and focus, and cancellation suppresses remaining events',()=>{
  const {api,node,form,events,tree}=setup();
  const field=node('input',{type:'search',name:'q',value:'needle',label:'Search'});
  field.form=form;form.elements=[field];
  let checks=0;
  assert.equal(api.press(field,'Enter',()=>++checks===1),false);
  assert.equal(form.submits,0);
  const list=node('div',{role:'listbox'});
  assert.equal(api.press(list,'Home',()=>false),false);
  assert.equal(list.focused,undefined);
  list.focus=()=>{tree.activeElement=node('input');};
  assert.equal(api.press(list,'Home',()=>true),false);
  assert.equal(events.length,0);
  tree.activeElement=list;checks=0;
  assert.equal(api.press(list,'Home',()=>++checks<=2),true);
  assert.deepEqual(events.map(({event})=>event.type),['keydown']);
});

test('Enter accepts ordinary search boxes with hidden defaults, without keeping or exposing their values',()=>{
  const {api,node,form}=setup();
  const query=node('textarea',{role:'combobox',name:'q',value:'고래',label:'Search'});
  const hidden=(name,value='v')=>node('input',{type:'hidden',name,value});
  query.form=form;form.elements=[query,hidden('language','ko'),hidden('layout','compact'),node('input',{type:'submit',name:'submit_search',label:'Search'})];
  form.elements[3].type='submit';
  const nav=api.navigationFor(query,'Enter');
  assert.equal(new URL(nav.url).search,'?'+new URLSearchParams({q:'고래'}));
  assert.equal(api.press(query,'Enter',()=>true),true);
  assert.equal(form.submits,1);
  for (const [name,value] of [['csrf','x'],['authenticity_token','x'],['session_id','x'],['password','x'],['q','다른 검색어'],['action','delete']]) {
    form.elements=[query,hidden(name,value)];
    assert.equal(api.navigationFor(query,'Enter'),null,name);
  }
  form.elements=[query,node('input',{type:'checkbox',name:'subscribe',value:'1'})];
  assert.equal(api.navigationFor(query,'Enter'),null);
  form.elements=[query];query.value='고래\n상어';
  assert.equal(api.navigationFor(query,'Enter'),null);
});

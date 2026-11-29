const test=require('node:test'), assert=require('node:assert/strict'),vm=require('node:vm');
const fs=require('node:fs'),path=require('node:path');
const read=name=>fs.readFileSync(path.join(__dirname,'../extension',name+'.js'),'utf8');
function setup(host='editor.test') {
  const doc={activeElement:null}, ctx=vm.createContext({document:doc,location:new URL('https://'+host+'/notebook'),URL,
    window:{getSelection:()=>null}});
  vm.runInContext(read('typing'),ctx); // Use the product's actual literal-intent contract.
  const fields=[], insertions=[];
  const typing=ctx.YeopjariTyping;
  Object.assign(typing,{
    name:el=>el.label, surface:el=>el?.editor || el || null,
    candidates:()=>fields.filter(el=>el.isConnected).map(element=>({element,name:element.label,role:'textbox'})),
    capture:el=>el.blocked?null:{el, name:el.label,field:el.field,before:el.contents},
    current:mark=>mark.el.isConnected && !mark.el.blocked && mark.el.label===mark.name &&
      mark.el.contents===mark.before && mark.el.field===mark.field,
    insert:async(mark,text)=>{insertions.push({el:mark.el,text});mark.el.contents+=text;},
  });
  function add(type,label,body='',opts={}) {
    const el={type,label,contents:body,isConnected:true,id:opts.id || '',
      matches:s=>s.startsWith('.cm-editor')?['cm','monaco','cm5'].includes(type):
        s.startsWith('.cell.code')?type==='colab':s.startsWith('textarea,')?type==='textarea':false,
      closest:s=>opts.excluded&&s.includes('xterm')?el:null,
      getAttribute:n=>opts[n]??null,
    };
    const field={selectionStart:body.length,selectionEnd:body.length,editor:el,closest:()=>null};
    el.field=opts.virtual?null:field;fields.push(el);return el;
  }
  vm.runInContext(read('code-task'),ctx);
  return {api:ctx.YogiCodeTask,doc,add,fields,insertions};
}
const program={title:'날짜별 합계',language:'python',code:'from collections import Counter\n\ndef totals(items):\n    return Counter(items)\n'};
test('creation requests are separate from explanations, search text, and requests to execute existing code',()=>{
  const {api}=setup();
  for(const q of ['코딩 작업을 대신 해줘','Colab에서 표의 평균을 계산하는 파이썬 코드를 만들어줘',
    '이 페이지의 편집기에 두 숫자를 더하는 함수를 구현해줘','Build a Python program that groups CSV rows',
    'Please code a small HTML app']) assert.equal(api.request(q),true,q);
  for(const q of ['이 코드는 어떻게 실행하는 거야?','이 파이썬 코드를 설명해줘','편집기에 있는 코드를 실행해줘',
    '검색창에 “파이썬 코드를 만들어줘”를 입력해줘','검색어로 프로그램을 만들어줘라고 써줘',
    'Explain how to build a Python application','Run the current code']) assert.equal(api.request(q),false,q);
});
test('a supported editor is selected over ordinary fields; actual focus or explicit choice resolves multiple editors',()=>{
  const f=setup();
  f.add('input','검색');f.add('textarea','인증 코드 편집기');f.add('textarea','댓글');
  f.add('monaco','Terminal','',{excluded:true});
  const a=f.add('cm','Python 코드 셀 1'), b=f.add('monaco','Python 코드 셀 2');
  assert.equal(f.api.targets().choices.length,2);assert.equal(f.api.targets().selected,null);
  assert.equal(f.api.targets({preferred:b}).selected.element,b);
  f.doc.activeElement=a.field;assert.equal(f.api.targets({preferred:b}).selected.element,a);
  assert.equal(f.insertions.length,0);
});
test('materializing a complete program writes no page data until insertion; indentation and literal text survive',async()=>{
  const f=setup();const editor=f.add('textarea','Source code editor');
  const choice=f.api.targets().selected;const draft=f.api.materialize(program,choice);
  assert.equal(draft.requiresConfirmation,false);assert.equal(editor.contents,'');
  await f.api.insert(draft);
  assert.equal(editor.contents,program.code);assert.equal(f.insertions.length,1);
  await assert.rejects(f.api.insert(draft),/바뀌어/);
});
test('an existing caret can append with review; changing the selection or cell interrupts',async()=>{
  const f=setup();const el=f.add('textarea','소스 코드','old = 1\n');
  const prepare=()=>f.api.materialize(program,f.api.targets().selected);
  const draft=prepare();assert.equal(draft.requiresConfirmation,true);
  el.field.selectionStart=0;await assert.rejects(f.api.insert(draft),/덮어쓸/);
  assert.equal(el.contents,'old = 1\n');assert.equal(f.insertions.length,0);
  el.field.selectionEnd=0;await assert.rejects(f.api.insert(draft),/입력 위치/);
  el.field.selectionEnd=el.field.selectionStart=el.contents.length;
  const current=prepare();el.contents+='changed\n';
  await assert.rejects(f.api.insert(current),/바뀌어/);
  const last=prepare();await f.api.insert(last);
  assert.equal(el.contents,'old = 1\nchanged\n'+program.code);
});
test('read-only and virtualized cells, renamed targets, and oversized model output are handled conservatively',async()=>{
  const f=setup('colab.research.google.com');const el=f.add('colab','코드 셀 1','',{virtual:true});
  const ignored=f.add('cm','읽기 전용');ignored.blocked=true;
  const choice=f.api.targets().selected;assert.equal(choice.element,el);
  const draft=f.api.materialize(program,choice);assert.equal(draft.requiresConfirmation,true);
  await assert.rejects(f.api.insert(draft),/편집기를 연 뒤/);
  assert.throws(()=>f.api.materialize({...program,code:'a'.repeat(6001)},choice),/6,000/);
  el.label='다른 셀';assert.throws(()=>f.api.materialize(program,choice),/바뀌/);
  assert.equal(f.insertions.length,0);
});

test('the real typing adapter inserts plain source at a captured textarea caret and detects later selection changes',async()=>{
  const commands=[],doc={visibilityState:'visible',activeElement:null};
  class CodeArea {
    constructor(){this.value='// existing\n';this.selectionStart=this.selectionEnd=this.value.length;this.isConnected=true;this.maxLength=-1;this.id='source-code';}
    getAttribute(){return null;}
    getRootNode(){return doc;}
    closest(s){return this.matches(s)?this:null;}
    matches(s){return s==='textarea' || s.split(',').includes('textarea');}
    focus(){doc.activeElement=this;}
    setSelectionRange(a,b){this.selectionStart=a;this.selectionEnd=b;}
  }
  const field=new CodeArea();
  doc.querySelectorAll=()=>[field];
  doc.execCommand=(what,_ui,text)=>{
    commands.push(what);
    if(what!=='insertText')throw Error('not a plain text edit');
    field.value=field.value.slice(0,field.selectionStart)+text+field.value.slice(field.selectionEnd);
    return true;
  };
  const ctx=vm.createContext({URL,document:doc,location:new URL('https://example.test/edit'),Element:CodeArea,
    YeopjariElements:{visible:()=>true,label:()=> 'Source code editor'},window:{getSelection:()=>null}});
  vm.runInContext(read('typing'),ctx);vm.runInContext(read('code-task'),ctx);
  const api=ctx.YogiCodeTask, result={title:'Counts',language:'javascript',code:'function count(items) {\n  return items.length;\n}\n'};
  const choice = api.targets().selected, prepared=api.materialize(result,choice);
  assert(prepared.requiresConfirmation);
  await api.insert(prepared);
  assert.equal(field.value,'// existing\n'+result.code);assert.deepEqual(commands,['insertText']);
  field.setSelectionRange(0,4);
  const selectedChoice=api.targets().selected;
  field.setSelectionRange(4,4);
  const changed=api.materialize(result,selectedChoice);
  await assert.rejects(api.insert(changed),/덮어쓸/);
  assert.deepEqual(commands,['insertText']);
});

const appendQuestion='현재 편집기 맨 끝에 숫자 목록의 평균을 구하는 자바스크립트 함수를 추가해줘';
// The fixture models CM6's public contenteditable DOM. It does not expose a site editor API.
function codeMirror(initial) {
  const doc={visibilityState:'visible',activeElement:null}, edits=[];
  const known=new URL('https://editor.test/example');
  const selection={rangeCount:0,isCollapsed:false,removeAllRanges(){this.rangeCount=0;},addRange(r){
    Object.assign(this,{rangeCount:1,isCollapsed:true,anchorNode:r.endContainer,focusNode:r.endContainer,
      anchorOffset:r.endOffset,focusOffset:r.endOffset});
  }};
  doc.createRange=()=>({selectNodeContents(line){this.endContainer=line;},collapse(start){this.endOffset=start?0:1;}});
  doc.getSelection=()=>selection;
  class FixtureElement {
    constructor(kind) {this.kind=kind;this.isConnected=true;this.isContentEditable=kind==='.cm-content';}
    matches(list){return list.split(',').map(s=>s.trim()).includes(this.kind);}
    closest(list){return this.matches(list)?this:this.parent?.closest(list) || null;}
    contains(el){return this===el || !!el?.parent&&this.contains(el.parent);}
    getAttribute(){return null;}
    getRootNode(){return doc;}
    focus(){doc.activeElement=this;}
  }
  const editor=new FixtureElement('.cm-editor'),field=new FixtureElement('.cm-content');
  field.parent=editor;
  function render(text) {
    field.children=text.split('\n').map(textContent=>Object.assign(new FixtureElement('.cm-line'),{textContent,parent:field}));
    field.lastElementChild=field.children.at(-1);
    field.textContent=field.children.map(n=>n.textContent).join('');
  }
  render(initial);
  const full=()=>field.children.map(line=>line.textContent).join('\n');
  editor.querySelector=selector=>selector.includes('.cm-content')?field:null;
  field.querySelector=()=>null;
  doc.querySelectorAll=selector=>selector==='*'?[editor,field]:[editor];
  doc.execCommand=(action,ui,text)=>{
    assert.equal(action,'insertText');assert.equal(ui,false);assert.equal(doc.activeElement,field);
    assert(selection.isCollapsed);assert.equal(selection.focusNode,field.lastElementChild);
    edits.push(text);render(full()+text);return true;
  };
  doc.activeElement=new FixtureElement('yogi-panel');
  const ctx=vm.createContext({URL,location:known,document:doc,window:{getSelection:()=>selection},Element:FixtureElement,
    YeopjariElements:{visible:()=>true,label:()=> '코드 편집기'},setTimeout:callback=>setTimeout(callback,0)});
  for(const name of ['typing','code-task','tasks']) vm.runInContext(read(name),ctx);
  const api=ctx.YogiCodeTask;
  return {ctx,doc,api,editor,field,edits,render,full,
    prepare:(choice=api.targets().selected)=>api.materialize(program,choice,{question:appendQuestion})};
}
test('explicit end append is a code task even when the panel, not the nonempty CodeMirror, has focus',async()=>{
  const f=codeMirror('const old = 1;\n// keep indentation');
  assert.equal(f.ctx.YogiTasks.detect(appendQuestion),'code');
  assert(!f.api.request('편집기 맨 끝에 코드를 추가하는 방법을 설명해줘'));
  assert(!f.api.request('‘편집기 맨 끝에 코드를 추가해줘’라고 검색창에 입력해줘'));
  const draft=f.prepare();
  assert.equal(draft.requiresConfirmation,true);assert.equal(f.edits.length,0);
  const revised='function mean(xs) {\n  return xs.reduce((a,b) => a+b) / xs.length;\n}';
  await f.api.insert(draft,revised);
  assert.equal(f.full(),'const old = 1;\n// keep indentation\n'+revised);
  assert.deepEqual(f.edits,['\n'+revised]);await assert.rejects(f.api.insert(draft,revised),/바뀌어/);
});
test('a trailing function return condition retains the explicit append position, not an instruction inside code',()=>{
  const f=codeMirror('const old = 1;'), choice=f.api.targets().selected;
  const question=appendQuestion+'. 빈 배열이면 0을 반환해줘.';
  assert.equal(f.api.request(question),true);
  assert.equal(f.ctx.YogiTasks.detect(question),'code');
  const prepared=f.api.materialize(program,choice,{question});
  assert.equal(prepared.appendBefore,'const old = 1;');assert.equal(prepared.requiresConfirmation,true);
  for(const other of [appendQuestion+'. 그다음 실행 버튼을 눌러줘.',
    '다음 코드의 의미를 설명해줘: `'+question+'`',
    '편집기의 내용을 참고해줘. 빈 배열이면 "맨 끝에 코드를 추가해줘"를 반환해줘.']) {
    assert.equal(f.api.materialize(program,choice,{question:other}).appendBefore,undefined,other);
  }
  assert.deepEqual(f.edits,[]);
});
test('ordinary generation cannot assume the end; line changes, virtual gaps and hidden tabs prevent explicit append',async()=>{
  const f=codeMirror('abcd\nef'), chosen=f.api.targets().selected;
  const ordinary=f.api.materialize(program,chosen);
  await assert.rejects(f.api.insert(ordinary),/입력 위치/);
  const prepared=f.prepare(chosen);
  f.render('ab\ncdef'); // Identical flattened textContent, different document.
  assert.throws(()=>f.prepare(chosen),/원문/);await assert.rejects(f.api.insert(prepared),/바뀌었/);
  f.field.children[0].kind='.cm-gap';assert.throws(()=>f.prepare(),/원문/);
  f.render('ab\ncdef');const hidden=f.prepare();f.doc.visibilityState='hidden';
  await assert.rejects(f.api.insert(hidden),/바뀌었/);assert.deepEqual(f.edits,[]);
});
test('CM6 append confirms the complete prefix and suffix and never retries an unverified edit',async()=>{
  const f=codeMirror('must remain\n'), draft=f.prepare();
  f.doc.execCommand=(_op,_ui,text)=>{f.edits.push(text);f.render('prefix unexpectedly changed\n'+text);return true;};
  await assert.rejects(f.api.insert(draft,'// new'),/모두 보존/);
  assert.deepEqual(f.edits,['// new']);
});
test('CM6 EditContext uses the proven whole-file end offset and preserves an unrelated previous selection',async()=>{
  const f=codeMirror('old one\nold two'), before=f.full();
  f.ctx.TextUpdateEvent=class {constructor(type,init){Object.assign(this,init,{type});}};
  f.field.editContext={text:before,selectionStart:1,selectionEnd:3,dispatchEvent(event){
    assert.equal(event.type,'textupdate');
    assert.equal(event.updateRangeStart,before.length);assert.equal(event.updateRangeEnd,before.length);
    this.text=before+event.text;f.edits.push(event.text);f.render(this.text);
  }};
  const draft=f.prepare();
  f.field.editContext.text='clipped window';
  await assert.rejects(f.api.insert(draft,'// new'),/마지막 줄 전체/);assert.deepEqual(f.edits,[]);
  f.field.editContext.text=before;
  await f.api.insert(draft,'// new');
  assert.equal(f.full(),before+'\n// new');assert.deepEqual(f.edits,['\n// new']);
});

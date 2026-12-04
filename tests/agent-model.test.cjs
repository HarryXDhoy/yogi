const test = require('node:test'), assert = require('node:assert/strict');
const vm = require('node:vm'), {readFileSync} = require('node:fs'), path = require('node:path');
const id = '2ba7b10b-30ae-4053-985a-22038cbffb22';
const sample = {observationId:id,goal:'현재 화면에서 요청한 결과 확인',observation:['현재 확인한 결과'],history:[],candidates:[
  {id:'choice', role:'combobox', name:'선택', context:'화면 단서', state:'선택 전', actions:['select'],options:['첫째','둘째']},
  {id:'field', role:'textbox', name:'입력',actions:['type','focus']},
  {id:'range', role:'slider', name:'값',actions:['select'],range:{min:'-1',max:1,step:0.25}},
]};
const selected = {observationId:id,targetId:'choice',value:'둘째',action:'select',guide:'둘째 항목을 선택해요.',reason:'요청한 항목이에요.'};
const ctx = vm.createContext({TextEncoder, atob});
vm.runInContext(readFileSync(path.join(__dirname, '../extension/agent-model.js'), 'utf8'), ctx);
const agent = ctx.YogiAgentModel;
test('only scoped data is sent and one grounded typed action is accepted',()=>{
  const c=sample.candidates[0];
  const p=agent.checked({...sample,userToken:'private',candidates:[{...c,value:'private',url:'https://private.invalid/',html:'private'},...sample.candidates.slice(1)]});
  assert(!JSON.stringify(p).includes('private'));
  assert.equal(p.candidates[0].state,c.state);
  const parse=(overrides={})=>agent.parse(JSON.stringify({...selected,...overrides}),p);
  assert.equal(parse().value,'둘째');
  for (const overrides of [{observationId:'old'},{targetId:'another'},{targetId:''}])
    assert.throws(()=>parse(overrides),{code:'target_mismatch'});
  for(const overrides of [{value:'2'},{action:'click'},{action:'run'},{action:'type',targetId:'field',value:''},
    {tool_call:'run'},{guide:' '},{action:'blocked',targetId:'',value:'임의'}]) assert.throws(()=>parse(overrides),{code:'invalid'});
  assert.throws(()=>agent.checked({...sample,candidates:[c,c]}),{code:'invalid'});
  assert.throws(()=>agent.checked({...sample,history:['x'.repeat(301)]}),{code:'invalid'});
  assert.equal(parse({action:'done',targetId:'',value:'확인한 결과'}).action,'done');
  for(const v of ['선택 전','없었던 완료','']) assert.throws(()=>parse({action:'done',targetId:'',value:v}),{code:'unverified'});
});
test('slider range and finite step constrain selected numeric strings, and step any accepts decimals',()=>{
  const parse=(v,r)=>{const payload=agent.checked({...sample,candidates:[{...sample.candidates[2],range:r||sample.candidates[2].range}]});
    return agent.parse(JSON.stringify({...selected,targetId:'range',value:v}),payload);};
  for (const value of ['-1','-.75','0','1']) assert.equal(parse(value).value,value);
  for (const value of ['0x0','Infinity','0.125','2','1.0000000001','']) assert.throws(()=>parse(value));
  assert.equal(parse('0.125',{min:'-1',max:'2',step:'any'}).value,'0.125');
  assert.equal(parse('0.3',{min:0,max:1,step:0.1}).value,'0.3');
});
test('selected conversation is optional, bounded separately from action history, and only carries text fields',()=>{
  const turn={question:'방문할 장소는?',answer:'국립중앙박물관',draft:'토요일에 방문하고 싶습니다.'};
  const history=Array.from({length:12},(_,i)=>'화면 조작 '+i);
  const older=agent.checked({...sample,history});
  assert.equal(older.conversation,undefined);
  const payload=agent.checked({...sample,history,conversation:[{...turn,html:'private'},{question:'미완료 질문',answer:''}]});
  assert.deepEqual(structuredClone(payload.conversation),[turn,{question:'미완료 질문',answer:''}]);
  assert.deepEqual(structuredClone(payload.history),history);
  const full={question:'a'.repeat(500),answer:'b'.repeat(400),draft:'c'.repeat(800)};
  assert.doesNotThrow(()=>agent.checked({...sample,conversation:[full,full,full,{question:'d'.repeat(100),answer:''}]}));
  for(const conversation of [null,{},[null],new Array(1),[{answer:'답'}],[{question:'질문'}],
    [{...turn,question:' '}],[{...turn,question:'a'.repeat(501)}],[{...turn,answer:'b'.repeat(401)}],
    [{...turn,draft:'c'.repeat(801)}],[{...turn,draft:3}],Array(7).fill(turn),
    [full,full,full,{question:'d'.repeat(101),answer:''}]])
    assert.throws(()=>agent.checked({...sample,conversation}),{code:'invalid'});
});
test('recall quotes a single selected turn field while web completion still requires current page evidence',()=>{
  const conversation=[{question:'표 색상은?',answer:'민트로 해줘',draft:'월요일은 쉽니다.'}];
  const p=agent.checked({...sample,conversation,history:['다른 탭을 열었어요']});
  const parse=(value,overrides={},page=p)=>agent.parse(JSON.stringify({...selected,action:'recall',targetId:'',value,...overrides}),page);
  for(const value of ['표 색상','민트','월요일은']) assert.equal(parse(value).action,'recall');
  for(const value of [' ','현재 확인한 결과','다른 탭을 열었어요','표 색상은?민트로 해줘','민트로 해줘.'])
    assert.throws(()=>parse(value),{code:'unverified'});
  assert.throws(()=>parse('민트',{},agent.checked(sample)),{code:'unverified'});
  assert.throws(()=>parse('민트',{targetId:'field'}),{code:'invalid'});
  assert.throws(()=>parse('민트',{action:'done'}),{code:'unverified'});
  assert.throws(()=>parse('민트',{observationId:'previous'}),{code:'target_mismatch'});
});
const pngData='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+tcXsAAAAASUVORK5CYII=';
const pngURL='data:image/png;base64,'+pngData;
test('action and key must both belong to the current candidate; replace is separate from insert',()=>{
  const candidates=[
    {id:'one',name:'입력',role:'textbox',actions:['type','press'],keys:['Enter','ArrowDown']},
    {id:'two',name:'바꾸기',role:'textbox',actions:['replace']},
  ];
  const p=agent.checked({...sample,candidates});
  const parse=(action,targetId,value)=>agent.parse(JSON.stringify({...selected,action,targetId,value}),p);
  assert.equal(parse('press','one','Enter').value,'Enter');
  assert.equal(parse('replace','two','입력할 새 값').value,'입력할 새 값');
  for(const args of [['press','one','Escape'],['press','one','Shift+Enter'],['press','two','Enter'],
    ['replace','one','다른 값'],['type','two','새 값'],['replace','two','']]) assert.throws(()=>parse(...args));
  for(const keys of [[],['Tab'],['Meta+Enter'],'Enter']) assert.throws(()=>agent.checked({...p,candidates:[{...candidates[0],keys}]}));
});
test('a browser decision requires a current candidate and cannot supply a URL or a tab ID as its value',()=>{
  const payload=agent.checked({...sample,candidates:[
    {id:'doc',name:'문서',role:'link',actions:['click','open_tab']},
    {id:'back',name:'원래 탭',role:'browser',actions:['return_tab']}]});
  const parse=(action,targetId,value='')=>agent.parse(JSON.stringify({...selected,action,targetId,value}),payload);
  assert.equal(parse('open_tab','doc').action,'open_tab');
  assert.equal(parse('return_tab','back').action,'return_tab');
  assert.throws(()=>parse('open_tab','doc','https://example.org/'),{code:'invalid'});
  assert.throws(()=>parse('return_tab','back','42'),{code:'invalid'});
  assert.throws(()=>parse('return_tab','doc'),{code:'invalid'});
});

test('file inputs accept only bounded local text and normalized PNG; file answers are scoped to the supplied file',()=>{
  const text={kind:'text',name:'회의.md',text:'일정은 5월 8일입니다.',path:'/private/path'};
  const img={kind:'image',name:'photo.jpg',dataUrl:pngURL};
  const attachments=agent.checked({...sample,attachments:[text,img]}).attachments;
  assert.equal(attachments[0].path,undefined);
  const reply=(targetId,value)=>agent.parse(JSON.stringify({...selected,action:'file_answer',targetId,value}),{...sample,attachments});
  assert.equal(reply('file_1','5월 8일').action,'file_answer');
  assert.equal(reply('file_2','').action,'file_answer');
  for (const [id,quote] of [['file_1','6월'],['file_3',''],['choice',''],['file_2','환상']])
    assert.throws(()=>reply(id,quote),{code:'unverified'});
  for (const files of [[{...text,name:'../x'}],[{...text,text:'x'.repeat(24001)}],
      [{...text,text:'a'.repeat(12001)},{...text,text:'b'.repeat(12000)}],[text,text,text,text],
      [{...img,dataUrl:'https://example.invalid/private.png'}],[{...img,dataUrl:'data:image/png;base64,'+'AAAA'.repeat(50)}]]) {
    assert.throws(()=>agent.checkedAttachments(files),{code:'invalid_attachment'});
  }
  assert.match(agent.instructionsFor({...sample,attachments}),/파일명·본문·이미지/);
  assert.doesNotMatch(agent.instructionsFor(sample),/file_answer/);
});

test('list lookup intent carries a bounded literal or an empty value for a missing name',()=>{
  const older=agent.checked({...sample,phase:'intent',candidates:[]});
  assert.doesNotMatch(agent.instructionsFor(older),/list_lookup/);
  assert.throws(()=>agent.parse(JSON.stringify({...selected,action:'list_lookup',targetId:'',value:'Kim'}),older));
  const payload=agent.checked({...sample,phase:'intent',listLookup:true,candidates:[]});
  const parse=value=>agent.parse(JSON.stringify({...selected,action:'list_lookup',targetId:'',value}),payload);
  assert.equal(parse('김미나').value,'김미나');
  assert.equal(parse('').action,'list_lookup');
  assert.throws(()=>parse('a'.repeat(81)),{code:'invalid'});
});

test('only a choice-capable client receives a bounded question, and user replies never verify completion',()=>{
  const answers=[{question:'Which site?',answer:'My library',secret:'omit'}];
  const p=agent.checked({...sample,userAnswers:answers});
  assert.deepEqual(structuredClone(p.userAnswers),[{question:'Which site?',answer:'My library'}]);
  const ask=(value,payload=p,overrides={})=>agent.parse(JSON.stringify({...selected,action:'ask_user',targetId:'',value,...overrides}),payload);
  for (const value of ['','Morning\nEvening']) assert.equal(ask(value).value,value);
  for (const value of ['Morning','A\nA','A\n','a\nb\nc\nd\ne']) assert.throws(()=>ask(value),{code:'invalid'});
  assert.throws(()=>ask('',agent.checked(sample)),{code:'invalid'});
  assert.throws(()=>ask('',p,{targetId:'choice'}),{code:'invalid'});
  assert.throws(()=>ask('My library',p,{action:'done'}),{code:'unverified'});
  assert.throws(()=>agent.checked({...sample,userAnswers:[{question:'Q',answer:'x'.repeat(241)}]}),{code:'invalid'});
});

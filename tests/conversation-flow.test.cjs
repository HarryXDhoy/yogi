const test = require('node:test');
const assert = require('node:assert/strict');
const {randomUUID, webcrypto} = require('node:crypto');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const vm = require('node:vm');

// Supply only the DOM operations used by the chat panel and trigger the same
// event handlers a click would trigger. No browser, account or network required.
function element() {
  return {
    children: [], classList: {toggle() {}}, attributes:{}, focus() {},
    setAttribute(key,value) { this.attributes[key]=value; },
    get childNodes() { return this.children; },
    get firstElementChild() { return this.children[0] ?? null; },
    replaceChildren(...items) { this.children = items; },
    append(...items) { this.children.push(...items); }
  };
}

function profile(language = '') {
  const storage = new Map();
  const session = new Map([['doc',4]]);
  const sender = {tab:{id:4}, documentId:'doc'};
  const ctx = vm.createContext({
    crypto:webcrypto, TextEncoder, URL, AbortController, setTimeout, clearTimeout,
    location:new URL('https://example.org/'), document:{createElement:element},
    YogiAccount:{userId:async () => 'owner'},
    YogiConfig:{read:async () => ({modelRevision:7, accountBinding:{owner:'owner'}})},
    chrome:{storage:{session:{
      get:async keys => Object.fromEntries((Array.isArray(keys) ? keys : [keys])
        .filter(key => session.has(key)).map(key => [key,session.get(key)])),
      set:async patch => Object.entries(patch).forEach(([key,value]) => session.set(key,value))
    }, local:{
      get:async key => ({[key]:structuredClone(storage.get(key))}),
      set:async patch => Object.entries(patch).forEach(([key,value]) => storage.set(key,structuredClone(value))),
      remove:async key => storage.delete(key)
    }}}
  });
  if (language) {
    for (const name of ['english','i18n']) vm.runInContext(readFileSync(join(__dirname,'../extension',name+'.js'),'utf8'),ctx);
    ctx.YogiI18n.set(language);
  }
  for (const name of ['conversation-history','chat-panel','destinations','agent-model','task-limits','agent-runner']) {
    vm.runInContext(readFileSync(join(__dirname,'../extension',name+'.js'),'utf8'),ctx,{filename:name+'.js'});
  }
  function open({incognito=false}={}) {
    const area = new Map();
    const root = {querySelector(key) {
      if (!area.has(key)) area.set(key,element());
      return area.get(key);
    }};
    const read = (type,fields) => ctx.YogiHistory.handle(
      {type,expectedModelRevision:7,...fields},{...sender,tab:{...sender.tab,incognito}},false,async () => sender);
    const chat = ctx.YogiChatPanel.attach({root,read,getModelRevision:()=>7,on:(node,type,handler) => {node[type]=handler;},
      resetWork() {},pauseWork() {},focusInput() {}});
    const click = node => node.click({isTrusted:true});
    async function archive() {
      click(root.querySelector('.chatHistory'));
      await new Promise(resolve => setImmediate(resolve));
    }
    function archiveButtons() {
      function buttons(node) {
        return (node.click ? [node] : []).concat(node.children.flatMap(buttons));
      }
      return buttons(root.querySelector('.allChats'));
    }
    async function reopen(title) {
      await archive();
      const row = archiveButtons().find(node => node.className==='chatRow' && node.children[0]?.textContent===title);
      assert.ok(row,'saved conversation appears in the archive');
      await click(row);
    }
    async function begin(question) {
      const id = randomUUID();
      const {threadId} = chat.begin(id,question);
      await read('historyStart',{runId:id,threadId,question});
      return {id,conversation:await chat.resume(id)};
    }
    async function reply(id,answer,draft='') {
      const fields = {replyId:randomUUID(),guide:answer,reason:'안내 근거',draft};
      chat.change(id,fields);
      await read('historyReply',{runId:id,...fields});
      chat.change(id,{outcome:answer});
      await read('historyOutcome',{runId:id,outcome:answer});
    }
    return {begin,reply,reopen,archive,archiveButtons,click,root,chat,read,
      resume:id => chat.resume(id),newChat:() => click(root.querySelector('.chatNew'))};
  }
  return {open,ctx};
}

test('a finished answer stays finished and reads naturally in either display language',async () => {
  for (const language of ['ko','en']) {
    const {open} = profile(language), panel = open();
    const shown = () => panel.root.querySelector('.chatLog').children.at(-1).children[1].children[0].textContent;
    // 0.27–0.28.1 saved these words in the display language.
    for (const done of ['완료 · ','Done · ']) {
      const {id} = await panel.begin('전시 날짜가 언제야?');
      panel.chat.change(id,{outcome:done+'12월 3일이에요.'});
      assert.equal(shown(),'12월 3일이에요.',language+done);
      for (const late of ['작업을 중단했어요.','Task stopped.','멈춤 · 늦은 결과']) panel.chat.change(id,{outcome:late});
      assert.equal(shown(),'12월 3일이에요.',language+done);
    }
    for (const paused of ['멈춤 · ','Paused · ']) {
      const {id} = await panel.begin('열어 줘');
      panel.chat.change(id,{outcome:paused+'로그인이 필요해요.'});
      assert.equal(shown(),(language==='en' ? 'Paused · ' : '멈춤 · ')+'로그인이 필요해요.');
    }
    for (const stopped of ['작업을 중단했어요.','Task stopped.']) {
      const {id} = await panel.begin('계속 찾아 줘');
      panel.chat.change(id,{outcome:stopped});
      assert.equal(shown(),language==='en' ? 'Task stopped.' : '작업을 중단했어요.');
    }
  }
});

test('a restored turn keeps its disclosure open and translates its controls once preferences arrive',async () => {
  const {open,ctx}=profile('ko'), panel=open();
  const {id}=await panel.begin('원문에서 이름을 찾아줘');
  await panel.reply(id, 'Lena');
  const block=panel.root.querySelector('.chatLog').children[0], details=block.children[1].children[1];
  const summary=details.children[0];
  assert.equal(summary.textContent,'안내 자세히 보기');
  details.open=true;
  ctx.YogiI18n.set('en');
  panel.chat.relocalize();
  assert.equal(details.children[0],summary);
  assert.equal(summary.textContent,'Show details');
  assert.equal(details.open,true);
  assert.equal(block.children[0].textContent,'원문에서 이름을 찾아줘');
});

test('a later question gets the useful guidance of a stopped turn before its stop notice in either display language',async () => {
  for (const outcome of ['멈춤 · 로그인이 필요해요.','Paused · Sign in first.','작업을 중단했어요.','Task stopped.']) {
    const {open} = profile('en'), panel = open();
    const {id} = await panel.begin('신청서를 열어 줘');
    const fields = {replyId:randomUUID(),guide:'신청 메뉴를 눌렀어요.',reason:'신청서가 보여요.',draft:''};
    panel.chat.change(id,fields);
    panel.chat.change(id,{outcome});
    await panel.read('historyReply',{runId:id,...fields});
    await panel.read('historyOutcome',{runId:id,outcome});
    const {conversation} = await panel.begin('그다음은 뭐야?');
    assert.ok(conversation[0].answer.startsWith('신청 메뉴를 눌렀어요.'),outcome+' -> '+conversation[0].answer);
  }
});

test('a reopened thread keeps its opening request and recent draft alongside a full action log',async () => {
  const {ctx,open} = profile();
  const original = open();
  const questions = ['추천 문구는 존댓말로 써 줘.',...Array.from({length:7},(_,i)=>`후속 요청 ${i+1}`)];
  const draft = '토요일 오전에도 방문할 수 있을까요?';
  for (const [index,question] of questions.entries()) {
    const {id} = await original.begin(question);
    await original.reply(id,`답변 ${index}`,index===7 ? draft : '');
  }
  original.newChat();
  const separate = await original.begin('별도 대화 비공개 내용');
  assert.deepEqual(Array.from(separate.conversation),[]);
  await original.reply(separate.id,'다른 대화의 답변');

  const reopened = open();
  await reopened.reopen(questions[0]);
  const goal = '앞에서 쓴 방문 문의 문구가 뭐였지?';
  const {id,conversation} = await reopened.begin(goal);
  const expected = [questions[0],...questions.slice(-5)];
  assert.deepEqual(Array.from(conversation,turn=>turn.question),expected);
  assert.equal(conversation.at(-1).draft,draft);
  // A managed navigation resumes by run ID, before the current question.
  assert.deepEqual(structuredClone(await open().resume(id)),structuredClone(conversation));

  const history = Array.from({length:12},(_,i)=>({action:'확인',result:`작업 ${i+1}`}));
  async function plan(steps) {
    let calls = 0;
    const result = await ctx.YogiAgentRunner.run({
      goal,runId:id,history:steps,conversation,signal:new AbortController().signal,
      current:()=>true, update() {},
      page:{observe:()=>({evidence:['현재 페이지에는 문구가 없어요.'],candidates:[]})},
      decide(payload) {
        calls++;
        const data = ctx.YogiAgentModel.checked(payload);
        assert.deepEqual(Array.from(data.conversation,turn=>turn.question),expected);
        assert.equal(data.conversation.at(-1).draft,draft);
        assert.deepEqual(Array.from(data.history),steps.map(row=>row.action+' · '+row.result));
        assert.doesNotMatch(JSON.stringify(data),/별도 대화 비공개 내용|다른 대화의 답변/);
        const action = steps.length ? 'done' : 'recall';
        const value = steps.length ? data.observation[0] : draft;
        return ctx.YogiAgentModel.parse(JSON.stringify({observationId:data.observationId,action,
          targetId:'',guide:'확인했어요.',reason:'요청 결과예요.',value}),data);
      }
    });
    assert.equal(calls,1);
    return result;
  }
  assert.equal((await plan(history)).status,'done');
  const recalled = await plan([]);
  assert.equal(recalled.status,'recall');
  assert.ok(recalled.message.includes(draft));
  reopened.newChat();
  assert.deepEqual(Array.from((await reopened.begin('새 질문')).conversation),[]);
});

test('an older budget decision is recalled by topic after unrelated follow-ups',async () => {
  const {open} = profile();
  const panel = open();
  const budget = ['여행 예산을 정해 줘.','여행 예산은 28만 원으로 정했어요.'];
  const turns = [
    ['이번 여행 일정은 한국어로 써 줘.','한국어로 작성할게요.'],budget,
    ['공항 출구를 찾아줘.','1번 출구예요.'],['숙소 이름을 확인해 줘.','바다 호텔이에요.'],
    ['첫날 박물관 운영시간은?','오후 5시까지예요.'],['전시 제목을 읽어 줘.','바다 이야기예요.'],
    ['근처 도서관을 찾아 줘.','중앙도서관이 있어요.'],['정류장 이름은?','시청 앞이에요.'],
    ['역 출구를 찾아 줘.','3번 출구예요.']
  ];
  for (const [question,answer] of turns) {
    const {id} = await panel.begin(question);
    await panel.reply(id,answer);
  }
  const {conversation} = await panel.begin('아까 정한 여행 예산 얼마였지?');
  assert.equal(conversation.length,6);
  assert.equal(conversation[0].question,turns[0][0]);
  assert.ok(conversation.some(turn=>turn.question===budget[0] && turn.answer.includes('28만 원')));
  assert.deepEqual(Array.from(conversation.slice(-3),turn=>turn.question),turns.slice(-3).map(([q])=>q));
});

test('private chat remembers only the open panel and never reopens a saved ordinary chat',async () => {
  const {open} = profile();
  const regular = open();
  const saved = await regular.begin('평소 브라우저에서만 보는 내용');
  await regular.reply(saved.id,'일반 창 기록');
  const privatePanel = open({incognito:true});
  assert.deepEqual(Array.from(await privatePanel.resume(saved.id)),[]);
  const first = await privatePanel.begin('시크릿 창에서만 보는 내용');
  await privatePanel.reply(first.id,'이 패널이 닫힐 때까지예요.');
  const next = await privatePanel.begin('아까 질문이 뭐였지?');
  assert.deepEqual(Array.from(next.conversation,turn=>turn.question),['시크릿 창에서만 보는 내용']);
  assert.deepEqual(Array.from(await open({incognito:true}).resume(next.id)),[]);
  assert.deepEqual(Array.from(await open().resume(next.id)),[]);
});

test('deleting an open conversation removes its saved turns and clears the next model context',async () => {
  const {open} = profile();
  const panel = open();
  const keep = await panel.begin('보관할 기록');
  await panel.reply(keep.id,'보관할 답변');
  panel.newChat();
  const removed = await panel.begin('지울 대화');
  await panel.reply(removed.id,'지울 답변','지울 초안');
  const followUp = await panel.begin('이어서 질문');
  assert.equal(followUp.conversation[0].draft,'지울 초안');

  await panel.archive();
  const remove = panel.archiveButtons().find(node => node.attributes['aria-label']==='지울 대화 대화 삭제');
  assert.ok(remove,'archive exposes deletion for the selected conversation');
  await panel.click(remove);
  assert.equal(panel.root.querySelector('.chatDeleteBox').hidden,false);
  await panel.click(panel.root.querySelector('.chatConfirmDelete'));
  assert.deepEqual(panel.archiveButtons().filter(node=>node.className==='chatRow').map(row=>row.children[0].textContent),['보관할 기록']);
  assert.deepEqual(Array.from(await open().resume(followUp.id)),[]);

  const next = await panel.begin('삭제한 뒤 새 질문');
  assert.deepEqual(Array.from(next.conversation),[]);
  const reopened = open();
  await reopened.reopen('보관할 기록');
  const kept = await reopened.begin('남은 대화 이어서');
  assert.deepEqual(Array.from(kept.conversation,turn=>turn.question),['보관할 기록']);
  assert.match(kept.conversation[0].answer,/보관할 답변/u);
});

test('the longest saved questions, answers and drafts still produce an accepted model request',async () => {
  const {ctx,open} = profile();
  const panel = open();
  for (let i=0; i<7; i++) {
    const {id} = await panel.begin(i+'질'.repeat(999));
    await panel.reply(id,'답'.repeat(640),i+'안'.repeat(5999));
  }
  const goal = '바로 전 초안을 다시 보여줘.';
  const {conversation} = await panel.begin(goal);
  const data = ctx.YogiAgentModel.checked({
    observationId:randomUUID(),goal,conversation,history:[],observation:[],candidates:[]
  });
  assert.equal(data.conversation.length,6);
  assert.equal(data.conversation.at(-1).draft,'6'+'안'.repeat(799));
});

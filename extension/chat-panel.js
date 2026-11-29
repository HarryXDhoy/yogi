// Render only text in the content script's closed shadow root.
(() => {
  if (globalThis.YogiChatPanel) return;
  function attach({root, on, read, resetWork, pauseWork, focusInput}) {
    const find = key => root.querySelector('.' + key);
    const panel = find('panel'), home = find('chatHome'), log = find('chatLog');
    const archive = find('chatArchive'), toggle = find('chatHistory');
    const date = new Intl.DateTimeFormat('ko-KR',{month:'short',day:'numeric'});
    let threadId = null, turns = [], generation = 0, archiveOpen = false;

    function element(tag, text, name) {
      const node = document.createElement(tag);
      if (name) node.className = name;
      if (text) node.textContent = text;
      return node;
    }
    function answer(row) {
      return (row.outcome || row.replies?.at(-1)?.guide || '').replace(/^완료 · /u,'');
    }
    function paint(scroll = false) {
      panel.classList.toggle('historyOpen',archiveOpen);
      toggle.setAttribute('aria-expanded',String(archiveOpen));
      home.hidden = archiveOpen || turns.length > 0;
      archive.hidden = !archiveOpen;
      log.hidden = archiveOpen || !turns.length;
      if (log.hidden) return;
      const nearEnd = log.scrollHeight-log.scrollTop-log.clientHeight < 32;
      log.replaceChildren();
      for (const row of turns) {
        log.append(element('p',row.question,'chatUser'));
        const body = element('div','','chatAssistant');
        const text = answer(row);
        if (text) body.append(element('p',text));
        const details = element('details','','chatSteps');
        details.append(element('summary','안내 자세히 보기'));
        for (const reply of row.replies || []) {
          if (reply.guide && reply.guide !== text) details.append(element('p',reply.guide));
          if (reply.reason && reply.reason !== reply.guide && reply.reason !== text) details.append(element('p',reply.reason));
          if (reply.draft) details.append(element('pre',reply.draft));
        }
        if (row.evidence) details.append(element('p',row.evidence));
        if (details.children.length > 1) body.append(details);
        if (body.childNodes.length) log.append(body);
      }
      if (nearEnd || scroll) log.scrollTop = log.scrollHeight;
    }
    function choose(item, container) {
      const button = element('button','','chatRow');
      button.type = 'button';
      button.append(element('span',item.title),element('small',date.format(item.at)));
      on(button,'click',async event => {
        if (!event.isTrusted) return;
        const ticket = ++generation;
        try {
          const result = await read('panelThread',{runId:item.id});
          if (ticket !== generation) return;
          if (!result.items?.length) { await list(); return; }
          resetWork();
          turns = result.items;
          threadId = item.id; archiveOpen = false;
          paint(true); focusInput();
        } catch { if (ticket === generation) container.replaceChildren(element('p','대화를 불러오지 못했어요. 목록을 다시 열어 주세요.')); }
      });
      container.append(button);
    }
    async function list() {
      const ticket = ++generation;
      const container = archiveOpen ? find('allChats') : find('recentChats');
      container.replaceChildren();
      find('recentLabel').hidden = true;
      if (archiveOpen) container.append(element('p','대화를 불러오는 중…','chatHint'));
      try {
        const result = await read('panelHistory',{});
        if (ticket !== generation) return;
        container.replaceChildren();
        const items = result.items || [];
        for (const item of (archiveOpen ? items : items.slice(0,3))) choose(item, container);
        if (!archiveOpen) find('recentLabel').hidden = !items.length;
        if (archiveOpen && !items.length) container.append(element('p',result.privateWindow ? '시크릿 창에서는 대화를 저장하지 않아요.' :
          result.signedOut ? '로그인하면 이 기기에 저장한 대화가 보여요.' : '아직 저장된 대화가 없어요.','chatHint'));
      } catch { if (ticket === generation && archiveOpen) container.replaceChildren(element('p','대화를 불러오지 못했어요. 목록을 다시 열어 주세요.','chatHint')); }
    }
    function clear() {
      generation++; threadId = null; turns = []; archiveOpen = false;
      log.replaceChildren(); find('recentChats').replaceChildren(); find('allChats').replaceChildren();
      find('recentLabel').hidden = true; paint();
    }
    on(toggle,'click',event => {
      if (!event.isTrusted) return;
      if (!archiveOpen) pauseWork();
      archiveOpen = !archiveOpen; generation++; paint();
      if (archiveOpen || !turns.length) void list();
      else focusInput();
    });
    on(find('chatNew'),'click',event => {
      if (!event.isTrusted) return;
      resetWork(); clear(); void list(); focusInput();
    });
    function contextFor(previous) {
      return previous.slice(-2).flatMap(row => [
        ('지난 질문 (참고): '+row.question).slice(0,290),
        ('지난 답변 (참고): '+answer(row)).slice(0,290)
      ]);
    }
    function begin(id, question) {
      const context = contextFor(turns);
      generation++; archiveOpen = false; threadId ||= id;
      turns.push({id,question,replies:[],outcome:''});
      if (turns.length>30) turns.shift();
      paint(true);
      return {threadId,context};
    }
    function change(id, fields) {
      const row = turns.find(r=>r.id===id);
      if (!row) return;
      if (fields.replyId && !(row.replies || []).some(r=>r.id===fields.replyId))
        row.replies.push({id:fields.replyId,guide:fields.guide,reason:fields.reason,draft:fields.draft});
      if (fields.outcome) row.outcome = fields.outcome;
      if (fields.evidence) row.evidence = fields.evidence;
      paint();
    }
    async function resume(id) {
      const ticket = generation;
      const result = await read('panelThread',{runId:id}).catch(()=>null);
      if (ticket !== generation || !result?.items?.length) return [];
      const index = result.items.findIndex(row=>row.id===id);
      if (index < 0) return [];
      threadId = result.items[index].threadId || id;
      turns = result.items; paint(true);
      return contextFor(turns.slice(0,index));
    }
    function deleted(id) {
      if (id===threadId) { resetWork(); clear(); }
      if (archiveOpen || !turns.length) void list();
    }
    return {begin,change,resume,clear,deleted,refresh:() => { if (archiveOpen || !turns.length) void list(); }};
  }
  globalThis.YogiChatPanel = {attach};
})();

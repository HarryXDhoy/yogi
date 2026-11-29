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
    function excerpt(value, limit) {
      return typeof value === 'string' ? value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/gu,' ').trim().slice(0,limit) : '';
    }
    function memoryTurn(row) {
      const replies = row.replies || [];
      const outcome = excerpt(row.outcome,640).replace(/^완료 · /u,'');
      const useful = replies.findLast(r => r.action !== 'blocked' && r.guide);
      const guide = useful?.guide;
      const prior = replies.findLast(r => r.action !== 'blocked' && r.guide && r.guide !== guide);
      const stopped = /^(멈춤 · |작업을 중단했어요\.)/u.test(outcome);
      const parts = stopped ? [guide, outcome, useful?.reason] :
        [outcome, guide, useful?.reason, prior?.guide];
      const answer = [...new Set(parts.map(part => excerpt(part,400)).filter(Boolean))].join('\n');
      const draft = replies.findLast(r => r.draft)?.draft;
      return {question:excerpt(row.question,500),answer:excerpt(answer,400),draft:excerpt(draft,800)};
    }
    function selectTurns(turns, question) {
      if (turns.length <= 6) return turns;
      // Keep the original request and the three latest turns. Use the other
      // slots for earlier references, falling back to recency for generic goals.
      const fillers = /^(?:아까|전에|이전|지난|방금|그거|그것|그때|다시|정한|했던|내가|우리가|알려줘|말해줘|뭐였지|얼마였지|the|what|did|that|said|earlier|about|please)$/u;
      const words = question.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
      const terms = [...new Set(words.map(word => word.replace(/([가-힣]{2,}?)(?:에서는|으로는|에서|으로|은|는|이|가|을|를|의|에|와|과|도)$/u,'$1'))
        .filter(word => word.length >= 2 && !fillers.test(word)))];
      const searchable = turns.map(t => (t.question+'\n'+t.answer+'\n'+t.draft).toLowerCase());
      const ranked = turns.slice(1,-3).map((turn,index) => ({turn,index:index+1,score:0}));
      for (const term of terms) {
        const hits = searchable.filter(s => s.includes(term)).length;
        if (!hits || hits > turns.length/2) continue;
        for (const item of ranked) if (searchable[item.index].includes(term)) item.score += 1/hits;
      }
      const matches = ranked.sort((a,b) => b.score-a.score || b.index-a.index).slice(0,2);
      return [turns[0],...matches.sort((a,b)=>a.index-b.index).map(item=>item.turn),...turns.slice(-3)];
    }
    function contextFor(previous, question) {
      const rows = selectTurns(previous.map(memoryTurn).filter(t=>t.question),question);
      if (!rows.length) return [];
      const newestDraft = rows.findLast(r=>r.draft);
      let remaining = 5200 - (newestDraft?.draft.length || 0);
      const total = rows.reduce((sum,r)=>sum+r.question.length+r.answer.length,0);
      const cap = total <= remaining ? 900 : Math.floor(remaining / rows.length);
      const result = rows.map(row => {
        // Leave room for the answer when both fields of a turn are long.
        const question = row.question.slice(0,cap-Math.min(row.answer.length,Math.floor(cap*0.45)));
        const answer = row.answer.slice(0,cap-question.length);
        remaining -= question.length+answer.length;
        return {question,answer};
      });
      for (let i=rows.length-1; i>=0; i--) {
        const row = rows[i];
        if (row===newestDraft) result[i].draft=row.draft;
        else if (row.draft && remaining) {
          result[i].draft=row.draft.slice(0,remaining);
          remaining-=result[i].draft.length;
        }
      }
      return result;
    }
    function begin(id, question) {
      generation++; archiveOpen = false; threadId ||= id;
      turns.push({id,question,replies:[],outcome:''});
      if (turns.length>30) turns.shift();
      paint(true);
      return {threadId};
    }
    function change(id, fields) {
      const row = turns.find(r=>r.id===id);
      if (!row) return;
      if (fields.replyId && !(row.replies || []).some(r=>r.id===fields.replyId))
        row.replies.push({id:fields.replyId,guide:fields.guide,reason:fields.reason,draft:fields.draft,action:fields.action});
      if (fields.outcome && !(row.outcome?.startsWith('완료 · ') && !fields.outcome.startsWith('완료 · '))) row.outcome = fields.outcome;
      if (fields.evidence) row.evidence = fields.evidence;
      paint();
    }
    async function resume(id) {
      const ticket = generation;
      const result = await read('panelThread',{runId:id}).catch(()=>null);
      if (ticket !== generation || !result) return [];
      // Incognito has no durable records; its only available thread lives in this panel.
      const records = result.privateWindow ? turns : result.items || [];
      const index = records.findIndex(row=>row.id===id);
      if (index < 0) return [];
      if (!result.privateWindow) {
        threadId = records[index].threadId || id;
        turns = records; paint(true);
      }
      return contextFor(records.slice(0,index),records[index].question);
    }
    function deleted(id) {
      if (id===threadId) { resetWork(); clear(); }
      if (archiveOpen || !turns.length) void list();
    }
    return {begin,change,resume,clear,deleted,refresh:() => { if (archiveOpen || !turns.length) void list(); }};
  }
  globalThis.YogiChatPanel = {attach};
})();

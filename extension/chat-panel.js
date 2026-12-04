// Render only text in the content script's closed shadow root.
(() => {
  const uiText = globalThis.YogiI18n?.message || String.raw;
  if (globalThis.YogiChatPanel) return;
  // Saved outcomes start with the same marker in every language. Versions 0.27–0.28.1 saved it in the display language.
  const done = /^(?:완료|Done) · /u, paused = /^(?:멈춤|Paused) · /u, stopped = /^(?:작업을 중단했어요|Task stopped)\./u;
  function outcomeText(outcome) {
    if (paused.test(outcome)) return uiText`멈춤 · ${outcome.replace(paused,'')}`;
    return done.test(outcome) ? outcome.replace(done,'') : outcome.replace(stopped,() => uiText`작업을 중단했어요.`);
  }
  function attach({root, on, read, resetWork, pauseWork, focusInput, getModelRevision = () => undefined}) {
    const find = key => root.querySelector('.' + key);
    const panel = find('panel'), home = find('chatHome'), log = find('chatLog');
    const archive = find('chatArchive'), toggle = find('chatHistory');
    const allChats = find('allChats'), clearHistory = find('chatClearHistory');
    const confirmation = find('chatDeleteBox'), deleteNotice = find('chatDeleteNotice');
    const cancelDelete = find('chatCancelDelete'), confirmDelete = find('chatConfirmDelete');
    const date = () => new Intl.DateTimeFormat(globalThis.YogiI18n?.locale() || 'ko-KR',{month:'short',day:'numeric'});
    let threadId = null, turns = [], generation = 0, archiveOpen = false;
    let archiveItems = [], archiveRevision, removal = null;
    const rendered = new Map();

    function element(tag, text, name) {
      const node = document.createElement(tag);
      if (name) node.className = name;
      if (text) node.textContent = text;
      return node;
    }
    function answer(row) {
      return outcomeText(row.outcome || row.replies?.at(-1)?.guide || '');
    }
    function paint(scroll = false) {
      panel.classList.toggle('historyOpen',archiveOpen);
      toggle.setAttribute('aria-expanded',String(archiveOpen));
      home.hidden = archiveOpen || turns.length > 0;
      archive.hidden = !archiveOpen;
      log.hidden = archiveOpen || !turns.length;
      if (!turns.length) {
        rendered.clear();
        log.replaceChildren();
      }
      if (log.hidden) return;
      const nearEnd = log.scrollHeight-log.scrollTop-log.clientHeight < 32;
      const ids = new Set(turns.map(row => row.id));
      for (const [id, view] of rendered) {
        if (ids.has(id)) continue;
        view.block.remove();
        rendered.delete(id);
      }
      for (const row of turns) {
        let view = rendered.get(row.id);
        if (!view) {
          const block = element('div','','chatTurn');
          const body = element('div','','chatAssistant');
          const response = element('p');
          const details = element('details','','chatSteps');
          const lines = element('div');
          const summary = element('summary');
          details.append(summary,lines);
          body.append(response,details);
          block.append(element('p',row.question,'chatUser'),body);
          log.append(block);
          view = {block, body, response, details, summary, lines};
          rendered.set(row.id, view);
        }
        const label = uiText`안내 자세히 보기`;
        if (view.summary.textContent !== label) view.summary.textContent = label;
        const text = answer(row);
        if (view.response.textContent !== text) view.response.textContent = text;
        view.response.hidden = !text;
        // Keep the disclosure and its summary mounted while the agent reports
        // progress. Keyboard focus and the reader's open/closed choice survive.
        const content = [];
        for (const reply of row.replies || []) {
          if (reply.guide && reply.guide !== text) content.push(['p',reply.guide]);
          if (reply.reason && reply.reason !== reply.guide && reply.reason !== text) content.push(['p',reply.reason]);
          if (reply.draft) content.push(['pre',reply.draft]);
        }
        if (row.evidence) content.push(['p',row.evidence]);
        const key = JSON.stringify(content);
        if (view.contentKey !== key) {
          view.lines.replaceChildren(...content.map(([tag, value]) => element(tag,value)));
          view.contentKey = key;
        }
        view.details.hidden = !content.length;
        view.body.hidden = !text && !content.length;
      }
      if (nearEnd || scroll) log.scrollTop = log.scrollHeight;
    }
    function paintRemoval() {
      clearHistory.hidden = !archiveItems.length || Boolean(removal);
      confirmation.hidden = !removal;
      if (!removal) find('chatDeletePrompt').textContent = '';
      allChats.hidden = Boolean(removal);
      cancelDelete.disabled = confirmDelete.disabled = Boolean(removal?.busy);
    }
    function dismissArchive() {
      removal = null; archiveItems = [];
      deleteNotice.textContent = ''; allChats.replaceChildren(); paintRemoval();
    }
    function askToDelete(item, trigger) {
      if (!archiveOpen || removal || !archiveItems.length) return;
      const ids = item ? [item.id] : archiveItems.map(row => row.id);
      removal = {ids, all:!item, revision:archiveRevision, trigger, busy:false};
      deleteNotice.textContent = '';
      const title = Array.from(item?.title || '');
      const displayTitle = title.length > 64 ? title.slice(0,64).join('')+'…' : item?.title;
      find('chatDeletePrompt').textContent = item ?
        uiText`‘${displayTitle}’ 대화를 삭제할까요? 동기화된 대화는 다른 기기에서도 삭제돼요.` :
        uiText`목록에 있는 대화 ${ids.length}개를 모두 삭제할까요? 동기화된 대화는 다른 기기에서도 삭제돼요.`;
      confirmDelete.textContent = item ? uiText`삭제` : uiText`전체 삭제`;
      paintRemoval();
      cancelDelete.focus();
    }
    function focusArchive() {
      const target = archiveItems.length ? allChats.children[0] : toggle;
      target.focus();
    }
    on(clearHistory,'click',event => {
      if (event.isTrusted) askToDelete(null,clearHistory);
    });
    on(cancelDelete,'click',event => {
      if (!event.isTrusted || !removal || removal.busy) return;
      const trigger = removal.trigger;
      removal = null;
      paintRemoval();
      if (trigger.isConnected) trigger.focus();
      else focusArchive();
    });
    on(confirmDelete,'click',async event => {
      if (!event.isTrusted || !removal || removal.busy) return;
      const request = removal;
      request.busy = true;
      paintRemoval();
      try {
        const fields = request.all ? {threadIds:request.ids} : {runId:request.ids[0]};
        if (request.revision !== undefined) fields.expectedModelRevision = request.revision;
        const result = await read(request.all ? 'panelClearHistory' : 'panelDeleteThread',fields);
        if (getModelRevision() === request.revision) forgetActive(request.ids);
        if (removal !== request) return;
        removal = null;
        const ids = result.deletedThreadIds || [];
        deleteNotice.textContent = result.syncPending ? uiText`이 기기에서 삭제했어요. 연결되면 다른 기기에도 반영돼요.` : ids.length ? uiText`대화 ${ids.length}개를 삭제했어요.` : uiText`이미 삭제된 대화예요.`;
      } catch {
        if (removal !== request) return;
        removal = null;
        deleteNotice.textContent = uiText`삭제하지 못했어요. 목록을 확인하고 다시 시도해 주세요.`;
      }
      paintRemoval();
      const ticket = generation + 1;
      await list();
      if (ticket === generation && archiveOpen && !removal) focusArchive();
    });
    function choose(item, container) {
      const button = element('button','','chatRow');
      button.type = 'button';
      button.append(element('span',item.title),element('small',date().format(item.at)));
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
          dismissArchive(); find('recentChats').replaceChildren();
          paint(true); focusInput();
        } catch { if (ticket === generation) container.replaceChildren(element('p',uiText`대화를 불러오지 못했어요. 목록을 다시 열어 주세요.`)); }
      });
      container.append(button);
      if (archiveOpen) {
        const remove = element('button',uiText`삭제`,'chatDeleteRow');
        remove.type = 'button';
        remove.setAttribute('aria-label',uiText`${item.title} 대화 삭제`);
        on(remove,'click',event => {
          if (event.isTrusted) askToDelete(item,remove);
        });
        container.append(remove);
      }
    }
    async function list() {
      const ticket = ++generation;
      const revision = getModelRevision();
      if (removal && removal.revision !== revision) {
        removal = null; deleteNotice.textContent = '';
      }
      const container = archiveOpen ? allChats : find('recentChats');
      archiveItems = []; paintRemoval();
      container.replaceChildren();
      if (archiveOpen) find('recentChats').replaceChildren();
      find('recentLabel').hidden = true;
      if (archiveOpen) container.append(element('p',uiText`대화를 불러오는 중…`,'chatHint'));
      try {
        const result = await read('panelHistory',{});
        if (ticket !== generation) return;
        container.replaceChildren();
        const items = result.items || [];
        if (archiveOpen) {
          archiveItems = items; archiveRevision = revision; paintRemoval();
        }
        for (const item of (archiveOpen ? items : items.slice(0,3))) choose(item, container);
        if (!archiveOpen) find('recentLabel').hidden = !items.length;
        if (archiveOpen && result.syncPending) container.append(element('p',uiText`동기화 대기 중이에요. 지금은 이 기기의 기록을 표시해요.`,'chatHint'));
        if (archiveOpen && !items.length && !result.syncPending) container.append(element('p',result.privateWindow ? uiText`시크릿 창에서는 대화를 저장하지 않아요.` :
          result.signedOut ? uiText`같은 요기 계정으로 로그인하면 내 대화가 보여요.` : uiText`아직 저장된 대화가 없어요.`,'chatHint'));
      } catch { if (ticket === generation && archiveOpen) container.replaceChildren(element('p',uiText`대화를 불러오지 못했어요. 목록을 다시 열어 주세요.`,'chatHint')); }
    }
    on(document,'visibilitychange',event => {
      if (event.isTrusted && !document.hidden && archiveOpen && !removal) void list();
    });
    function clear() {
      generation++; threadId = null; turns = []; archiveOpen = false;
      dismissArchive(); log.replaceChildren(); find('recentChats').replaceChildren();
      find('recentLabel').hidden = true; paint();
    }
    on(toggle,'click',event => {
      if (!event.isTrusted) return;
      if (!archiveOpen) pauseWork();
      dismissArchive();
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
      const outcome = excerpt(row.outcome,640).replace(done,'');
      const useful = replies.findLast(r => r.action !== 'blocked' && r.guide);
      const guide = useful?.guide;
      const prior = replies.findLast(r => r.action !== 'blocked' && r.guide && r.guide !== guide);
      const parts = paused.test(outcome) || stopped.test(outcome) ? [guide, outcome, useful?.reason] :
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
      dismissArchive(); find('recentChats').replaceChildren(); find('recentLabel').hidden = true;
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
      if (fields.outcome && !(done.test(row.outcome) && !done.test(fields.outcome))) row.outcome = fields.outcome;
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
    function forgetActive(ids) {
      if (!ids.includes(threadId)) return;
      resetWork(); generation++; threadId = null; turns = []; log.replaceChildren(); paint();
    }
    function deleted(value) {
      const ids = Array.isArray(value) ? value : [value];
      forgetActive(ids);
      if (removal?.busy) return;
      if (removal && ids.some(id => removal.ids.includes(id))) {
        removal = null; deleteNotice.textContent = uiText`대화 목록이 변경됐어요.`; paintRemoval();
        toggle.focus();
      }
      if (archiveOpen || !turns.length) void list();
    }
    function refresh() { if (archiveOpen || !turns.length) void list(); }
    function relocalize() {
      paint();
      if (!removal && (archiveOpen || find('recentChats').children.length)) refresh();
    }
    return {begin,change,resume,clear,deleted,refresh,relocalize};
  }
  globalThis.YogiChatPanel = {attach};
})();

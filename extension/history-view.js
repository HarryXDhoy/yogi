(() => {
  const uiText = globalThis.YogiI18n?.message || String.raw;
  const panel = document.querySelector('#chat-history');
  const list = document.querySelector('#history-list');
  const note = document.querySelector('#history-note');
  const dates = () => new Intl.DateTimeFormat(globalThis.YogiI18n?.locale() || 'ko-KR',{dateStyle:'medium',timeStyle:'short'});
  const importBox = document.querySelector('#history-import');
  const importNote = document.querySelector('#history-import-note');
  const importButton = document.querySelector('#history-import-button');
  let revision = 0, migrationToken = null;
  function clearImport() {
    migrationToken = null;
    importBox.hidden = true;
  }
  function element(tag,text) {
    const el = document.createElement(tag);
    el.textContent = text;
    return el;
  }
  async function rpc(type, fields) {
    const response = await chrome.runtime.sendMessage({type,...fields});
    if (!response?.ok) throw Error(uiText`대화 기록을 확인하지 못했어요. 목록을 다시 열어 주세요.`);
    return response.value;
  }
  // Saved outcomes start with the same marker in every language. Versions 0.27–0.28.1 saved it in the display language.
  const done = /^(?:완료|Done) · /u, paused = /^(?:멈춤|Paused) · /u, stopped = /^(?:작업을 중단했어요|Task stopped)\./u;
  function outcomeText(outcome) {
    if (done.test(outcome)) return uiText`완료 · ` + outcome.replace(done,'');
    return paused.test(outcome) ? uiText`멈춤 · ` + outcome.replace(paused,'') : outcome.replace(stopped,() => uiText`작업을 중단했어요.`);
  }
  function row(turns, open, owner) {
    const details = document.createElement('details');
    const first = turns[0], id = first.threadId || first.id;
    details.dataset.id = id;
    details.open = open;
    const summary = element('summary',first.question);
    summary.append(element('small',dates().format(turns.at(-1).at)));
    details.append(summary);
    for (const item of turns) {
      if (turns.length>1) details.append(element('strong',item.question));
      for (const reply of item.replies) {
        const block = document.createElement('div');
        block.className='chat-reply';
        block.append(element('p',reply.guide));
        if (reply.reason && reply.reason!==reply.guide) block.append(element('p',reply.reason));
        if (reply.draft) block.append(element('pre',reply.draft));
        details.append(block);
      }
      if (item.outcome && item.outcome.replace(done,'')!==item.replies.at(-1)?.guide) details.append(element('p',outcomeText(item.outcome)));
      if (!item.replies.length && !item.outcome) details.append(element('p',uiText`저장된 답변이 아직 없어요.`));
    }
    const remove = element('button',uiText`이 대화 삭제`);
    remove.type='button'; remove.className='light';
    remove.onclick = async event => {
      if (!event.isTrusted || !window.confirm(uiText`‘${first.question.slice(0,64)}’ 대화를 삭제할까요? 동기화된 대화는 다른 기기에서도 삭제돼요.`)) return;
      remove.disabled=true;
      try { await rpc('historyDelete',{runId:id,wholeThread:true,expectedOwner:owner}); await refresh(); }
      catch (error) { note.textContent=error.message; remove.disabled=false; }
    };
    details.append(remove);
    return details;
  }
  async function refresh() {
    const version = ++revision;
    if (!panel.open) return;
    try {
      const data = await rpc('historyList');
      const {items,signedOut,privateWindow,historyOwner,syncPending} = data;
      if (version!==revision || !panel.open) return;
      const opened = new Set([...list.querySelectorAll('details[open]')].map(d=>d.dataset.id));
      const groups = new Map();
      for (const turn of items) {
        const id=turn.threadId || turn.id;
        if (!groups.has(id)) groups.set(id,[]);
        groups.get(id).unshift(turn);
      }
      list.replaceChildren(...[...groups].map(([id,turns])=>row(turns,opened.has(id),historyOwner)));
      migrationToken = data.migrationToken || null;
      importBox.hidden = !migrationToken || !data.localOnlyCount;
      if (!importBox.hidden) importNote.textContent = uiText`업데이트 전에 이 기기에만 저장한 질문이 ${data.localOnlyCount}개 있어요. 계정에 추가하면 다른 기기에서도 볼 수 있어요.`;
      note.textContent = privateWindow ? uiText`시크릿 창의 대화는 저장하지 않아요.` :
        signedOut ? uiText`요기에 로그인하면 내 대화를 볼 수 있어요.` :
        syncPending ? uiText`동기화 대기 중이에요. 지금은 이 기기에 있는 기록을 표시해요.` :
        items.length ? uiText`최근 대화 ${groups.size}개` : uiText`아직 저장된 대화가 없어요.`;
    } catch (error) {
      if (version===revision) { clearImport(); list.replaceChildren(); note.textContent=error.message; }
    }
  }
  importButton.addEventListener('click', async event => {
    if (!event.isTrusted || importButton.disabled || !migrationToken) return;
    const token = migrationToken;
    importButton.disabled = true;
    try { await rpc('historyImport',{migrationToken:token}); await refresh(); }
    catch (error) { if (migrationToken === token) note.textContent = error.message; }
    finally { importButton.disabled = false; }
  });
  globalThis.YogiI18n?.onChange(refresh);
  panel.addEventListener('toggle',refresh);
  document.addEventListener('visibilitychange',() => {
    if (!document.hidden && panel.open) void refresh();
  });
  chrome.storage.onChanged.addListener((changes,area) => {
    if (area!=='local') return;
    if (changes.yogiCloudSession || changes.accountBinding?.oldValue?.owner!==changes.accountBinding?.newValue?.owner) {
      revision++; clearImport(); list.replaceChildren(); note.textContent='';
      void refresh();
    } else if (panel.open && Object.keys(changes).some(key => key.startsWith('yogiConversations/') || key.startsWith('yogiHistorySync/'))) void refresh();
  });
})();

(() => {
  const panel = document.querySelector('#chat-history');
  const list = document.querySelector('#history-list');
  const note = document.querySelector('#history-note');
  const dates = new Intl.DateTimeFormat('ko-KR',{dateStyle:'medium',timeStyle:'short'});
  let revision = 0;
  function element(tag,text) {
    const el = document.createElement(tag);
    el.textContent = text;
    return el;
  }
  async function rpc(type, fields) {
    const response = await chrome.runtime.sendMessage({type,...fields});
    if (!response?.ok) throw Error('기기의 대화 기록에 접근할 수 없어요. 다시 열어 주세요.');
    return response.value;
  }
  function row(turns, open) {
    const details = document.createElement('details');
    const first = turns[0], id = first.threadId || first.id;
    details.dataset.id = id;
    details.open = open;
    const summary = element('summary',first.question);
    summary.append(element('small',dates.format(turns.at(-1).at)));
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
      if (item.outcome && item.outcome.replace(/^완료 · /u,'')!==item.replies.at(-1)?.guide) details.append(element('p',item.outcome));
      if (!item.replies.length && !item.outcome) details.append(element('p','저장된 답변이 아직 없어요.'));
    }
    const remove = element('button','이 대화 삭제');
    remove.type='button'; remove.className='light';
    remove.onclick = async () => {
      remove.disabled=true;
      try { await rpc('historyDelete',{runId:id,wholeThread:true}); await refresh(); }
      catch (error) { note.textContent=error.message; remove.disabled=false; }
    };
    details.append(remove);
    return details;
  }
  async function refresh() {
    const version = ++revision;
    if (!panel.open) return;
    try {
      const {items,signedOut,privateWindow} = await rpc('historyList');
      if (version!==revision || !panel.open) return;
      const opened = new Set([...list.querySelectorAll('details[open]')].map(d=>d.dataset.id));
      const groups = new Map();
      for (const turn of items) {
        const id=turn.threadId || turn.id;
        if (!groups.has(id)) groups.set(id,[]);
        groups.get(id).unshift(turn);
      }
      list.replaceChildren(...[...groups].map(([id,turns])=>row(turns,opened.has(id))));
      note.textContent = privateWindow ? '시크릿 창의 대화는 저장하지 않아요.' :
        signedOut ? '요기에 로그인하면 이 기기에 저장된 내 대화를 볼 수 있어요.' :
        items.length ? '최근 대화 '+groups.size+'개' : '아직 저장된 대화가 없어요.';
    } catch (error) {
      if (version===revision) { list.replaceChildren(); note.textContent=error.message; }
    }
  }
  panel.addEventListener('toggle',refresh);
  chrome.storage.onChanged.addListener((changes,area) => {
    if (area!=='local') return;
    if (changes.yogiCloudSession || changes.accountBinding?.oldValue?.owner!==changes.accountBinding?.newValue?.owner) {
      revision++; list.replaceChildren(); note.textContent='';
      void refresh();
    } else if (panel.open && Object.keys(changes).some(key => key.startsWith('yogiConversations/'))) void refresh();
  });
})();

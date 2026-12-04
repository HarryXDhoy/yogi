(() => {
  const details = document.getElementById('saved-work');
  const list = document.getElementById('work-list');
  const note = document.getElementById('work-note');
  const form = document.getElementById('work-form');
  const goal = document.getElementById('work-goal');
  const text = globalThis.YogiI18n?.message || String.raw;
  let ticket = 0, owner;
  function element(tag, label) {
    const node = document.createElement(tag);
    if (label) node.textContent = label;
    return node;
  }
  async function rpc(type, fields={}) {
    const reply = await chrome.runtime.sendMessage({type,...fields});
    if (!reply?.ok) throw Error(reply?.message || text`작업 목록을 불러오지 못했어요.`);
    return reply.value;
  }
  function button(parent, label, action) {
    const node = element('button',label);
    node.type = 'button';
    node.className = 'light';
    node.addEventListener('click',async event=>{
      if (!event.isTrusted) return;
      node.disabled = true;
      try { await action(); await refresh(); }
      catch (error) { note.textContent = error.message; }
      finally { node.disabled = false; }
    });
    parent.append(node);
  }
  async function refresh() {
    const version = ++ticket;
    try {
      const data = await rpc('workList');
      if (version !== ticket || !details.open) return;
      const previous = owner === data.owner ? new Map(Array.from(list.querySelectorAll('input'),input=>[input.dataset.id,input.value])) : new Map();
      owner = data.owner;
      const nodes = [];
      for (const item of data.items) {
        const group = element('article');
        group.append(element('h3',item.goal));
        if (item.nextAt) {
          const date = new Date(item.nextAt).toLocaleString(globalThis.YogiI18n?.locale(),{dateStyle:'short',timeStyle:'short'});
          group.append(element('p',text`다음 실행 · ${date}`));
        }
        if (item.note) group.append(element('p',item.note));
        if (item.running) {
          group.append(element('p',text`작업 진행 중`));
          button(group,text`작업 탭 열기`,()=>rpc('workOpen',{id:item.id,owner}));
        }
        else {
          const fields = {id:item.id,owner};
          if (!await chrome.permissions.contains({origins:[item.origin]})) {
            button(group,text`시작 사이트 접근 허용`,async () => {
              if (!await chrome.permissions.request({origins:[item.origin]})) throw Error(text`시작 사이트를 허용해야 예약 작업을 실행할 수 있어요.`);
            });
          }
          const next = item.kind === 'project' ? element('input') : null;
          if (next) {
            next.placeholder = text`이 프로젝트에서 다음으로 할 일`;
            next.setAttribute('aria-label',next.placeholder);
            next.maxLength = 1000;
            next.dataset.id = item.id;
            next.value = previous.get(item.id) || '';
            group.append(next);
          }
          button(group,next ? text`프로젝트 이어가기` : text`지금 실행`,async () => {
            if (next && !next.value.trim()) { next.focus(); throw Error(text`이어서 할 일을 적어 주세요.`); }
            await rpc('workContinue',{...fields,...(next ? {goal:next.value} : {})});
            if (next) next.value = '';
          });
          button(group,text`삭제`,()=>rpc('workRemove',fields));
        }
        nodes.push(group);
      }
      if (version === ticket && details.open) list.replaceChildren(...nodes);
    } catch (error) { if (version === ticket) note.textContent = error.message; }
  }
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if (!event.isTrusted || !goal.value.trim()) return;
    try {
      const result = await rpc('workCreate',{goal:goal.value.trim(),owner});
      goal.value = '';
      note.textContent = result.message;
      await refresh();
    } catch (error) { note.textContent = error.message; }
  });
  details.addEventListener('toggle',()=>{ if (details.open) void refresh(); });
  function openLinkedSection() {
    if (location.hash === '#saved-work') { details.open = true; void refresh(); }
  }
  window.addEventListener('hashchange',openLinkedSection);
  openLinkedSection();
  chrome.storage.onChanged.addListener((changes,area)=>{
    if (area !== 'local') return;
    const loginChanged = changes.yogiCloudSession?.oldValue?.loginKey !== changes.yogiCloudSession?.newValue?.loginKey;
    if (loginChanged) { ticket++; owner=undefined; goal.value=''; note.textContent=''; list.replaceChildren(); }
    if (details.open && (loginChanged || changes['yogiWork/'+owner])) void refresh();
  });
})();

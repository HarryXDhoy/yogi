globalThis.YogiPlanSettings = (() => {
  const byId=id=>document.getElementById(id);
  const t=(ko,en)=>globalThis.YogiI18n?.locale()==='en-US' ? en : ko;
  const make=(tag,text)=>{const el=document.createElement(tag);el.textContent=text;return el;};
  const option=(id,name)=>{const el=make('option',name);el.value=id;return el;};
  const label=tier=>tier==='free' ? t('무료','Free') : tier==='pro' ? 'Pro' : 'Max';
  const won=value=>new Intl.NumberFormat(globalThis.YogiI18n?.locale() || 'ko-KR',{style:'currency',currency:'KRW'}).format(value);
  const apiOrigins={gmail:'https://gmail.googleapis.com',docs:'https://www.googleapis.com',calendar:'https://www.googleapis.com'};
  let state={},account={},months=1,request=0,busy=false,nextPage='',currentItem='',currentQuery='';
  const purpose=byId('plan-purpose'),cards=byId('plan-cards'),source=byId('resource-source');
  const app=byId('connect-app'),query=byId('resource-query'),preview=byId('resource-preview');
  async function rpc(command,fields={}) {
    const res=await chrome.runtime.sendMessage({type:'planSettings',command,session:state.session,...fields});
    if (!res?.ok) throw Error(res?.message || t('다시 시도해 주세요.','Please try again.'));
    return res.value;
  }
  function drawPlans() {
    const copy={
      browser:t('무료로 첫 작업을 맡기고, 더 긴 작업을 할 때 Pro를 선택하세요.','Start with a free browser task. Choose Pro when you need longer runs.'),
      apps:t('Pro에서 메일, 문서, 일정을 연결해 작업에 필요한 자료를 가져오세요.','Connect mail, documents, and calendars with Pro to bring sources into a task.'),
      project:t('무료로 루틴을 예약하고, Max에서 여러 작업과 프로젝트를 이어가세요.','Schedule routines for free. Continue several tasks and projects with Max.'),
    };
    byId('purpose-copy').textContent=copy[purpose.value];
    const features=[
      t('페이지 안내, 클릭과 입력, 예약 루틴','Page guidance, clicks, typing, and scheduled routines'),
      t('무료 기능, 긴 작업, Google 앱과 MCP 연결','Free features, longer tasks, Google apps, and custom MCP connections'),
      t('Pro 기능, 여러 작업 동시 실행, 며칠에 걸친 프로젝트','Pro features, concurrent tasks, and multi-day projects'),
    ];
    cards.replaceChildren();
    for (const [index,tier] of ['free','pro','max'].entries()) {
      const card=make('article','');card.className='plan-card';card.append(make('h3',label(tier)),make('p',features[index]));
      const offer=account.sales?.find(o=>o.tier===tier && o.months===months);
      if (offer) {
        card.append(make('strong',won(offer.amount)+(months===12 ? t(' / 년',' / year') : t(' / 월',' / month'))),
          make('small',t('매달 AI 예산 ','Monthly AI budget ')+won(offer.monthlyBudget)));
        const monthly=account.sales.find(o=>o.tier===tier && o.months===1 && o.monthlyBudget===offer.monthlyBudget);
        if (months===12 && monthly && monthly.amount*12>offer.amount)
          card.append(make('small',t('월간 12회 대비 절약액 ','Savings over 12 monthly payments ')+won(monthly.amount*12-offer.amount)));
      }
      if (account.state===tier) card.append(make('small',t('현재 이용권','Current plan')));
      if (offer && (account.state==='free' || account.trial)) {
        const buy=make('button',t('구독 조건 확인','Review checkout'));buy.type='button';
        buy.onclick=()=>run('plan-feedback',async()=>{await rpc('buy',{offer});return t('결제 후 돌아오면 이용권을 다시 확인해요.','Return after checkout to refresh your plan.');});
        card.append(buy);
      } else if (tier!=='free' && !offer && account.state!==tier) card.append(make('small',t('판매 조건 준비 중','Offer not yet available')));
      cards.append(card);
    }
    const trials=account.trials || [];
    const choice=byId('trial-choice'),previous=choice.value;
    choice.replaceChildren(...trials.map(o=>option(o.tier,label(o.tier)+' · '+o.days+t('일 · ',' days · ')+o.tasks+t('건',' tasks'))));
    if (trials.some(x=>x.tier===previous)) choice.value=previous;
    byId('plan-trials').hidden=!trials.length;
    for (const button of document.querySelectorAll('[data-months]')) button.setAttribute('aria-pressed',String(Number(button.dataset.months)===months));
  }
  function resetList() {
    currentItem=nextPage=currentQuery='';preview.hidden=byId('resource-more').hidden=true;
    byId('resource-items').replaceChildren();byId('resource-body').textContent='';
  }
  function drawSources() {
    const before=source.value,known=state.sources || [];
    byId('connect-controls').hidden=!state.canConnect;
    byId('connect-info').textContent=!state.canConnect ? t('Pro와 Max에서 Google 앱과 MCP 서버를 연결할 수 있어요.','Connect Google apps and MCP servers with Pro or Max.')
      : state.picking ? t('자료를 골라 미리 본 뒤 현재 작업에 첨부하세요. 요청을 보낼 때 요기 AI가 첨부 내용을 읽어요.','Preview a source and attach it to your current task. Yogi AI reads the attachment when you send your request.')
      : t('앱을 연결한 뒤 작업 패널에서 연결한 자료를 첨부할 수 있어요.','Connect an app, then attach a source from the task panel.');
    source.replaceChildren(...known.map(s=>option(s.id,s.name+(s.origin ? ' · '+s.origin : ''))));
    if (known.some(s=>s.id===before)) source.value=before;
    if (before!==source.value || !state.canConnect) resetList();
    byId('resource-browser').hidden=!known.length;
    byId('resource-attach').hidden=!state.picking;
    query.disabled=!Object.hasOwn(apiOrigins,source.value);
  }
  async function refresh() {
    const ticket=++request;
    try {
      const v=await rpc('view');
      if (ticket!==request) return;
      if (v.session!==state.session) {
        resetList();
        byId('plan-followup').hidden=true;
      }
      state=v;account=v.account;drawPlans();drawSources();
      if (v.followup && !document.hidden && await rpc('seen') && ticket===request) {
        const follow=byId('plan-followup');follow.hidden=false;
        follow.textContent=t('결제창을 닫았어요. ','Checkout was closed. ')+
          (account.sales.some(row=>row.tier===v.followup) ? label(v.followup)+t(' 구독 조건을 다시 확인할 수 있어요.',' subscription terms are available to review.') : '')+
          (account.trials.length ? t(' 무료 체험도 선택할 수 있어요.',' You can also choose a free trial.') : '');
      } else if (account.state!=='free' && !account.trial) byId('plan-followup').hidden=true;
    } catch { if (ticket===request) {state={};drawSources();} }
  }
  async function run(output,fn) {
    if (busy) return;
    busy=true;const out=byId(output);out.textContent=t('확인하고 있어요…','Working…');
    try {out.textContent=await fn() || '';} catch (err) {out.textContent=err.message;}
    finally {busy=false;}
  }
  async function list(more=false) {
    const selected=source.value;
    if (!more) { resetList();currentQuery=query.disabled ? '' : query.value.trim(); }
    const page=await rpc('list',{source:selected,query:currentQuery,cursor:more ? nextPage : ''});
    if (source.value!==selected) return;
    currentItem='';preview.hidden=true;byId('resource-body').textContent='';
    byId('resource-items').replaceChildren(...page.items.map(row=>{
      const item=make('li',''),btn=make('button',row.name);btn.type='button';
      btn.onclick=()=>run('connect-feedback',async()=>{
        const {file}=await rpc('preview',{source:selected,item:row.id});
        if (source.value!==selected) return;
        currentItem=row.id;byId('resource-body').textContent=file.text;preview.hidden=false;
      });
      item.append(btn);return item;
    }));
    nextPage=page.next;byId('resource-more').hidden=!nextPage;
    return page.items.length ? '' : t('불러올 자료가 없어요.','No resources found.');
  }
  purpose.onchange=drawPlans;
  for (const btn of document.querySelectorAll('[data-months]')) btn.onclick=()=>{months=Number(btn.dataset.months);drawPlans();};
  byId('start-trial').onclick=()=>run('plan-feedback',async()=>{
    const offer=account.trials.find(x=>x.tier===byId('trial-choice').value);
    await rpc('trial',{offer});await refresh();return t('무료 체험을 시작했어요. 자동으로 결제되지 않아요.','Your free trial has started. It will not renew automatically.');
  });
  app.onchange=()=>{byId('mcp-fields').hidden=app.value!=='mcp';};
  byId('connect-add').onclick=()=>run('connect-feedback',async()=>{
    const id=app.value,url=byId('mcp-url').value.trim(),origin=id==='mcp' ? new URL(url).origin : apiOrigins[id];
    if (!origin.startsWith('https://')) throw Error(t('HTTPS 주소를 입력해 주세요.','Enter an HTTPS address.'));
    if (!await chrome.permissions.request({origins:[origin+'/*']})) throw Error(t('연결할 사이트 접근 권한이 필요해요.','Site access is required to connect this source.'));
    const token=byId('mcp-token').value.trim();byId('mcp-token').value='';
    await rpc('connect',{source:id,url,name:byId('mcp-name').value.trim(),token});
    await refresh();return t('앱을 연결했어요.','Connected.');
  });
  byId('connect-remove').onclick=()=>run('connect-feedback',async()=>{await rpc('disconnect',{source:source.value});resetList();await refresh();return t('연결을 해제했어요.','Disconnected.');});
  source.onchange=()=>{resetList();query.disabled=!Object.hasOwn(apiOrigins,source.value);};
  byId('resource-list').onclick=()=>run('connect-feedback',()=>list());
  byId('resource-more').onclick=()=>run('connect-feedback',()=>list(true));
  byId('resource-attach').onclick=()=>run('connect-feedback',async()=>{
    await rpc('attach',{source:source.value,item:currentItem});resetList();await refresh();return t('작업에 첨부했어요.','Attached to your task.');
  });
  function update(value) {
    account=value.account;
    if (['free','pro','max'].includes(account.state)) void refresh();
    else {request++;state={};resetList();byId('plan-followup').hidden=true;drawSources();}
    drawPlans();
  }
  chrome.storage?.onChanged?.addListener((changes,area)=>{
    if (area==='local' && !document.hidden && Object.entries(changes).some(([key,change])=>
        key.startsWith('checkout-followup/') && change.newValue?.status==='pending')) void refresh();
  });
  globalThis.YogiI18n?.onChange(()=>{drawPlans();drawSources();});
  drawPlans();drawSources();
  return {update};
})();

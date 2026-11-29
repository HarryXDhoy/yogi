// Shared account controls for the settings page and the isolated companion panel.
(() => {
  if (globalThis.YogiAccountUI) return;
  function bind(box,{send,settings=false,onChange,signal}) {
    const text=document.createElement('p'), buttons=document.createElement('div'), note=document.createElement('p');
    text.className='planStatus'; text.setAttribute('role','status'); text.tabIndex=-1;
    buttons.className='planButtons'; note.className='planNote'; note.setAttribute('role','status'); note.hidden=true;
    box.append(text,buttons,note);
    let view=null, busy=false, pendingUntil=0, timer, checking=null, generation=0, revision=-1, checkedEnd=0;
    const dateTime = new Intl.DateTimeFormat('ko-KR',{dateStyle:'medium',timeStyle:'short'});
    function button(label,action) {
      const el=document.createElement('button');
      el.type='button'; el.textContent=label;
      el.addEventListener('click',event=>{ if (event.isTrusted) void act(action); });
      buttons.append(el); return el;
    }
    const login=button('Google로 로그인','accountSignIn');
    const upgrade=button('Pro로 업그레이드','accountCheckout');
    const refresh=button('상태 다시 확인','accountStatus');
    const hosted=button('요기 기본 모델 사용','useHosted');
    const logout=button('로그아웃','accountSignOut');
    function draw() {
      const account=view?.account || {}, state=account.state;
      const cutoff=Date.parse(state==='pro' ? account.proEndsAt : account.trialEndsAt);
      const until=Number.isFinite(cutoff) ? ' · '+dateTime.format(cutoff)+'까지' : '';
      const previousPro=Boolean(account.proEndsAt);
      const issueText={setup:'운영자의 요기 서버 설정이 필요해요.',network:'서버에 연결할 수 없어요.',
        limit:'잠시 후 다시 확인해 주세요.',invalid:'서버 응답을 확인할 수 없어요.'};
      const labels={
        setup:'이 설치본에는 로그인 설정이 없어요. 서비스 운영자가 제공하는 배포본을 설치해 주세요.',
        signed_out:'Google로 로그인하세요. 처음 사용하는 계정은 기본 모델로 14일 동안 무료예요.',
        unavailable:'로그인했지만 이용권 상태를 확인하지 못했어요. '+(issueText[account.issue] || ''),
        trial:'무료 체험'+until,pro:'요기 Pro 이용 중'+until,
        expired:previousPro ? 'Pro 이용 기간이 끝났어요. 구독을 갱신하면 선택한 모델을 다시 쓸 수 있어요.' :
          '무료 체험이 끝났어요. Pro를 구독하면 원하는 모델을 연결할 수 있어요.',
      };
      let label=labels[state] || '이용 상태를 확인하고 있어요…';
      const canBuy=['trial','expired'].includes(state);
      const price=account.monthlyPriceKrw;
      const hasPrice=Number.isSafeInteger(price) && price>0;
      if (canBuy) label+=hasPrice
        ? ' · Pro 월 '+price.toLocaleString('ko-KR')+'원' : ' · Pro 구독 판매를 준비 중이에요.';
      if (settings && state==='setup') label+=' 소스에서 설치했다면 저장소의 docs/service-setup.md를 확인해 주세요.';
      if (settings && state==='trial' && account.defaultModel) label+=' · 기본 모델 '+account.defaultModel;
      if (text.textContent!==label) text.textContent=label;
      const focused=box.getRootNode?.().activeElement;
      login.hidden=state!=='signed_out'; upgrade.hidden=!canBuy || !hasPrice;
      upgrade.textContent=state==='expired' && previousPro ? 'Pro 구독 갱신' : 'Pro로 업그레이드';
      refresh.hidden=state==='setup' || (!['expired','unavailable'].includes(state) && !(canBuy && upgrade.hidden) && !pendingUntil && note.hidden);
      logout.hidden=!settings || !['trial','expired','pro','unavailable'].includes(state);
      hosted.hidden=state!=='pro' || view.info?.provider==='yogi';
      for (const el of buttons.children) el.disabled=busy;
      if (focused?.hidden && buttons.contains?.(focused)) text.focus({preventScroll:true});
    }
    function apply(next) {
      if (!next?.account || !Number.isSafeInteger(next.modelRevision) || next.modelRevision<revision || signal?.aborted) return;
      revision=next.modelRevision;
      view=next;
      if (['pro','signed_out','setup'].includes(next.account.state) || pendingUntil<=Date.now()) pendingUntil=0;
      note.hidden=!pendingUntil;
      if (pendingUntil) note.textContent='결제 후 이 화면으로 돌아오면 자동으로 확인해요.';
      draw(); onChange?.(next); schedule();
    }
    function error(err) {note.textContent=err.message || '이용 상태를 확인할 수 없어요.'; note.hidden=false;draw();}
    function schedule() {
      clearTimeout(timer);
      if (document.hidden || signal?.aborted) return;
      const account=view?.account, now=Date.now();
      const rawEnd=account?.state==='pro' ? account.proEndsAt : account?.state==='trial' ? account.trialEndsAt : null;
      const end=Date.parse(rawEnd);
      const deadline=Number.isFinite(end) && end!==checkedEnd ? Math.max(0,end-now+100) : Infinity;
      const polling=pendingUntil>now ? 5000 : Infinity;
      if (deadline===Infinity && polling===Infinity) return;
      timer=setTimeout(()=>{
        if (deadline<=polling && Date.now()>=end) checkedEnd=end;
        void check();
      },Math.min(deadline,polling,2147483647));
    }
    function check() {
      if (checking || busy || document.hidden || signal?.aborted) return checking;
      const token=generation;
      checking=send('accountStatus').then(result=>{if(token===generation) apply(result);})
        .catch(err=>{if(token===generation) error(err);}).finally(()=>{checking=null;schedule();});
      return checking;
    }
    async function act(type) {
      if (busy || signal?.aborted) return;
      busy=true; generation++; note.hidden=true; draw();
      try {
        const next=await send(type,type==='accountCheckout' ? {expectedPriceKrw:view.account.monthlyPriceKrw} : undefined);
        if (signal?.aborted) return;
        if (type==='accountCheckout' && next.account.state!=='pro') pendingUntil=Date.now()+10*60*1000;
        apply(next);
      } catch(err) {
        if (signal?.aborted) return;
        if (type==='accountCheckout' && ['price_changed','store_unavailable'].includes(err.code)) {
          try { apply(await send('accountStatus')); }
          catch (refreshError) { if (!signal?.aborted) error(refreshError); return; }
        }
        if (!signal?.aborted) error(err);
      }
      finally {busy=false;draw();schedule();}
    }
    function returned() { if (!document.hidden) void check(); else clearTimeout(timer); }
    window.addEventListener('focus',returned,{signal});
    document.addEventListener('visibilitychange',returned,{signal});
    signal?.addEventListener('abort',()=>clearTimeout(timer),{once:true});
    draw();
    return {apply,check};
  }
  globalThis.YogiAccountUI=Object.freeze({bind});
})();

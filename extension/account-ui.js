// Shared account controls for the settings page and the isolated companion panel.
(() => {
  if (globalThis.YogiAccountUI) return;
  function bind(box,{send,settings=false,onChange,signal}) {
    const text=document.createElement('p'), buttons=document.createElement('div'), note=document.createElement('p');
    text.className='planStatus'; text.setAttribute('role','status');
    buttons.className='planButtons'; note.className='planNote'; note.setAttribute('role','status'); note.hidden=true;
    box.append(text,buttons,note);
    let view=null, busy=false, pendingUntil=0, timer, checking=null, generation=0, revision=-1;
    function button(label,action) {
      const el=document.createElement('button');
      el.type='button'; el.textContent=label;
      el.addEventListener('click',event=>{ if (event.isTrusted) void act(action); });
      buttons.append(el); return el;
    }
    const login=button('Google로 무료 시작','accountSignIn');
    const upgrade=button('Pro로 업그레이드','accountCheckout');
    const refresh=button('상태 다시 확인','accountStatus');
    const hosted=button('요기 기본 모델 사용','useHosted');
    const logout=button('로그아웃','accountSignOut');
    function draw() {
      const state=view?.account?.state, until=view?.account?.trialEndsAt;
      const end=until && Number.isFinite(Date.parse(until)) ? new Date(until).toLocaleDateString('ko-KR') : '';
      const labels={setup:'이 버전은 요기 로그인 서버에 아직 연결되지 않았어요.',signed_out:'카드 등록 없이 14일 동안 무료로 써 보세요.',
        trial:'무료 체험'+(end ? ' · '+end+'까지' : ''), expired:'무료 체험이 끝났어요.',pro:'요기 Pro 이용 중'};
      text.textContent=labels[state] || '이용 상태를 확인하고 있어요…';
      if (settings && state==='trial' && view.account.defaultModel)
        text.textContent+=' · 기본 모델 '+view.account.defaultModel;
      login.hidden=state!=='signed_out'; upgrade.hidden=!['trial','expired'].includes(state);
      refresh.hidden=!!state && state!=='setup' && !pendingUntil && note.hidden;
      logout.hidden=!settings || !['trial','expired','pro'].includes(state);
      hosted.hidden=!settings || state!=='pro' || view.info?.provider==='yogi';
      for (const el of buttons.children) el.disabled=busy;
    }
    function apply(next) {
      if (!next?.account || next.modelRevision<revision || signal?.aborted) return;
      revision=next.modelRevision;
      view=next;
      if (!['trial','expired'].includes(next.account.state) || pendingUntil<=Date.now()) pendingUntil=0;
      note.hidden=!pendingUntil;
      if (pendingUntil) note.textContent='결제 후 이 화면으로 돌아오면 자동으로 확인해요.';
      draw(); onChange?.(next);
    }
    function error(err) {note.textContent=err.message || '이용 상태를 확인할 수 없어요.'; note.hidden=false;draw();}
    function schedule() {
      clearTimeout(timer);
      if (pendingUntil>Date.now() && !document.hidden && !signal?.aborted)
        timer=setTimeout(()=>void check(),5000);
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
        const next=await send(type);
        if (signal?.aborted) return;
        if (type==='accountCheckout' && next.account.state!=='pro') {
          pendingUntil=Date.now()+10*60*1000;
        }
        apply(next);
      } catch(err) { if (!signal?.aborted) error(err); }
      finally {busy=false;draw();schedule();}
    }
    function returned() { if (!document.hidden) void check(); }
    window.addEventListener('focus',returned,{signal});
    document.addEventListener('visibilitychange',returned,{signal});
    signal?.addEventListener('abort',()=>clearTimeout(timer),{once:true});
    draw();
    return {apply,check};
  }
  globalThis.YogiAccountUI=Object.freeze({bind});
})();

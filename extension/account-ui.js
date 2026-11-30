// Shared account controls for the settings page and the isolated companion panel.
(() => {
  const uiText = globalThis.YogiI18n?.message || String.raw;
  if (globalThis.YogiAccountUI) return;
  function bind(box,{send,settings=false,onChange,summary,signal}) {
    const text=document.createElement('p'), buttons=document.createElement('div'), note=document.createElement('p');
    text.className='planStatus'; text.setAttribute('role','status'); text.tabIndex=-1;
    buttons.className='planButtons'; note.className='planNote'; note.setAttribute('role','status'); note.hidden=true;
    box.append(text,buttons,note);
    const amount=document.createElement('strong'), share=document.createElement('span');
    const meter=document.createElement('progress'), period=document.createElement('small');
    amount.setAttribute('role','status');
    // The adjacent text describes the same balance, including values below 1%.
    meter.setAttribute('aria-hidden','true');
    summary?.append(amount,share,meter,period);
    let view=null, busy=false, pendingUntil=0, timer, checking=null, generation=0, revision=-1, usageRevision=0, checkedEnd=0;
    let limitMessage='';
    const locale = () => globalThis.YogiI18n?.locale() || 'ko-KR';
    const dateTime = () => new Intl.DateTimeFormat(locale(),{dateStyle:'medium',timeStyle:'short'});
    function button(label,action,intervalMonths=1) {
      const el=document.createElement('button');
      el.type='button'; el.textContent=label;
      el.addEventListener('click',event=>{ if (event.isTrusted && !el.hidden && !el.disabled) void act(action,null,intervalMonths); });
      buttons.append(el); return el;
    }
    const login=button(uiText`Google로 로그인`,'accountSignIn');
    const upgrade=button(uiText`Pro로 업그레이드`,'accountCheckout');
    const annualUpgrade=button(uiText`연간 구독`,'accountCheckout',12);
    const refresh=button(uiText`상태 다시 확인`,'accountStatus');
    const logout=button(uiText`로그아웃`,'accountSignOut');
    function hasOffer(account) {
      return Number.isSafeInteger(account.monthlyPriceKrw) && account.monthlyPriceKrw>0 &&
        Number.isSafeInteger(account.proAllowance?.limit) && account.proAllowance.limit>0 &&
        ['tasks','krw'].includes(account.proAllowance.unit);
    }
    function freeExhaustion() {
      const account=view?.account, usage=account?.usage;
      if (account?.state!=='free' || usage?.unit!=='tasks' || usage.limit!==10 ||
          !Number.isSafeInteger(usage.used) || usage.used<usage.limit ||
          !(Date.parse(usage.resetsAt)>Date.now())) return null;
      const forSale=hasOffer(account);
      return {key:revision+'@'+usage.resetsAt,limit:usage.limit,resetsAt:usage.resetsAt,
        annualOffer:account.annualOffer ? {...account.annualOffer} : null,
        monthlyPriceKrw:forSale ? account.monthlyPriceKrw : null,
        proAllowance:forSale ? {...account.proAllowance} : null};
    }
    function draw() {
      login.textContent = uiText`Google로 로그인`;
      refresh.textContent = uiText`상태 다시 확인`;
      logout.textContent = uiText`로그아웃`;
      const account=view?.account || {}, state=account.state;
      const cutoff=Date.parse(account.proEndsAt);
      const until=Number.isFinite(cutoff) && cutoff!==Date.parse(account.usage?.resetsAt) ? uiText` · ${dateTime().format(cutoff)}까지` : '';
      const issueText={setup:uiText`운영자의 요기 서버 설정이 필요해요.`,network:uiText`서버에 연결할 수 없어요.`,
        limit:uiText`잠시 후 다시 확인해 주세요.`,service_busy:uiText`요기 서버에 요청이 몰렸어요. 잠시 후 다시 확인해 주세요.`,
        auth_busy:uiText`로그인 확인 요청이 몰렸어요. 잠시 후 다시 확인해 주세요.`,invalid:uiText`서버 응답을 확인할 수 없어요.`};
      const labels={
        update_required:uiText`새 이용권을 적용하려면 chrome://extensions에서 요기를 다시 로드한 뒤 이 페이지를 새로고침해 주세요.`,
        setup:uiText`이 설치본에는 로그인 설정이 없어요. 서비스 운영자가 제공하는 배포본을 설치해 주세요.`,
        signed_out:uiText`Google로 로그인하면 매달 10건까지 요기에 무료로 요청할 수 있어요.`,
        unavailable:uiText`로그인했지만 이용권 상태를 확인하지 못했어요. ${issueText[account.issue] || ''}`,
        free:uiText`요기 무료`,pro:(account.billingIntervalMonths===12 ? uiText`요기 Pro 연간 이용 중` : uiText`요기 Pro 이용 중`)+until,
      };
      let label=labels[state] || uiText`이용 상태를 확인하고 있어요…`;
      const active=state==='free' || state==='pro';
      if (active && !account.defaultModel) {
        if (state==='pro' && account.usage?.unit==='krw' && account.usage.limit===0)
          label+=uiText` · 이번 이용 기간에 쓸 수 있는 AI 예산이 없어요.`;
        else label+=uiText` · 지금은 요기에 요청을 보낼 수 없어요. 잠시 후 다시 확인해 주세요.`;
      }
      const showUsage=active && !!account.usage;
      limitMessage='';
      if (summary) summary.hidden=!showUsage;
      if (showUsage) {
        const {used,limit,unit,resetsAt}=account.usage;
        const monetary=unit==='krw', left=Math.max(0,limit-used);
        const percent=limit ? Math.floor(100*left/limit) : 0;
        const nextMonthlyBudget=account.billingIntervalMonths===12 && Date.parse(resetsAt)<cutoff;
        const displayLeft = left.toLocaleString(locale());
        let remaining = monetary ? uiText`AI 예산 ${displayLeft}원 남음` : uiText`요청 ${displayLeft}건 남음`;
        let portion=monetary ? (left>0 && percent===0 ? uiText`1% 미만` : percent+'%') : uiText`월 ${limit.toLocaleString(locale())}건`;
        const end=dateTime().format(Date.parse(resetsAt));
        let dates=(monetary ? uiText`총 ${limit.toLocaleString(locale())}원 · ` : '')+
          (state==='free' || nextMonthlyBudget ? uiText`${end} 갱신` : uiText`이번 이용 기간 ${end}까지`);
        if (left===0) {
          if (state==='free') {
            remaining=uiText`이번 달 무료 요청 ${limit}건을 다 썼어요`;
            dates=uiText`${end}부터 새 요청을 보낼 수 있어요.`;
          } else {
            remaining=limit===0 ? uiText`이번 회차에 쓸 수 있는 Pro 사용량이 없어요`
              : monetary ? uiText`이번 회차의 Pro AI 예산을 다 썼어요` : uiText`이번 회차의 Pro 요청을 다 썼어요`;
            if (nextMonthlyBudget) {
              remaining=uiText`이번 달 Pro AI 예산을 다 썼어요`;
              dates=uiText`${end}에 다음 달 AI 예산이 채워져요.`;
            } else dates=uiText`이번 이용 기간은 ${end}까지예요. 다음 구독 결제가 완료되면 새 사용량이 생겨요.`;
          }
          portion=monetary ? uiText`0원 남음` : uiText`0건 남음`;
          limitMessage=remaining+'. '+dates;
        }
        if (summary) {
          if (amount.textContent!==remaining) amount.textContent=remaining;
          if (share.textContent!==portion) share.textContent=portion;
          if (period.textContent!==dates) period.textContent=dates;
          meter.max=limit || 1;
          meter.value=left;
        } else label+=' · '+remaining+' · '+portion+' · '+dates;
      } else if (summary && amount.textContent) {
        amount.textContent=share.textContent=period.textContent='';
        meter.value=0;
      }
      const canBuy=state==='free';
      const price=account.monthlyPriceKrw;
      const included=account.proAllowance;
      const hasPrice=hasOffer(account);
      const annual=account.annualOffer;
      const sameBudget=hasPrice && annual && included.unit==='krw' && included.limit===annual.monthlyBudgetKrw;
      if (canBuy && sameBudget) {
        label+=uiText` · Pro는 매달 AI 예산 ${included.limit.toLocaleString(locale())}원을 제공해요. 표시 가격은 부가세를 포함해요.`;
      } else if (canBuy && hasPrice) {
        const allowance=included.limit.toLocaleString(locale());
        const detail=included.unit==='krw' ? uiText`AI 예산 ${allowance}원` : uiText`요청 ${allowance}건`;
        label+=uiText` · Pro 월 ${price.toLocaleString(locale())}원 (부가세 포함) · ${detail}`;
      } else if (canBuy && !annual) label+=uiText` · Pro 구독 판매를 준비 중이에요.`;
      if (canBuy && sameBudget) label+=uiText` 연간은 1년에 한 번 결제해요.`;
      else if (canBuy && annual)
        label+=uiText` · 연간은 1년에 한 번 결제하며 매달 AI 예산 ${annual.monthlyBudgetKrw.toLocaleString(locale())}원을 받아요.`;
      if (settings && state==='setup') label+=uiText` 소스에서 설치했다면 저장소의 docs/service-setup.md를 확인해 주세요.`;
      if (text.textContent!==label) text.textContent=label;
      const focused=box.getRootNode?.().activeElement;
      login.hidden=state!=='signed_out'; upgrade.hidden=!canBuy || !hasPrice; annualUpgrade.hidden=!canBuy || !annual;
      upgrade.textContent=canBuy && annual && hasPrice ? uiText`월간 구독 · ${price.toLocaleString(locale())}원` : uiText`Pro로 업그레이드`;
      if (annual) annualUpgrade.textContent=uiText`연간 구독 · ${annual.priceKrw.toLocaleString(locale())}원`;
      refresh.hidden=['setup','update_required'].includes(state) || (state!=='unavailable' && !(canBuy && upgrade.hidden && annualUpgrade.hidden) && !(active && !account.defaultModel) && !pendingUntil && note.hidden);
      logout.hidden=!settings || !['free','pro','unavailable'].includes(state);
      for (const el of buttons.children) el.disabled=busy;
      if (focused?.hidden && buttons.contains?.(focused)) text.focus({preventScroll:true});
    }
    function apply(next) {
      if (!next?.account || !Number.isSafeInteger(next.modelRevision) || next.modelRevision<revision || signal?.aborted) return;
      const nextUsage=Number.isSafeInteger(next.usageRevision) ? next.usageRevision : 0;
      if (next.modelRevision===revision && nextUsage<usageRevision) return;
      if (next.modelRevision!==revision) pendingUntil=0;
      revision=next.modelRevision;
      usageRevision=nextUsage;
      // An open settings page may temporarily talk to the previous extension worker.
      // Only a worker enforcing the monthly allowance may offer this checkout.
      if ((next.includedAI!==true || next.monthlyQuota!==true) && ['free','trial','pro','expired'].includes(next.account.state))
        next={...next,account:{state:'update_required'}};
      view=next;
      if (['pro','signed_out','setup','update_required'].includes(next.account.state) || pendingUntil<=Date.now()) pendingUntil=0;
      note.hidden=!pendingUntil;
      if (pendingUntil) note.textContent=uiText`결제 후 이 화면으로 돌아오면 자동으로 확인해요.`;
      draw(); onChange?.(next); schedule();
    }
    function error(err) {
      note.textContent=err?.message || uiText`이용 상태를 확인할 수 없어요.`; note.hidden=false;draw();
      return {ok:false,message:note.textContent};
    }
    function schedule() {
      clearTimeout(timer);
      if (document.hidden || signal?.aborted) return;
      const account=view?.account, now=Date.now();
      const deadlines=[account?.usage?.resetsAt, account?.state==='pro' ? account.proEndsAt : null]
        .map(value=>Date.parse(value)).filter(time=>Number.isFinite(time) && time>checkedEnd);
      const end=Math.min(...deadlines);
      const deadline=Math.max(0,end-now+100);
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
    async function act(type,displayed,intervalMonths=1) {
      if (busy || signal?.aborted) return {ok:false,message:uiText`이용 상태를 확인하고 있어요.`};
      const isCheckout=type==='accountCheckout';
      const fields=isCheckout ? {expectedPriceKrw:view?.account.monthlyPriceKrw,expectedAllowance:view?.account.proAllowance} : undefined;
      if (isCheckout && ![1,12].includes(intervalMonths)) return {ok:false,message:uiText`결제 주기를 다시 선택해 주세요.`};
      if (isCheckout && intervalMonths===12) {
        const annual=view?.account.annualOffer;
        if (!annual) return {ok:false,message:uiText`연간 구독 조건을 다시 확인해 주세요.`};
        fields.intervalMonths=12;
        fields.expectedPriceKrw=annual.priceKrw;
        fields.expectedAllowance={unit:'krw',limit:annual.monthlyBudgetKrw};
        fields.expectedModelRevision=revision;
      }
      if (displayed) {
        const offer=freeExhaustion();
        if (!offer || displayed.key!==offer.key)
          return {ok:false,message:uiText`이용 상태가 바뀌었어요. 현재 남은 사용량을 확인해 주세요.`};
        if (intervalMonths===12) {
          if (displayed.annualOffer?.priceKrw!==fields.expectedPriceKrw || displayed.annualOffer?.monthlyBudgetKrw!==fields.expectedAllowance.limit)
            return {ok:false,message:uiText`연간 구독 조건이 바뀌었어요. 새 조건을 확인한 뒤 다시 눌러 주세요.`};
        } else {
          if (!offer.proAllowance) return {ok:false,message:uiText`지금은 Pro 구독 판매를 준비 중이에요.`};
          if (displayed.monthlyPriceKrw!==offer.monthlyPriceKrw || displayed.proAllowance?.unit!==offer.proAllowance.unit ||
              displayed.proAllowance?.limit!==offer.proAllowance.limit)
            return {ok:false,message:uiText`구독 조건이 바뀌었어요. 새 조건을 확인한 뒤 다시 눌러 주세요.`};
        }
        fields.expectedModelRevision=revision;
        fields.expectedFreeResetAt=offer.resetsAt;
      }
      busy=true; generation++; note.hidden=true; draw();
      try {
        const next=await send(type,fields);
        if (signal?.aborted) return {ok:false};
        if (isCheckout && next.checkoutOpened!==false && next.modelRevision>=revision && next.account.state==='free')
          pendingUntil=Date.now()+10*60*1000;
        apply(next);
        if ((isCheckout && next.checkoutOpened===false) || (displayed && freeExhaustion()?.key!==displayed.key)) {
          const result={ok:false,message:uiText`이용 상태나 구독 조건이 바뀌었어요. 현재 이용권을 확인해 주세요.`};
          if (!displayed) { note.textContent=result.message; note.hidden=false; }
          return result;
        }
        return {ok:true};
      } catch(err) {
        if (signal?.aborted) return {ok:false};
        if (isCheckout && ['price_changed','store_unavailable','already_pro','stale','login','signed_out'].includes(err.code)) {
          try { apply(await send('accountStatus')); }
          catch (refreshError) { return signal?.aborted ? {ok:false} : error(refreshError); }
        }
        return signal?.aborted ? {ok:false} : error(err);
      }
      finally {busy=false;draw();schedule();}
    }
    function returned() { if (!document.hidden) void check(); else clearTimeout(timer); }
    window.addEventListener('focus',returned,{signal});
    document.addEventListener('visibilitychange',returned,{signal});
    signal?.addEventListener('abort',()=>clearTimeout(timer),{once:true});
    globalThis.YogiI18n?.onChange(draw, signal);
    draw();
    return {apply,check,get limitMessage() { return limitMessage; },get freeExhaustion() { return freeExhaustion(); },
      checkoutExhausted(displayed) {
        if (!displayed) return Promise.resolve({ok:false,message:uiText`이용 상태를 다시 확인해 주세요.`});
        return act('accountCheckout',displayed,displayed.intervalMonths);
      }};
  }
  globalThis.YogiAccountUI=Object.freeze({bind});
})();

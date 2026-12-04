// The stored binding invalidates running work when the account or plan changes. Only the
// current status returned by the authenticated service authorizes a paid action.
globalThis.YogiMembership = (() => {
  const uiText = globalThis.YogiI18n?.message || String.raw;
  const serviceName=() => uiText`요기 AI`;
  const descriptions = {
    get setup() { return uiText`요기의 로그인 서버가 아직 설정되지 않았어요.`; },
    get unavailable() { return uiText`이용권 상태를 확인하지 못했어요. 상태를 다시 확인해 주세요.`; },
    get signed_out() { return uiText`Google로 로그인하면 무료 작업을 시작할 수 있어요.`; },
    get stale() { return uiText`계정이나 이용 상태가 바뀌었어요. 현재 화면에서 다시 시도해 주세요.`; },
  };
  const transientIssues=['network','limit','auth_busy','service_busy'];
  function fail(code) { throw Object.assign(Error(descriptions[code]),{code}); }
  function publicView(a) {
    const issue=a.state==='unavailable' && (transientIssues.includes(a.issue) || ['setup','invalid'].includes(a.issue)) ? {issue:a.issue} : {};
    const usage=a.usage ? {used:a.usage.used,limit:a.usage.limit,unit:a.usage.unit,resetsAt:a.usage.resetsAt} : null;
    const proAllowance=a.proAllowance ? {unit:a.proAllowance.unit,limit:a.proAllowance.limit} : null;
    const annual=a.annualOffer;
    const annualOffer=Number.isSafeInteger(annual?.priceKrw) && annual.priceKrw>0 &&
      Number.isSafeInteger(annual.monthlyBudgetKrw) && annual.monthlyBudgetKrw>0
      ? {priceKrw:annual.priceKrw,monthlyBudgetKrw:annual.monthlyBudgetKrw} : null;
    return {state:a.state,...(a.usagePeriod==='day' ? {usagePeriod:'day'} : {}),
      ...(Array.isArray(a.sales) && Array.isArray(a.trials) ? {sales:a.sales,trials:a.trials,trial:a.trial===true} : {}), ...issue, usage, proAllowance, annualOffer,
      billingIntervalMonths:['pro','max'].includes(a.state) && [1,12].includes(a.billingIntervalMonths) ? a.billingIntervalMonths : null, proEndsAt:a.proEndsAt || null, defaultModel:a.defaultModel ? serviceName() : '',
      monthlyPriceKrw:Number.isSafeInteger(a.monthlyPriceKrw) && a.monthlyPriceKrw>0 ? a.monthlyPriceKrw : null};
  }
  async function selectionKey(account) {
    if (!account.defaultModel) return '';
    if (account.modelRevisionKey) return account.modelRevisionKey;
    // Older servers and saved bindings used the actual model ID as the revision.
    const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('yogi-model/'+account.defaultModel));
    return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
  }
  function check(view) {
    if (!['free','pro','max'].includes(view.state)) fail(view.state in descriptions ? view.state : 'signed_out');
    return view;
  }
  async function unchanged(view) {
    if (view.session !== await YogiAccount.accountKey()) fail('stale');
    const until=['pro','max'].includes(view.state) ? view.proEndsAt : null;
    if (until && Date.parse(until)<=Date.now()) fail('stale');
  }
  async function load(session,statusOnly) {
    let account=await YogiAccount.status();
    // A transient status failure on arrival is not evidence of a different
    // subscription. Retry this read once before invalidating an in-flight goal.
    if (!statusOnly && session && account.state==='unavailable' && account.issue==='network') {
      if (session !== await YogiAccount.accountKey()) fail('stale');
      account=await YogiAccount.status();
    }
    const owner=await YogiAccount.userId();
    // A rejected refresh token is removed by status() during this call.
    if (account.state==='signed_out' && !owner) session='';
    if (session !== await YogiAccount.accountKey()) fail('stale');
    const view={...publicView(account),modelRevisionKey:await selectionKey(account),owner,session};
    if ((['free','pro','max','unavailable'].includes(account.state)) && (!owner || !session)) fail('stale');
    // An optional balance refresh must not replace a completed step or its
    // billing error when that separate status call temporarily loses network.
    if (statusOnly && account.state==='unavailable') return view;
    await serializeModel(async () => {
      if (session !== await YogiAccount.accountKey()) fail('stale');
      const old=await configStore.read();
      const previous=old.accountBinding || {};
      // A lost connection says nothing about the plan. Report it to the caller, but
      // keep the last verified binding so it cannot cancel work in other tabs.
      if (account.state==='unavailable' && transientIssues.includes(account.issue) && previous.session===session &&
          previous.owner===owner && ['free','pro','max'].includes(previous.state)) return;
      if (previous.session===session && previous.owner===owner && previous.state===account.state && previous.issue===account.issue &&
          (previous.proEndsAt ?? null)===view.proEndsAt &&
          await selectionKey(previous)===view.modelRevisionKey) {
        // Charging or settling usage must keep the same model revision
        // so all subsequent steps can finish and other tabs see the new balance.
        if (previous.trial!==view.trial || previous.usagePeriod!==view.usagePeriod ||
            JSON.stringify(previous.sales)!==JSON.stringify(view.sales) || JSON.stringify(previous.trials)!==JSON.stringify(view.trials) ||
            previous.defaultModel!==view.defaultModel || previous.modelRevisionKey!==view.modelRevisionKey ||
            (previous.monthlyPriceKrw ?? null)!==view.monthlyPriceKrw ||
            (previous.billingIntervalMonths ?? null)!==view.billingIntervalMonths ||
            previous.annualOffer?.priceKrw!==view.annualOffer?.priceKrw ||
            previous.annualOffer?.monthlyBudgetKrw!==view.annualOffer?.monthlyBudgetKrw ||
            previous.proAllowance?.unit!==account.proAllowance?.unit || previous.proAllowance?.limit!==account.proAllowance?.limit ||
            previous.usage?.unit!==account.usage?.unit ||
            previous.usage?.used!==account.usage?.used || previous.usage?.limit!==account.usage?.limit ||
            previous.usage?.resetsAt!==account.usage?.resetsAt)
          await chrome.storage.local.set({accountBinding:{...view,usageRevision:(previous.usageRevision || 0)+1}});
        return;
      }
      const update={accountBinding:view,modelRevision:old.modelRevision+1};
      if (session !== await YogiAccount.accountKey()) fail('stale');
      await chrome.storage.local.set(update);
      for (const request of inflight.values()) request.controller.abort();
    });
    return view;
  }
  let pending;
  async function read(statusOnly=false) {
    const session=await YogiAccount.accountKey();
    if (pending?.session===session) {
      const waiting=pending;
      const view=await waiting.promise;
      if (!statusOnly && waiting.statusOnly && view.state==='unavailable') return read();
      return view;
    }
    const promise=load(session,statusOnly);
    pending={session,promise,statusOnly};
    try { return await promise; }
    finally { if (pending?.promise===promise) pending=undefined; }
  }
  async function refreshAfterStep() {
    // A status request started before settlement may still show its old balance.
    const previous=pending?.promise;
    if (previous) await previous.catch(() => {});
    return read(true);
  }
  function can(view,feature) {
    if (!['free','pro','max'].includes(view?.state)) return false;
    if (view.state!=='free' && !(Date.parse(view.proEndsAt)>Date.now())) return false;
    if (feature==='connections') return view.state!=='free';
    if (feature==='parallel' || feature==='projects') return view.state==='max';
    return feature==='browser' || feature==='routines';
  }
  return {can,get serviceName() { return serviceName(); },read,check,publicView,unchanged,refreshAfterStep};
})();

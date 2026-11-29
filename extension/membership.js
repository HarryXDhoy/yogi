// The stored binding isolates profiles and invalidates running work. Only the
// current status returned by the authenticated service authorizes a paid action.
globalThis.YogiMembership = (() => {
  const descriptions = {
    setup:'요기의 로그인 서버가 아직 설정되지 않았어요.',
    unavailable:'이용권 상태를 확인하지 못했어요. 상태를 다시 확인해 주세요.',
    signed_out:'Google로 로그인하면 14일 무료 체험을 시작할 수 있어요.',
    expired:'이용 기간이 끝났어요. 요기 이용권에서 Pro를 구독하거나 갱신해 주세요.',
    pro_required:'Pro에서 원하는 모델을 연결할 수 있어요.',
    stale:'계정이나 이용 상태가 바뀌었어요. 현재 화면에서 다시 시도해 주세요.',
  };
  function fail(code) { throw Object.assign(Error(descriptions[code]),{code}); }
  function publicView(a) {
    const issue=a.state==='unavailable' && ['setup','network','limit','invalid'].includes(a.issue) ? {issue:a.issue} : {};
    return {state:a.state, ...issue, trialEndsAt:a.trialEndsAt || null, proEndsAt:a.proEndsAt || null, defaultModel:a.defaultModel || '',
      monthlyPriceKrw:Number.isSafeInteger(a.monthlyPriceKrw) && a.monthlyPriceKrw>0 ? a.monthlyPriceKrw : null};
  }
  function check(view,pro = false) {
    if (view.state !== 'trial' && view.state !== 'pro') fail(view.state in descriptions ? view.state : 'signed_out');
    if (pro && view.state !== 'pro') fail('pro_required');
    return view;
  }
  async function unchanged(view) {
    if (view.session !== await YogiAccount.accountKey()) fail('stale');
    const until=view.state==='trial' ? view.trialEndsAt : view.proEndsAt;
    if (until && Date.parse(until)<=Date.now()) fail('expired');
  }
  async function load(session) {
    const account=publicView(await YogiAccount.status());
    const owner=await YogiAccount.userId();
    // A rejected refresh token is removed by status() during this call.
    if (account.state==='signed_out' && !owner) session='';
    if (session !== await YogiAccount.accountKey()) fail('stale');
    const view={...account,owner,session};
    if ((account.state==='pro' || account.state==='trial' || account.state==='expired' || account.state==='unavailable') && (!owner || !session)) fail('stale');
    await serializeModel(async () => {
      if (session !== await YogiAccount.accountKey()) fail('stale');
      const old=await configStore.read();
      const previous=old.accountBinding || {};
      if (previous.session===session && previous.owner===owner && previous.state===account.state && previous.issue===account.issue &&
          previous.trialEndsAt===account.trialEndsAt && previous.proEndsAt===account.proEndsAt &&
          previous.defaultModel===account.defaultModel) {
        // Store pricing independently: a changed offer does not invalidate a
        // model decision already being made for this authorized user.
        if ((previous.monthlyPriceKrw ?? null)!==account.monthlyPriceKrw)
          await chrome.storage.local.set({accountBinding:view});
        return;
      }
      const update={accountBinding:view,modelRevision:old.modelRevision+1};
      if ((previous.owner || '')!==owner) {
        if (previous.owner || Object.keys(old.profiles).length) {
          update['yogiProfiles/'+(previous.owner || 'legacy')]={provider:old.provider,profiles:old.profiles,personalModel:old.personalModel};
        }
        const slot='yogiProfiles/'+owner;
        const saved=owner ? (await chrome.storage.local.get(slot))[slot] : null;
        Object.assign(update,{provider:saved?.provider || 'chatgpt',profiles:saved?.profiles || {},personalModel:saved?.personalModel===true});
      }
      if (session !== await YogiAccount.accountKey()) fail('stale');
      await chrome.storage.local.set(update);
      for (const request of inflight.values()) request.controller.abort();
    });
    return view;
  }
  let pending;
  async function read() {
    const session=await YogiAccount.accountKey();
    if (pending?.session===session) return pending.promise;
    const promise=load(session);
    pending={session,promise};
    try { return await promise; }
    finally { if (pending?.promise===promise) pending=undefined; }
  }
  return {read,check,publicView,unchanged};
})();

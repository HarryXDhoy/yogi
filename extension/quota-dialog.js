// The quota dialog stays in the extension's shadow tree, including while Chrome displays it in the top layer.
(() => {
  const uiText = globalThis.YogiI18n?.message || String.raw;
  if (globalThis.YogiQuotaDialog) return;
  const won = new Intl.NumberFormat('ko-KR');
  const resetDate = () => new Intl.DateTimeFormat(globalThis.YogiI18n?.locale() || 'ko-KR', {
    month:'long', day:'numeric', hour:'numeric', minute:'2-digit',
  });
  const style = `
    .yj-quota {
      --q-paper:#fff;--q-ink:#302f2b;--q-muted:#66645d;--q-line:#e3e1db;
      --q-surface:#f8f7f4;--q-hover:#eeede8;--q-action:#302f2b;--q-on-action:#fff;
      --q-accent:#7563a2;--q-focus:#366a9e;
      box-sizing:border-box;position:fixed;inset:0;margin:auto;padding:0;
      width:min(468px,calc(100vw - 28px));max-width:none;max-height:calc(100dvh - 28px);
      overflow:auto;overscroll-behavior:contain;border:1px solid var(--q-line);border-radius:16px;
      background:var(--q-paper);color:var(--q-ink);box-shadow:0 18px 70px #24211d2b,0 2px 8px #24211d12;
      pointer-events:auto;color-scheme:light;direction:ltr;text-align:start;word-break:keep-all;overflow-wrap:anywhere;
      font:16px/1.5 system-ui,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;letter-spacing:-.025em;
    }
    :host([data-theme-resolved="dark"]) .yj-quota {
      --q-paper:#252523;--q-ink:#f1f0eb;--q-muted:#b8b7af;--q-line:#45443f;
      --q-surface:#2c2c29;--q-hover:#383833;--q-action:#eeede8;--q-on-action:#292824;
      --q-accent:#bba6ec;--q-focus:#a8c9e8;color-scheme:dark;box-shadow:0 18px 70px #0007;
    }
    .yj-quota::backdrop{background:rgb(30 28 26 / 30%);pointer-events:auto}
    .yj-quota:not([open]), .yj-quota [hidden]{display:none!important}
    .yj-quota *{box-sizing:border-box}
    .yj-quota h2,.yj-quota h3,.yj-quota p{margin:0}
    .yj-quota button{font:inherit;letter-spacing:inherit;cursor:pointer}
    .yj-quota button:focus-visible{outline:2px solid var(--q-focus);outline-offset:2px}
    .yj-quota-content{position:relative;padding:28px}
    .yj-quota-free{display:flex;align-items:center;gap:8px;padding-right:40px;font-size:14px;font-weight:650;color:var(--q-muted)}
    .yj-quota-symbol{width:22px;height:22px;flex:none;color:var(--q-accent)}
    .yj-quota-close{position:absolute;right:14px;top:13px;display:grid;place-items:center;width:40px;height:40px;
      padding:0;border:none;border-radius:7px;background:transparent;color:var(--q-muted)}
    .yj-quota-close:hover,.yj-quota-wait:hover{background:var(--q-hover);color:var(--q-ink)}
    .yj-quota h2{margin:14px 0 6px;font-size:clamp(23px,4.4vw,29px);font-weight:740;line-height:1.3;letter-spacing:-.06em}
    .yj-quota h2:focus{outline:none}
    .yj-quota-reset{color:var(--q-muted);font-size:clamp(15px,var(--yj-guide-size,17px),20px)}
    .yj-quota-card{margin-top:22px;padding:18px;border:1px solid var(--q-line);border-radius:11px;background:var(--q-surface)}
    .yj-quota-heading{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
    .yj-quota-periods{display:inline-flex;border:1px solid var(--q-line);border-radius:7px;padding:2px;gap:2px}
    .yj-quota-periods button{min-height:32px;padding:3px 12px;border:0;background:transparent;color:var(--q-muted);
      border-radius:5px;font-size:14px;font-weight:600}
    .yj-quota-periods button[aria-pressed=true]{background:var(--q-action);color:var(--q-on-action)}
    .yj-quota-savings{margin-top:5px!important;color:var(--q-ink);font-size:14px}
    .yj-quota-card h3{font-size:18px;font-weight:700}
    .yj-quota-price{display:flex;align-items:baseline;flex-wrap:wrap;gap:5px;margin-top:6px!important}
    .yj-quota-price span{color:var(--q-muted);font-size:15px;font-weight:550}
    .yj-quota-price strong{font-size:30px;font-weight:720;line-height:1.25;letter-spacing:-.05em;font-variant-numeric:tabular-nums}
    .yj-quota-terms{color:var(--q-muted);font-size:14px}
    .yj-quota-allowance{padding-top:12px;margin-top:13px!important;border-top:1px solid var(--q-line);font-weight:550}
    .yj-quota-upgrade{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;min-height:44px;
      border:1px solid var(--q-action);border-radius:7px;background:var(--q-action);color:var(--q-on-action);
      margin-top:15px;padding:8px 12px;font-weight:650!important}
    .yj-quota-upgrade:hover:not(:disabled){filter:brightness(1.18)}
    .yj-quota-upgrade:disabled{opacity:.7;cursor:default}
    .yj-quota-wait{display:block;min-height:42px;margin:10px auto -6px;padding:6px 14px;
      color:var(--q-muted);border:0;border-radius:7px;background:transparent;font-size:15px!important}
    .yj-quota-note{margin-top:12px!important;color:var(--q-ink);font-size:15px}
    .yj-quota-note:empty{display:none}
    @media(max-width:360px),(max-height:460px){.yj-quota-content{padding:19px}.yj-quota h2{margin-top:10px}
      .yj-quota-card{margin-top:14px;padding:14px}.yj-quota-close{right:7px;top:6px}}
    @media(forced-colors:active){.yj-quota,.yj-quota-card,.yj-quota-upgrade{border:1px solid ButtonText}}
  `;
  const layout = `<div class="yj-quota-content" lang="ko">
    <div class="yj-quota-free">
      <svg class="yj-quota-symbol" viewBox="0 0 24 24" aria-hidden="true" fill="none">
        <path d="m3 2 18 8-8 2.1 4.3 6.2-3.2 2.2-4.3-6.2-3.6 5.2z" fill="currentColor"/>
      </svg>
      <span>요기 무료 · 남은 사용량 0%</span>
    </div>
    <button class="yj-quota-close" type="button" aria-label="이용 안내 닫기">
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="m3.5 3.5 9 9m0-9-9 9"/></svg>
    </button>
    <h2 id="yj-quota-title" tabindex="-1" autofocus>이번 달 무료 요청을 다 썼어요</h2>
    <p class="yj-quota-reset" id="yj-quota-reset"></p>
    <section class="yj-quota-card" aria-labelledby="yj-quota-plan" hidden>
      <div class="yj-quota-heading">
        <h3 id="yj-quota-plan">요기 Pro</h3>
        <div class="yj-quota-periods" role="group" aria-label="결제 주기" hidden>
          <button class="yj-quota-monthly" type="button" aria-pressed="true">월간</button>
          <button class="yj-quota-annual" type="button" aria-pressed="false">연간</button>
        </div>
      </div>
      <p class="yj-quota-price"><span>월</span> <strong></strong></p>
      <p class="yj-quota-terms">부가세 포함 · 매월 자동 결제</p>
      <p class="yj-quota-unavailable" role="status" hidden></p>
      <p class="yj-quota-savings" hidden></p>
      <p class="yj-quota-allowance"></p>
      <button class="yj-quota-upgrade" type="button">Pro로 업그레이드
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2 8h11M9 4l4 4-4 4"/></svg>
      </button>
    </section>
    <p class="yj-quota-note" role="status" aria-live="polite"></p>
    <button class="yj-quota-wait" type="button">다음 갱신까지 기다리기</button>
  </div>`;

  function mount(root, {onDismiss, onUpgrade, returnFocus, signal} = {}) {
    const doc = root.ownerDocument;
    const sheet = doc.createElement('style');
    sheet.textContent = style;
    const dialog = doc.createElement('dialog');
    dialog.className = 'yj-quota';
    dialog.setAttribute('aria-labelledby','yj-quota-title');
    dialog.setAttribute('aria-describedby','yj-quota-reset');
    dialog.innerHTML = layout;
    globalThis.YogiI18n?.bindMarkup(dialog);
    root.append(sheet,dialog);
    const find = selector => dialog.querySelector(selector);
    const close = find('.yj-quota-close'), wait = find('.yj-quota-wait'), buy = find('.yj-quota-upgrade');
    const card = find('.yj-quota-card'), note = find('.yj-quota-note'), title = find('#yj-quota-title');
    const periods=find('.yj-quota-periods'), month=find('.yj-quota-monthly'), year=find('.yj-quota-annual');
    const savings=find('.yj-quota-savings');
    let model, focusBefore, selectedMonths = 1, revision = 0, buying = false, handedOff = false, destroyed = false;

    function renderOffer() {
      if (model.modernPlans) {
        periods.hidden=savings.hidden=true;
        for (const selector of ['.yj-quota-price','.yj-quota-terms','.yj-quota-unavailable']) find(selector).hidden=true;
        find('#yj-quota-plan').textContent='Pro · Max';
        find('.yj-quota-allowance').hidden=false;
        find('.yj-quota-allowance').textContent=uiText`앱 연결과 긴 작업에 맞는 이용권을 골라보세요.`;
        card.hidden=typeof onUpgrade!=='function';
        buy.disabled=buying;buy.textContent=uiText`이용권 비교`;
        return;
      }
      find('#yj-quota-plan').textContent=uiText`요기 Pro`;
      buy.textContent=uiText`Pro로 업그레이드`;
      const monthly = Number.isSafeInteger(model.monthlyPriceKrw) && model.monthlyPriceKrw>0 &&
        Number.isSafeInteger(model.proAllowance?.limit) && model.proAllowance.limit>0 && ['krw','tasks'].includes(model.proAllowance.unit);
      const annual = Number.isSafeInteger(model.annualOffer?.priceKrw) && model.annualOffer.priceKrw>0 &&
        Number.isSafeInteger(model.annualOffer.monthlyBudgetKrw) && model.annualOffer.monthlyBudgetKrw>0;
      const yearly = selectedMonths===12;
      const quoted = yearly ? annual : monthly;
      periods.hidden=!(monthly && annual || !quoted && (monthly || annual));
      const unavailable=find('.yj-quota-unavailable');
      unavailable.hidden=quoted || !(monthly || annual);
      if (!unavailable.hidden) unavailable.textContent=uiText`${yearly ? uiText`연간` : uiText`월간`} 판매 조건이 바뀌었어요. 결제 주기를 다시 선택해 주세요.`;
      month.disabled=!monthly || buying || handedOff;
      year.disabled=!annual || buying || handedOff;
      month.setAttribute('aria-pressed',String(!yearly));
      year.setAttribute('aria-pressed',String(yearly));
      for (const selector of ['.yj-quota-price','.yj-quota-terms','.yj-quota-allowance']) find(selector).hidden=!quoted;
      savings.hidden=true;
      if (quoted) {
        const price=yearly ? model.annualOffer.priceKrw : model.monthlyPriceKrw;
        find('.yj-quota-price span').textContent=yearly ? uiText`연` : uiText`월`;
        find('.yj-quota-price strong').textContent=uiText`${won.format(price)}원`;
        find('.yj-quota-terms').textContent=yearly ? uiText`부가세 포함 · 1년에 한 번 자동 결제` : uiText`부가세 포함 · 매월 자동 결제`;
        const budget=yearly ? model.annualOffer.monthlyBudgetKrw : model.proAllowance.limit;
        const monetary=yearly || model.proAllowance.unit==='krw';
        find('.yj-quota-allowance').textContent=(yearly ? uiText`매달 ` : uiText`결제 회차마다 `)+(monetary
          ? uiText`AI 이용 예산 ${won.format(budget)}원` : uiText`요청 ${won.format(budget)}건`);
        if (yearly && monthly && model.proAllowance.unit==='krw' && model.proAllowance.limit===budget) {
          const discount=12*model.monthlyPriceKrw-price;
          if (discount>0) {
            savings.textContent=uiText`월간 12회보다 ${won.format(discount)}원 절약`;
            savings.hidden=false;
          }
        }
      }
      const canBuy=typeof onUpgrade==='function' && (monthly || annual);
      if ((!canBuy || !quoted) && root.activeElement===buy) wait.focus({preventScroll:true});
      card.hidden=!canBuy;
      buy.disabled=!canBuy || !quoted || buying || handedOff;
    }
    function choose(interval) {
      if (!dialog.open || !model || buying || handedOff) return;
      selectedMonths=interval;
      note.textContent='';
      renderOffer();
    }
    month.addEventListener('click',e=>{if(e.isTrusted && !month.disabled) choose(1);});
    year.addEventListener('click',e=>{if(e.isTrusted && !year.disabled) choose(12);});
    function show(next) {
      if (destroyed || signal?.aborted || !dialog.isConnected) return;
      const when = Date.parse(next?.resetsAt);
      if (!Number.isFinite(when) || !Number.isSafeInteger(next.limit) || next.limit <= 0) { hide(); return; }
      if (next.key !== model?.key || !dialog.open) {
        revision++;
        buying = handedOff = false;
        selectedMonths=next.monthlyPriceKrw || !next.annualOffer ? 1 : 12;
        note.textContent = '';
      }
      model = next;
      title.textContent = next.usagePeriod==='day' ? uiText`오늘의 무료 사용량을 다 썼어요.` : uiText`이번 달 무료 요청을 다 썼어요`;
      find('.yj-quota-reset').textContent = uiText`${resetDate().format(when)}에 무료 사용량이 100%로 채워져요.`;
      renderOffer();
      if (!dialog.open) {
        focusBefore = root.activeElement || doc.activeElement;
        dialog.showModal();
        title.focus({preventScroll:true});
      }
    }
    function hide() {
      if (!dialog.open) return;
      revision++;
      dialog.close();
      const target = focusBefore?.isConnected && focusBefore !== doc.body ? focusBefore : returnFocus?.();
      if (target?.isConnected && !target.disabled) target.focus({preventScroll:true});
      focusBefore = model = null;
    }
    function dismiss() {
      if (!dialog.open) return;
      hide();
      onDismiss?.();
    }
    function destroy() {
      if (destroyed) return;
      destroyed = true;
      hide();
      sheet.remove();
      dialog.remove();
    }
    close.addEventListener('click',e => { if (e.isTrusted) dismiss(); });
    wait.addEventListener('click',e => { if (e.isTrusted) dismiss(); });
    dialog.addEventListener('cancel',e => { e.preventDefault(); dismiss(); });
    // Chrome dispatches backdrop clicks to the dialog; padding and the scrollbar are inside its bounds.
    dialog.addEventListener('click',e => {
      if (!e.isTrusted || e.target !== dialog) return;
      const r = dialog.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX >= r.right || e.clientY < r.top || e.clientY >= r.bottom) dismiss();
    });
    dialog.addEventListener('keydown',e => {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); dismiss(); return; }
      if (e.key !== 'Tab') return;
      const focus = root.activeElement;
      if (e.shiftKey && (focus === close || focus === title)) { e.preventDefault(); wait.focus(); }
      else if (!e.shiftKey && focus === wait) { e.preventDefault(); close.focus(); }
    });
    buy.addEventListener('click',async e => {
      if (!e.isTrusted || !dialog.open || !model || card.hidden || buy.disabled) return;
      const current = revision;
      buying = true;
      renderOffer();
      note.textContent = uiText`결제창을 여는 중이에요…`;
      try {
        const result = await onUpgrade(e,selectedMonths===12 ? {...model,intervalMonths:12} : model);
        if (!dialog.open || revision !== current) return;
        handedOff = result?.ok === true;
        note.textContent = result?.message || (handedOff ? uiText`결제 후 돌아오면 이용권을 다시 확인해요.` : uiText`결제창을 열지 못했어요. 다시 시도해 주세요.`);
      } catch {
        if (dialog.open && revision === current) note.textContent = uiText`결제창을 열지 못했어요. 다시 시도해 주세요.`;
      } finally {
        if (dialog.open && revision === current) {
          buying = false;
          renderOffer();
        }
      }
    });
    globalThis.YogiI18n?.onChange(() => { if (dialog.open && model) show(model); }, signal);
    signal?.addEventListener('abort',destroy,{once:true});
    if (signal?.aborted) destroy();
    return {show, hide, destroy, get open() { return dialog.open; }};
  }

  globalThis.YogiQuotaDialog = Object.freeze({mount});
})();

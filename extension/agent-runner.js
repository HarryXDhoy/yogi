// Each decision belongs to one observation. Only the page adapter can act on its IDs.
(() => {
  if (globalThis.YogiAgentRunner) return;
  const maxSteps = 32;
  const clip = (text, n = 300) => String(text || '').slice(0, n);
  const normalize = s => String(s || '').normalize('NFKC').replace(/\s+/gu, ' ').trim();

  // Read only the current, granted document. A visible error caption is not
  // evidence of an HTTP response code (some sites return error pages with 200).
  function documentError() {
    const doc=globalThis.document;
    if (!doc || doc.visibilityState!=='visible') return null;
    const navigation=globalThis.performance?.getEntriesByType?.('navigation')?.[0];
    const code=navigation?.responseStatus;
    if (Number.isInteger(code) && code>=400 && code<=599 &&
        navigation.name?.split('#')[0]===location.href.split('#')[0]) return {code,source:'response'};
    const body=doc.body;
    if (!body || body.childElementCount>12 || body.querySelector('form,input,textarea,[contenteditable=true],article,nav,button,a[href]')) return null;
    const caption=/^(?:(?:HTTP|Error)\s+)?(400\s+Bad Request|401\s+Unauthorized|403\s+Forbidden|404\s+Not Found|410\s+Gone|429\s+Too Many Requests|500\s+Internal Server Error|502\s+Bad Gateway|503\s+Service Unavailable|504\s+Gateway Timeout)$/iu;
    const heading=body.querySelector('h1,pre');
    const line=(heading || body).innerText?.trim() || '';
    if (!caption.test(line) || !body.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})) return null;
    if (heading && (!heading.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) ||
        (!caption.test(doc.title.trim()) && body.innerText.trim()!==line))) return null;
    return {code:Number(caption.exec(line)[1].slice(0,3)),source:'page'};
  }
  function errorMessage(error) {
    return error.source==='response' ? '목적지 서버가 HTTP '+error.code+' 오류를 반환해 작업을 멈췄어요.' :
      '목적지 화면에 '+error.code+' 오류가 표시되어 작업을 멈췄어요.';
  }
  // A running goal can cross a pushState route only for the exact same-origin
  // destination of its issued action, even if Chrome paints after disarming.
  function documentRoute(initialURL) {
    let confirmed=initialURL, expected='';
    return {
      allow(nav) {
        expected='';
        if (!nav?.url || nav.newTab) return;
        const from=new URL(confirmed), to=new URL(nav.url);
        if (['http:','https:'].includes(from.protocol) && from.origin===to.origin && !to.username && !to.password)
          expected=to.href;
      },
      accepts(url) {
        if (url===confirmed) return true;
        if (!expected || url!==expected) return false;
        confirmed=url;
        expected='';
        return true;
      },
      disarm() { expected=''; },
    };
  }
  function observationId() {
    // HTTP pages can use getRandomValues even when randomUUID is unavailable.
    if (crypto.randomUUID) return crypto.randomUUID();
    const b = crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    const hex = Array.from(b, n => n.toString(16).padStart(2,'0')).join('');
    return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
  }
  async function digest(parts) {
    const data = new TextEncoder().encode(JSON.stringify(parts));
    if (!crypto.subtle) {
      // This is only a repeat-detection key. Document authority uses the random IDs.
      let hash = 2166136261;
      for (const n of data) hash = Math.imul(hash ^ n,16777619);
      return 'local-' + (hash >>> 0).toString(16) + '-' + data.length;
    }
    const bytes = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(bytes).slice(0, 12), n => n.toString(16).padStart(2, '0')).join('');
  }

  const manualBoundary = /(?:로그인|본인\s*인증|인증\s*코드|캡차|비밀번호|민감\s*정보|결제|송금|삭제|권한\s*(?:필요|요청)|사용자\s*(?:동의|승인)|직접\s*(?:승인|인증)|\b(?:captcha|password|sign[ -]?in|authentication|permission|approval|consent|payment|transfer funds|delete)\b)/iu;
  const temporary = /(?:아직|잠시|대기|로딩|나타나|표시되지|보이지|찾지\s*못|준비되지|화면.{0,12}갱신|\b(?:wait|loading|pending|yet|refreshing|not visible|not found)\b)/iu;
  function screenKey(frame) {
    // Observation IDs change even when the document does not. Visual masks and
    // input contents are deliberately absent from this local comparison.
    return JSON.stringify([frame.evidence, frame.candidates.map(c =>
      [c.name,c.role,c.context,c.state,c.actions,c.options,c.range,c.keys])]);
  }
  function pause(ms, signal) {
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
      const abort = () => { clearTimeout(timer); reject(signal.reason); };
      const timer = setTimeout(() => { signal.removeEventListener('abort',abort); resolve(); },ms);
      signal.addEventListener('abort',abort,{once:true});
    });
  }
  function writeAllowed(page, id, action, mode, goal) {
    if (action === 'type') return page.canType?.(id,mode,goal) === true;
    if (action === 'replace') return page.canReplace?.(id,mode,goal) === true;
    return true;
  }
  function candidateFor(row, page, mode, goal) {
    const actions = mode === 'guide' ? (row.actions.length ? row.actions : ['focus']) : row.actions.filter(action => action !== 'focus' &&
      writeAllowed(page,row.id,action,mode,goal) && (action !== 'press' || row.keys?.length));
    const {id,name,role,context,state} = row;
    return {id,name,role,context,state,actions,
      ...(actions.includes('select') && row.options ? {options:row.options} : {}),
      ...(actions.includes('select') && row.range ? {range:row.range} : {}),
      ...(actions.includes('press') ? {keys:row.keys} : {})};
  }
  function navigation(page,id,action,value,hit,manual=false) {
    if (action !== 'click' && action !== 'press') return null;
    return page.navigation ? page.navigation(id,action,value,manual) : action === 'click' ? hit.navigation : null;
  }

  async function run({goal, runId, page, signal, history = [], step = 0, decide, authorize, point,
    arm, follow, disarm, waitForNavigation, expectRoute, update, control, current, guideOnly = false, mode = 'auto'}) {
    if (guideOnly) mode = 'guide';
    if (!['auto','browser','ask','guide'].includes(mode)) throw Error('승인 방식을 다시 확인해 주세요.');
    guideOnly = mode === 'guide';
    const log = history.slice();
    const error=documentError();
    if (error) return {status:'blocked',message:errorMessage(error),history:log};
    const check = () => {
      signal.throwIfAborted();
      if (!current()) throw Error('활성 화면이 바뀌어 작업을 멈췄어요.');
    };
    const record = (action, target, result, key = '') => {
      log.push({action, target:clip(target, 110), result:clip(result), key});
      update({history:log.slice(), step});
    };
    let stalls = 0, blockedReplans = 0, arrivedURL='';
    while (step <= maxSteps) {
      check();
      // Even the last permitted action deserves a fresh, read-only result check.
      const finalCheck=step===maxSteps;
      step++;
      const frame = page.observe(goal);
      const observation = frame.evidence.slice(0, 20).map(line => clip(line)).filter(Boolean);
      const candidates = finalCheck ? [] : frame.candidates.map(c => candidateFor(c,page,mode,goal)).filter(c => c.actions.length);
      const payload = {goal, ...(guideOnly ? {actor:'user'} : {}), observationId:observationId(), observation, candidates,
        history:log.slice(-12).map(h => clip([h.action, h.target, h.result].filter(Boolean).join(' · ')))};
      update({message:finalCheck ? '마지막 조작의 결과를 확인하고 있어요…' : step + '단계 · 현재 화면을 읽고 있어요…'});
      let answer;
      try { answer = await decide(payload, frame.viewportMap, frame.layoutMap); }
      catch (err) {
        check();
        if (!['invalid','unverified','target_mismatch','no_match'].includes(err.code) || ++stalls >= 3) throw err;
        record('재관찰', '', '답변의 대상 또는 결과 근거가 현재 화면과 일치하지 않습니다. 새 관찰에서 다시 결정하세요.');
        continue;
      }
      check();
      if (!answer || answer.observationId !== payload.observationId) throw Error('이 화면에 대한 모델 답변을 확인하지 못했어요.');
      if (answer.action === 'blocked') {
        const reason = [answer.reason,answer.guide].join(' ');
        if (!manualBoundary.test(reason) && blockedReplans < 2) {
          const before = screenKey(frame);
          let changed = false;
          // Re-read immediately after inference; only a loading result warrants
          // a longer wait. Never ask the model again for the same blocked view.
          for (const ms of temporary.test(reason) ? [0,220,480,800] : [0]) {
            if (ms) await pause(ms,signal);
            check();
            if (screenKey(page.observe(goal)) !== before) { changed = true; break; }
          }
          if (changed) {
            blockedReplans++;
            record('재관찰','','다음 화면으로 바뀌었습니다. 새로 나타난 요소와 결과를 확인하세요.');
            continue;
          }
        }
        return {status:'blocked', message:answer.reason || answer.guide, history:log};
      }
      if (answer.action === 'done') {
        const proof = normalize(answer.value);
        // Verify again at display time. The page may have rerendered during inference.
        if (proof && observation.some(line => normalize(line).includes(proof)) &&
            page.observe(goal).evidence.some(line => normalize(line).includes(proof))) {
          return {status:'done', message:answer.guide, evidence:answer.value, history:log};
        }
        record('재관찰', '', '완료를 뒷받침할 결과가 현재 화면에서 확인되지 않았습니다.');
        if (++stalls >= 3) break;
        continue;
      }
      let row = candidates.find(c => c.id === answer.targetId);
      let hit = row && page.resolve(row.id);
      if (!hit || !row.actions.includes(answer.action) ||
          (answer.action === 'press' && !row.keys?.includes(answer.value))) {
        record('재관찰', '', '대상이 사라졌거나 이 동작을 지원하지 않습니다.');
        if (++stalls >= 3) break;
        continue;
      }
      if (guideOnly && answer.action==='replace') {
        const matched=page.guidedReplacement?.(row.id,answer.value);
        if (matched) {
          record('입력 확인',row.name,'요청한 값이 이미 이 입력칸에 있어요. 같은 입력을 반복하지 말고 다음 단계나 실제 결과를 확인하세요.');
          if (++stalls>=3) break;
          const focused=candidates.find(c=>c.id===matched.focusId);
          const active=focused && page.resolve(focused.id);
          if (!active) continue;
          row=focused; hit=active;
          answer={action:'press',value:'Tab',commitEdit:true,guide:'Tab을 눌러 이 칸의 입력을 마쳐 주세요.',reason:'입력칸을 벗어난 뒤 결과를 확인해요.'};
        }
      }
      const label = {click:'누르는 중',type:'입력하는 중',replace:'내용을 수정하는 중',press:'키를 누르는 중',select:'값을 선택하는 중',scroll:'스크롤하는 중'};
      const instruction = guideOnly && ['type','replace','select','press'].includes(answer.action) && !answer.guide.includes(answer.value)
        ? answer.guide + '\n' + answer.value : answer.guide;
      const actionLabel = guideOnly ? instruction : row.name + ' · ' + (label[answer.action] || '조작 중');
      const initialNav = navigation(page,row.id,answer.action,answer.value,hit,guideOnly);
      if (!guideOnly && arrivedURL && !initialNav?.newTab && initialNav?.url===arrivedURL && location.href===arrivedURL) {
        record('재계획',row.name,'이미 이 링크의 목적지에 도착했어요. 현재 화면에서 다음 작업에 필요한 다른 대상을 찾으세요.');
        if (++stalls>=3) break;
        continue;
      }
      update({message:actionLabel});
      if (guideOnly) {
        const nav=initialNav, watch=new AbortController();
        const cancel=()=>watch.abort();
        signal.addEventListener('abort',cancel,{once:true});
        let handedOff=false, armed=false;
        try {
          if (nav && !nav.fragment) {
            await arm({runId,goal,step,expectedURL:nav.url,newTab:nav.newTab,
              ...(answer.action==='press' ? {keyboardKey:answer.value} : {}),
              history:[...log,{action:'사용자 안내',target:clip(row.name,110),result:'목적지 화면에서 이동 결과를 확인하세요.'}]});
            armed=true;
            check();
          }
          if (nav) expectRoute?.(nav);
          const observed=page.waitForUser(row.id,answer,watch.signal);
          try { await point(hit,{...answer,guide:instruction},signal); }
          catch { check(); }
          const result=await observed;
          if (result.navigationPending) {
            const arrival=await waitForNavigation(nav,signal);
            if (arrival==='handoff') {
              handedOff=true;
              return {status:'handoff',message:'이동한 탭에서 다음 단계를 확인해요.',history:log};
            }
            if (arrival==='same-document') {
              arrivedURL=nav.url;
              record('사용자 '+answer.action,row.name,'안내한 목적지 주소로 이동한 것을 확인했어요.');
              stalls=0;
              continue;
            }
          }
          check();
          if (result.ok && result.changed) {
            record('사용자 '+answer.action,row.name,(result.evidence || []).join(' / '));
            stalls=blockedReplans=0;
          } else {
            record('재관찰',row.name,result.reason || '안내한 조작의 결과를 다시 확인하세요.');
            if (++stalls>=3) break;
          }
        } finally {
          cancel();
          signal.removeEventListener('abort',cancel);
          if (nav?.fragment) expectRoute?.(null);
          if (armed && !handedOff && !signal.aborted && current()) await disarm(runId);
        }
        continue;
      }
      try { await point(hit, {...answer,guide:actionLabel}, signal); }
      catch (err) {
        check();
        if (++stalls >= 3) break;
        record('재관찰', row.name, '커서가 도착하기 전에 대상이 바뀌었습니다.');
        continue;
      }
      check();
      const move = {id:row.id,action:answer.action,value:answer.value,direction:answer.value};
      // The action identity omits the random observation ID. Distinguish controls on
      // different screens and successive positions in a scrollable list.
      const identity = [location.origin, location.pathname, page.key(row.id), move.action, move.value];
      const key = await digest([...identity, row.state, observation]);
      const failedKey = await digest(identity);
      if (log.some(h => h.key === key || h.key === failedKey)) {
        record('재계획', row.name, '같은 상태에서 이미 시도한 행동입니다. 다른 동작이나 완료 근거를 찾으세요.');
        if (++stalls >= 3) break;
        continue;
      }
      const allowed = mode !== 'ask' || await authorize(hit, answer);
      check();
      if (!allowed) return {status:'blocked',message:'조작 승인을 받지 않아 멈췄어요.',history:log};
      const latest = page.resolve(row.id);
      const nav = latest && navigation(page,row.id,move.action,move.value,latest);
      if (!latest || latest.element !== hit.element || nav?.url !== initialNav?.url ||
          !!nav?.newTab !== !!initialNav?.newTab || !writeAllowed(page,row.id,move.action,mode,goal)) {
        record('재관찰', row.name, '행동 직전에 대상이 교체됐습니다.');
        if (++stalls >= 3) break;
        continue;
      }
      const checkpoint = nav && {runId,goal,step,expectedURL:nav.url,newTab:nav.newTab,
        ...(move.action === 'press' ? {keyboardKey:move.value} : {}),history:[...log,
          {action:move.action,target:clip(row.name,110),result:'이동 요청. 도착 화면에서 확인하세요.',key}].slice(-32)};
      const followLink = !!follow && move.action === 'click' && nav?.newTab && latest.element.tagName === 'A';
      if (checkpoint && !followLink) await arm(checkpoint);
      let result, handedOff = false;
      try {
        check();
        result = await control(move.action, async () => {
          check();
          if (followLink) {
            const link = page.resolve(row.id);
            const destination = link && navigation(page,row.id,move.action,move.value,link);
            if (link?.element !== latest.element || !destination?.newTab || destination.url !== nav.url)
              return {ok:false,changed:false,reason:'링크의 대상이 바뀌었습니다.'};
            const opened = await follow(checkpoint);
            return {ok:!!opened?.opened,changed:!!opened?.opened,handoff:!!opened?.opened,
              reason:'목적지 탭을 열지 못했어요.'};
          }
          if (!writeAllowed(page,row.id,move.action,mode,goal))
            return {ok:false,changed:false,reason:'입력할 내용이나 선택 범위가 바뀌었습니다.'};
          return page.execute(move, {signal,navigation:nav || undefined,allowWrite:true,
            allowExisting:true,mode,question:goal,goal});
        },nav);
        if (result.handoff) {
          handedOff = true;
          return {status:'handoff',message:'새 탭을 열었어요. 작업 전달 상태를 확인하고 있어요.',history:checkpoint.history};
        }
        if (result.navigationPending) {
          const arrival = await waitForNavigation(nav, signal);
          if (arrival === 'handoff') {
            handedOff = true;
            return {status:'handoff',message:'탭 이동을 요청했어요. 목적지에서 요기가 작업을 받았는지 확인하고 있어요.',history:log};
          }
          if (arrival==='same-document') {
            arrivedURL=nav.url;
            const before=screenKey(frame), evidence=['현재 문서의 주소가 요청한 링크와 일치해요.'];
            for (const wait of [0,100,250,450]) {
              if (wait) await pause(wait,signal);
              check();
              if (screenKey(page.observe(goal))!==before) {
                evidence.push('이동 후 화면의 요소나 문구가 바뀐 것을 확인했어요.');
                break;
              }
            }
            result={ok:true,changed:true,evidence};
          } else result={ok:false,changed:false,reason:'클릭 후 목적지 주소로 이동하지 않았습니다.'};
        }
      } finally {
        // On full-document navigation pagehide aborts this runner. Its successor
        // consumes the checkpoint. A same-document or rejected click releases it.
        if (nav && !handedOff && !signal.aborted && current()) await disarm(runId);
      }
      check();
      const evidence = (result.evidence || []).slice(0, 3).join(' / ');
      const expected = ' · 예상 ' + clip(answer.reason, 90);
      if (!result.changed || !result.ok) {
        record(move.action, row.name, '예상한 변화 미확인. ' + (result.reason || evidence || '대상과 주변 단서를 다시 확인하세요.') + expected, failedKey);
        if (++stalls >= 3) break;
      } else {
        stalls = blockedReplans = 0;
        record(move.action, row.name, '화면 변화 확인. ' + (evidence || result.reason || '') + expected, key);
      }
    }
    return {status:'blocked',message:step >= maxSteps ? '단계 한도에 도달했어요. 아래 기록에서 마지막으로 확인한 화면을 볼 수 있어요.' :
      '현재 화면에서 목표에 가까워지는 변화를 확인하지 못해 멈췄어요.', history:log};
  }
  globalThis.YogiAgentRunner = Object.freeze({run,maxSteps,documentError,errorMessage,documentRoute});
})();

// Each decision belongs to one observation. Only the page adapter can act on its IDs.
(() => {
  const uiText = globalThis.YogiI18n?.message || String.raw;
  if (globalThis.YogiAgentRunner) return;
  const {windowSize,historySize}=YogiTaskLimits;
  const clip = (text, n = 300) => String(text || '').slice(0, n);
  const normalize = s => String(s || '').normalize('NFKC').replace(/\s+/gu, ' ').trim();
  const watchingSource = () => globalThis.document?.visibilityState==='visible' && document.hasFocus?.();
  const verificationHeading=/^(?:performing security verification|security (?:verification|check)|human verification|verify (?:that )?you(?: are|'re) (?:a )?human|are you (?:a )?human\??|사람인지 확인(?:해 주세요)?|보안 (?:확인|검증)(?: 중)?|로봇이 아님을 확인(?:해 주세요)?)[.!…]*$/iu;
  const verificationInstruction=/\b(?:verif(?:y|ies|ying) (?:that )?you (?:are|are not) (?:a )?(?:human|bot)|confirm (?:that )?you are (?:a )?human|complete (?:the|a) security check|security service to protect against (?:malicious )?bots|not a robot)\b|사람인지\s*확인|로봇이\s*아(?:닌지|님을)\s*확인/iu;
  const waitingTitle=/^(?:just a moment|checking your browser|잠시만(?: 기다려 주세요)?)[ .…!]*$/iu;
  function verificationScreen(doc) {
    if (!doc?.body?.querySelectorAll) return false;
    const visible=el=>el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true});
    for (const heading of doc.body.querySelectorAll('h1,h2,[role=heading]')) {
      if (!verificationHeading.test(normalize(heading.textContent)) || !visible(heading) ||
          !verificationHeading.test(normalize(heading.innerText))) continue;
      const dialog=heading.closest('dialog[open],[role=dialog][aria-modal=true],[role=alertdialog]');
      const pageTitle=normalize(doc.title);
      if (!dialog && (heading.closest('article,nav,aside') ||
          !waitingTitle.test(pageTitle) && !verificationHeading.test(pageTitle) &&
          (heading.tagName!=='H1' || doc.body.querySelector('article,nav')))) continue;
      // Corroborate with separate visible nearby text. Never read a whole ancestor's text or enter a challenge frame.
      const section=dialog || heading.closest('main,[role=main],section') || heading.parentElement;
      if (!section) continue;
      for (const el of section.querySelectorAll('p,label,[role=status],iframe[title],div')) {
        if (el.tagName==='DIV' && el.childElementCount || heading.contains(el) || el.contains(heading) || !visible(el)) continue;
        const text=normalize(el.tagName==='IFRAME' ? el.title : el.innerText);
        if (text.length<=650 && verificationInstruction.test(text)) return true;
      }
    }
    return false;
  }

  // Read only the current, granted document. A visible error caption is not
  // evidence of an HTTP response code (some sites return error pages with 200).
  function documentError(current) {
    const doc=globalThis.document;
    if (!doc || (doc.visibilityState!=='visible' && !current?.())) return null;
    if (verificationScreen(doc)) return {source:'verification'};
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
    if (error.source==='verification') return uiText`사이트에서 사람 확인을 요청했어요. 화면의 안내에 따라 직접 확인한 뒤 요기에 다시 요청해 주세요.`;
    return error.source==='response' ? uiText`목적지 서버가 HTTP ${error.code} 오류를 반환해 작업을 멈췄어요.` :
      uiText`목적지 화면에 ${error.code} 오류가 표시되어 작업을 멈췄어요.`;
  }
  // An issued link has an exact destination. A scripted button may instead
  // produce one public same-origin route while that click is being observed.
  function documentRoute(initialURL) {
    let confirmed=initialURL, expected='', scriptedUntil=0, settlingUntil=0, leavingUntil=0;
    const plain=url=>{ try { const u=new URL(url); return ['http:','https:'].includes(u.protocol) && !u.username && !u.password; } catch { return false; } };
    const sameSite=url=>plain(url) && new URL(url).origin===new URL(confirmed).origin;
    const publicHere=url=>sameSite(url) && globalThis.YogiPageAgent?.publicNavigationURL(url)===url;
    const confirm=url=>{ confirmed=url; expected=''; scriptedUntil=0; leavingUntil=0; return true; };
    return {
      // A page that has just received the task may still be rewriting its own address
      // (history.replaceState). Until the first action, follow public addresses on its origin.
      settle(ms) { settlingUntil=ms>0 ? Date.now()+ms : 0; },
      allow(nav) {
        expected=''; scriptedUntil=0; settlingUntil=0; leavingUntil=0;
        if (!nav?.url || nav.newTab) return;
        const from=new URL(confirmed), to=new URL(nav.url);
        if (nav.sameOriginClick && nav.url===confirmed) {
          scriptedUntil=Date.now()+5000;
          return;
        }
        if (!plain(nav.url) || !plain(confirmed)) return;
        // A link or search that loads another document: until it commits, the page being left
        // may rewrite its own address (a tracking parameter added on click).
        leavingUntil=Date.now()+5000;
        if (from.origin===to.origin) {
          expected=to.href;
          if (nav.allowRedirect) scriptedUntil=Date.now()+5000;
        }
      },
      accepts(url) {
        if (url===confirmed) return true;
        if (!expected && !scriptedUntil && !leavingUntil && settlingUntil>Date.now() && publicHere(url)) { confirmed=url; return true; }
        if (expected && url===expected) return confirm(url);
        // Tolerated while leaving, never treated as the destination: arrive() decides that
        // once the browser reports that no navigation is loading.
        if (leavingUntil) return leavingUntil>Date.now() && sameSite(url);
        return scriptedUntil>Date.now() && publicHere(url) ? confirm(url) : false;
      },
      // True while the address is only tolerated, not confirmed as this document's route.
      unsettled(url) { return url!==confirmed; },
      // The clicked navigation is not loading, so a changed address is where this document now is.
      arrive(url) {
        if (url===confirmed) return true;
        const ok=scriptedUntil>Date.now() && publicHere(url);
        leavingUntil=0;
        return ok ? confirm(url) : false;
      },
      disarm() { expected=''; scriptedUntil=0; leavingUntil=0; },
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

  const manualBoundary = /(?:로그인|전송|발송|제출|본인\s*인증|인증\s*코드|캡차|비밀번호|민감\s*정보|결제|송금|삭제|권한(?:이|을)?\s*(?:필요|요청)|사용자\s*(?:동의|승인)|직접\s*(?:승인|인증)|\b(?:captcha|password|sign[ -]?in|log[ -]?in|two[ -]factor|authentication|permission|approval|consent|payment|purchase|submit|send|transfer funds|delete)\b)/iu;
  // The planner's exact reply when nothing in the conversation answers a recall question.
  const memoryMiss = /^(?:현재 대화 기록에서 찾을 수 없어요|Couldn[’']t find that in this conversation)\.?$/iu;
  const temporary = /(?:아직|잠시|대기|로딩|나타나|표시되지|보이지|찾지\s*못|준비되지|화면.{0,12}갱신|\b(?:wait|loading|pending|yet|refreshing|not visible|not found)\b)/iu;
  function requiresUser(reason) {
    // A planner can explicitly rule out sign-in while reporting that public results are loading.
    // Strip only that requirement. A second requirement in the same reply still stops the run.
    const remaining=reason
      .replace(/(?:로그인|본인\s*인증|인증\s*코드|비밀번호|결제|사용자\s*(?:동의|승인)|권한)(?:할|이|가|은|는)?\s*필요(?:가|는|하지)?\s*(?:없(?:어요|습니다|고|으며|어)|않(?:아요|습니다|고|으며|아))/gu,' ')
      .replace(/\b(?:no\s+(?:login|sign-in|authentication|permission|approval|payment)\s+(?:is\s+)?(?:required|needed)|(?:login|sign-in|authentication|permission|approval|payment)\s+(?:is\s+)?not\s+(?:required|needed))\b/giu,' ');
    return manualBoundary.test(remaining);
  }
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
  function keepPosition(question) {
    const instruction = normalize(question).toLowerCase()
      .replace(/["'“‘`「][^"'”’`」]+["'”’`」]/gu, ' ');
    const compact = instruction.replace(/\s+/gu, '');
    return /스크롤(?:은|을|은아예)?(?:없이|금지|하지|하진|하지는|말고)|(?:내리|올리|움직이)지(?:말|마|않)|(?:지금|현재)?보이는(?:화면|내용|영역)(?:안|에서)?만|현재화면에서만/.test(compact) ||
      /\b(?:without scrolling|no scrolling|do not scroll|don['’]t scroll|visible (?:controls|elements) only)\b/i.test(instruction);
  }

  // A location question asks for the cursor itself as the result, in any approval mode.
  // Leave compound goals and ambiguous requests to the normal planner.
  function asksForControlLocation(goal) {
    const request=normalize(goal).replace(/[?!.。！？]+$/u,'').trim();
    const multipleClauses=/[.,;:!?。！？]|\S고\s|\S[아어]서\s|(?:한|연|누른|친)\s*(?:뒤|후|다음)|\b(?:and|then|after|before)\b/iu;
    if (multipleClauses.test(request)) return false;
    if (/(?:^|\s)(?:가리켜|짚어)\s*(?:줘(?:요)?|주세요|줄래(?:요)?)$/u.test(request)) return true;
    if (/^어디(?:를)?\s*(?:눌러(?:요|야\s*(?:해(?:요)?|하나요|돼(?:요)?))?|클릭해야\s*(?:해(?:요)?|하나요|돼(?:요)?))$/u.test(request) ||
        /^where (?:should|do) i click$/iu.test(request)) return true;
    const control=/^.*(?:검색\s*(?:창|칸)|입력\s*(?:창|칸|란)|버튼|메뉴|링크|아이콘|도구\s*모음|탭|체크\s*박스|슬라이더|드롭다운)(?:이|가|은|는|의|을|를)?\s*(.*)$/u.exec(request);
    if (control) {
      const ending=control[1];
      const where=/^(?:위치(?:가|는)?\s*)?어디(?:야|예요|죠|인가요|(?:에\s*)?\s*있(?:어(?:요)?|나(?:요)?|지|죠|을까(?:요)?))?$/u;
      const point=/^(?:위치(?:만|를)?\s*(?:알려|보여|가리켜)|가리켜|짚어)\s*(?:줘(?:요)?|주세요|줄래(?:요)?)$/u;
      return where.test(ending) || point.test(ending);
    }
    return /^(?:please\s+)?(?:where (?:is|can i find)|point (?:to|out)|show me where to find)\s+(?:[\w'-]+\s+)*(?:button|field|menu|tab|link|icon|slider|checkbox|toolbar|search (?:bar|box))$/iu.test(request);
  }
  function candidateFor(row, page, mode, goal, allowNewTabs, pointOnly) {
    const {id,name,role,context,state} = row;
    if (pointOnly) return {id,name,role,context,state,actions:role==='scrollbar' ? [] : ['focus']};
    const actions = mode === 'guide' ? row.actions.filter(a=>a!=='open_tab') : row.actions.filter(action => action !== 'focus' &&
      writeAllowed(page,row.id,action,mode,goal) && (action !== 'press' || row.keys?.length));
    if (mode === 'guide' && row.role !== 'scrollbar' && !actions.includes('focus')) actions.push('focus');
    // Keep new-tab links out of the choice list when the user asks to stay here.
    const permitted = allowNewTabs ? actions : actions.filter(action => {
      if (action==='open_tab') return false;
      if (action==='click' || action==='press') {
        if (page.navigation?.(row.id,action,action==='press' ? 'Enter' : '')?.newTab) return false;
      }
      return true;
    });
    return {id,name,role,context,state,actions:permitted,
      ...(actions.includes('select') && row.options ? {options:row.options} : {}),
      ...(actions.includes('select') && row.range ? {range:row.range} : {}),
      ...(actions.includes('press') ? {keys:row.keys} : {})};
  }
  function navigation(page,id,action,value,hit,manual=false) {
    if (!['click','press','open_tab'].includes(action)) return null;
    return page.navigation ? page.navigation(id,action,value,manual) : action === 'click' ? hit.navigation : null;
  }

  const activationRole=role=>['button','link','tab','menuitem','option','checkbox','radio','switch'].includes(role);
  const activationKey=key=>['Enter',' ','Space'].includes(key);

  // Reading a chosen file defaults to a response without control of the page.
  // Only the user's own request, never a file body or filename, can opt into web work.
  function requestsPageAction(goal) {
    const request = goal.replace(/“[^”]*”|‘[^’]*’|"[^"]*"|'[^']*'|`[^`]*`/gu, ' ');
    if (/(?:하지|누르지|클릭하지|열지|입력하지|조작하지|옮기지)\s*(?:말|마)|\b(?:do not|don't|without)\s+(?:click|open|type|edit|change|send|submit|use the browser)/iu.test(request)) return false;
    const directControl = /(?:클릭해|눌러|붙여\s*넣어|입력해|기입해|스크롤해|업로드해)(?:\s*(?:줘|주세요|주라|봐|주실래))?(?=[\s,.!?。]|$)|\b(?:click (?:the|on)|paste (?:it |the .{1,36})?(?:into|in)|fill (?:in|out) (?:the |this )?form|type into|enter into|navigate to|search the web)\b/iu;
    if (directControl.test(request)) return true;
    const webTarget = /https?:\/\/|웹|브라우저|사이트|페이지|탭|버튼|검색창|입력칸|양식|편집기|캘린더|달력|그래프|슬라이드|시트|폼에|문서에\s|\b(?:web|browser|site|page|tab|form|button|calendar|slide|graph|editor|field|sheet)\b/iu;
    const operation = /(?:열어|열고|열어서|검색해|선택해|채워|전환해|이동해|저장해|등록해|만들어|작성해|그려|추가해|넣어|바꿔|적어|옮겨|가리켜|업데이트해)(?:\s*(?:줘|주세요|주라|봐|주실래))?(?=[\s,.!?。]|$)|\b(?:open|search|create|insert|copy|add|enter|fill|select|edit|update|write|save|plot|draw)\b/iu;
    return webTarget.test(request) && operation.test(request);
  }
  class VerificationRequired extends Error {
    constructor(checkpoint) { super(errorMessage({source:'verification'})); this.checkpoint=checkpoint; }
  }
  async function run(options) {
    let attempt=options;
    while (true) {
      try { return await runSteps(attempt); }
      catch (error) {
        if (!(error instanceof VerificationRequired)) throw error;
        if (!options.waitForManual) return {status:'blocked',message:error.message,history:error.checkpoint.history};
        do {
          await options.waitForManual(uiText`사이트에서 사람 확인을 요청했어요. 사이트에서 확인을 마친 뒤 계속해 주세요.`,error.checkpoint);
          options.signal.throwIfAborted();
          if (!options.current()) return {status:'blocked',message:error.message,history:error.checkpoint.history};
        } while (verificationScreen(globalThis.document));
        attempt={...options,...error.checkpoint};
      }
    }
  }
  async function runSteps({goal, runId, page, signal, history = [], conversation = [], attachments = [], step = 0, plan, verifiedArrival=false, priorKeys=[], userAnswers=[], askUser, waitForManual, decide, assess, readElements, authorize, point,
    arm, follow, openDestination, returnDestination, returnTab, reference, tabDestinations = [], allowNewTabs = true, disarm, waitForNavigation, expectRoute, update, control, current, computer, guideOnly = false, mode = 'auto', subjectMode}) {
    if (guideOnly) mode = 'guide';
    if (!['auto','browser','ask','guide'].includes(mode)) throw Error(uiText`승인 방식을 다시 확인해 주세요.`);
    if (!YogiTaskLimits.validStep(step)) throw Error(uiText`현재 화면을 다시 관찰해 주세요.`);
    const log = history.slice(-historySize);
    const seenKeys=new Set([...priorKeys,...log.map(entry=>entry.key)].filter(YogiTaskLimits.validKey));
    const answers=userAnswers.slice();
    const answerContext=()=>askUser || answers.length ? {userAnswers:answers.slice()} : {};
    const handoffContext=()=>({
      ...(extended && seenKeys.size ? {priorKeys:[...seenKeys].filter(YogiTaskLimits.validKey).slice(-YogiTaskLimits.maxSteps)} : {}),
      ...(answers.length ? {userAnswers:answers.slice()} : {}),
    });
    const extended=YogiTaskLimits.extended(plan);
    let stepLimit=extended ? Math.max(windowSize,Math.ceil(step/windowSize)*windowSize) : windowSize;
    const check = () => {
      signal.throwIfAborted();
      if (!current()) throw Error(uiText`활성 화면이 바뀌어 작업을 멈췄어요.`);
      if (verificationScreen(globalThis.document)) throw new VerificationRequired({history:log,step:Math.min(step,stepLimit),userAnswers:answers,priorKeys:[...seenKeys]});
    };
    if (subjectMode==='explain') {
      check();
      const observation=page.observe(goal).evidence.slice(0,20);
      const payload={goal,observationId:observationId(),observation,candidates:[],conversation,history:[]};
      const answer=await decide(payload);
      check();
      if (answer.observationId===payload.observationId && answer.action==='done' && answer.value &&
          observation.some(line=>line.includes(answer.value))) {
        const final=page.observe(goal);
        if (final.evidence.some(line=>line.includes(answer.value))) {
          const message=final.selectionMoved ? uiText`선택했을 때 보이던 내용이에요. ${answer.guide}` : answer.guide;
          return {status:'answer',message,evidence:answer.value,history:log};
        }
      }
      return {status:'blocked',message:answer.action==='blocked' ? answer.reason : uiText`선택한 부분에서 설명의 근거를 확인하지 못했어요.`,history:log};
    }
    if (!subjectMode && attachments.length && !requestsPageAction(goal)) {
      check();
      update({message:uiText`첨부 파일을 읽고 있어요…`});
      const payload = {goal, observationId:observationId(), observation:[], history:[],
        candidates:[], conversation, attachments};
      const answer = await decide(payload);
      check();
      if (answer?.observationId === payload.observationId) {
        if (answer.action === 'file_answer') {
          const source = globalThis.YogiAgentModel.answerSource(answer,attachments);
          if (source) return {status:'answer',message:answer.guide,evidence:uiText`첨부 파일 · ${source.name}`,history:log};
        }
        if (answer.action === 'blocked') return {status:'blocked',message:answer.reason,history:log};
      }
      return {status:'blocked',message:uiText`이 파일에서 답을 확인하지 못했어요. 궁금한 내용을 조금 더 구체적으로 적어 주세요.`,history:log};
    }
    const error=documentError(current);
    if (error?.source==='verification') check();
    if (error) return {status:'blocked',message:errorMessage(error),history:log};
    async function clarify(question, options, kind) {
      if (!askUser || answers.length>=12 || answers.some(entry=>entry.question===question)) return '';
      const limit=kind==='lookup' ? 80 : 240;
      const answer=await askUser(question,options,limit);
      check();
      if (typeof answer!=='string' || !answer.trim() || answer.length>limit) return '';
      answers.push({question,answer:answer.trim(),...(kind ? {kind} : {})});
      return answer.trim();
    }
    let contract;
    if (assess && !subjectMode) {
      signal.throwIfAborted();
      const observationIdValue=observationId();
      contract=await assess({phase:'intent',listLookup:true,goal,observationId:observationIdValue,observation:[],candidates:[],conversation,history:[]});
      signal.throwIfAborted();
      if (!current() || contract?.observationId!==observationIdValue ||
          !['task','set_value','drag_value','visual_task','locate','list_lookup'].includes(contract.action)) throw Error(uiText`현재 화면을 다시 관찰해 주세요.`);
    }
    const lookup=contract?.action==='list_lookup';
    if (lookup && answers.some(entry=>entry.kind==='lookup')) {
      contract={...contract,value:answers.find(entry=>entry.kind==='lookup').answer};
    } else if (lookup && (!contract.value?.trim() || /^(?:(?:제|내|본인(?:의)?)\s*(?:이름|성명)|my (?:own )?name)$/iu.test(contract.value.trim()) || ![goal,...conversation.map(turn=>turn.question)]
        .some(question=>question?.includes(contract.value)))) {
      const question=uiText`목록에서 확인할 이름이나 항목을 알려주세요.`;
      const term=await clarify(question,[],'lookup');
      if (!term) return {status:'blocked',message:question,history:log};
      contract={...contract,value:term};
    }
    const inspect=()=>lookup ? page.inspectLists(contract.value) : [];
    const pointOnly = subjectMode==='locate' || (contract ? contract.action==='locate' : asksForControlLocation(goal));
    if (pointOnly) mode = 'guide';
    guideOnly = mode === 'guide';
    const keepScrollPosition=keepPosition(goal);
    let selection;
    const record = (action, target, result, key = '', value = '', decision = selection) => {
      if (key) seenKeys.add(key);
      if (log.length===historySize) log.shift();
      log.push({action, target:clip(target, 110), result:clip(result), key, ...(value ? {value} : {}), ...(decision ? {decision} : {})});
      update({history:log.slice(), step});
    };
    const destinations = allowNewTabs && !guideOnly && openDestination ? await Promise.all(tabDestinations.map(async site =>
      ({...site,action:'open_tab',key:await digest([site.recovery ? 'recover' : 'open_tab',site.url])}))) : [];
    if (allowNewTabs && !guideOnly && returnDestination && returnTab?.name)
      destinations.push({name:returnTab.name,action:'return_tab',key:await digest(['return_tab',location.href,returnTab.name])});
    // The worker delivers a lookup to its requesting document. A replan can
    // still quote it; once work starts here, only local evidence proves an edit.
    const arrivalStep = step;
    const references = reference?.source && Array.isArray(reference.evidence) ?
      reference.evidence.slice(0,4).map(quote=>({quote,line:clip(uiText`다녀온 탭 ${reference.source} · ${quote}`)})) : [];
    const arrivalURL=location.href;
    let canReportLookup=true;
    function plannerHistory(limit, width, includeLookup) {
      const lookup=includeLookup ? references.map(r=>clip(r.line,width)) : [];
      const recent=log.slice(-(limit-lookup.length)).map(entry=>
        clip([entry.action,entry.target,entry.result].filter(Boolean).join(' · '),width));
      return [...lookup,...recent];
    }
    const failedClicks=new Map();
    const visitedSurfaces=new Set();
    const automatic=mode==='auto' || mode==='browser';
    const replannedSteps=new Set(), waitedViews=new Set(), rejectedCompletions=new Map();
    // What Yogi itself did and confirmed in this task. An earlier page's search box is gone
    // by the time the result is checked, so the checker reads these beside the current page.
    const receiptLabel=uiText`이 작업에서 확인한 조작`;
    const actionReceipts=()=>log.filter(entry=>entry.key && ['click','type','replace','press','select','open_tab'].includes(entry.action) &&
      !/^(?:예상한 변화 미확인|Expected change not confirmed)/u.test(entry.result))
      .slice(-6).map(entry=>clip([receiptLabel,entry.action,entry.target,entry.value].filter(Boolean).join(' · ')));
    // The text Yogi entered or the option it chose, kept with the action so a later check can read it.
    const enteredValue=move=>['type','replace','select'].includes(move.action) && typeof move.value==='string' ? clip(move.value,120) : '';
    let stalls=0, blockedReplans=0, lastNonScrollStep=step, lastVerifiedStep=step;
    let arrivedURL='', previousView='', lastObstacle='';
    while (step <= stepLimit) {
      if (extended && step===stepLimit && stepLimit<YogiTaskLimits.maxSteps &&
          lastVerifiedStep>stepLimit-windowSize && (lastVerifiedStep>arrivalStep || verifiedArrival)) stepLimit+=windowSize;
      check();
      // Even the last permitted action deserves a fresh, read-only result check.
      const finalCheck=step===stepLimit;
      step++;
      selection=undefined;
      let frame = page.observe(goal);
      if (step===arrivalStep+1 && arrivalStep>0) {
        // Frameworks may mount the new view after Chrome's load event.
        for (const ms of [120,300,650,1100,1600]) {
          if (frame.candidates.some(c=>c.role!=='scrollbar' && c.actions.length) ||
              frame.evidence.some(line=>line.length>12 && !/(?:loading|please wait|로딩|불러오는 중)/iu.test(line))) break;
          await pause(ms,signal); check(); frame=page.observe(goal);
        }
      }
      if (location.href!==arrivalURL) references.length=0;
      const receipts = canReportLookup ? references : [];
      if (automatic && computer && (!contract || ['visual_task','drag_value'].includes(contract.action)) && !subjectMode && !attachments.length && !finalCheck) {
        const recent=plannerHistory(8,210,true);
        const visual=await computer({frame,contract,...answerContext(),visitedSurfaces,history:recent,remaining:stepLimit-step+1,record});
        check();
        if (visual) {
          canReportLookup=false;
          // The visual executor consumed this iteration. Its receipts survive a
          // handoff, and the next DOM action must receive entirely fresh IDs.
          step+=Math.max(0,visual.turns-1);
          if (visual.status!=='continue') return {...visual,history:log};
          continue;
        }
      }
      const localEvidence = [...inspect().map(item=>item.line),...frame.evidence].slice(0,20-receipts.length).map(line=>clip(line)).filter(Boolean);
      const observation = [...localEvidence,...receipts.map(r=>r.line)];
      const observedURL = location.href;
      const stateKey = screenKey(frame);
      const view=observedURL+'\n'+stateKey;
      // Unrelated page updates (clocks, feeds) are not evidence of a successful
      // action. Permit a bounded fresh look, but only verified actions reset stalls.
      const freshLook=automatic && stalls>=3 && view!==previousView && blockedReplans<2;
      previousView=view;
      const clickState=row=>JSON.stringify([observedURL,row.state,lastNonScrollStep]);
      let candidates = finalCheck ? [] : frame.candidates.filter(c=>!keepScrollPosition || c.role!=='scrollbar').map(c => {
        const choice=candidateFor(c,page,mode,goal,allowNewTabs,pointOnly);
        if (subjectMode==='act') choice.actions=choice.actions.filter(action=>action==='click' || guideOnly && action==='focus');
        if (failedClicks.size && failedClicks.get(page.key(c.id))===clickState(c)) {
          choice.actions=choice.actions.filter(a=>a!=='click');
          if (choice.keys && activationRole(c.role)) {
            choice.keys=choice.keys.filter(k=>!activationKey(k));
            if (!choice.keys.length) choice.actions=choice.actions.filter(a=>a!=='press');
          }
        }
        return choice;
      }).filter(c => c.actions.length);
      const frameId = observationId();
      let inspected;
      if (readElements && !guideOnly) {
        page.bindDecisionTargets(frameId,candidates);
        const elements = await readElements(frameId,candidates.map(row=>row.id));
        check();
        inspected = new Map(elements.map(element=>[element.id,element]));
        candidates = candidates.flatMap(row => {
          const element = inspected.get(row.id);
          if (!element || element.states.disabled === 'true') return [];
          const state = Object.entries(element.states).map(([name,value])=>name+'='+value);
          if (element.role && element.role !== row.role) state.push('AX '+element.role);
          return [{...row,state:[row.state,...state].filter(Boolean).join(', ').slice(0,200)}];
        });
      }
      const routes = new Map();
      if (!finalCheck) {
        for (const site of destinations) {
          if (seenKeys.has(site.key) || candidates.length>=100) continue;
          const id = 'tab_'+frameId+'_'+routes.size;
          routes.set(id,site);
          candidates.push({id,role:'browser',name:site.name,actions:[site.action]});
        }
      }
      let recovering=false;
      if (freshLook && !finalCheck) {
        blockedReplans++;
        recovering=true;
        record(uiText`재관찰`,'',uiText`화면의 일부가 바뀌었습니다. 작업에 필요한 대상이나 결과가 생겼는지 확인하세요.`);
      } else if (stalls>=3 && !finalCheck) {
        if (!automatic) break;
        recovering=true;
        if (replannedSteps.has(lastVerifiedStep) || replannedSteps.size>=3) break;
        replannedSteps.add(lastVerifiedStep);
        record(uiText`다른 방법 찾기`,'',[lastObstacle,uiText`현재 보이는 메뉴·검색·편집기 중 목표와 관련된 다른 경로를 선택하거나 화면에 생긴 결과를 확인하세요.`].filter(Boolean).join(' · '));
      }
      const payload = {goal, ...answerContext(), ...(guideOnly ? {actor:'user'} : {}), observationId:frameId, observation, candidates, conversation,
        ...(attachments.length ? {attachments} : {}),
        history:plannerHistory(12,300,!canReportLookup)};
      update({recovering,message:recovering ? uiText`다른 방법을 찾고 있어요…` :
        finalCheck ? uiText`마지막 조작의 결과를 확인하고 있어요…` : uiText`${step}단계 · 현재 화면을 읽고 있어요…`});
      const scrollOrigins=new Map(candidates.filter(row=>row.role==='scrollbar')
        .map(row=>[row.id,page.scrollPosition?.(row.id)?.top]));
      let answer;
      try {
        check();
        answer = await decide(payload, frame.viewportMap, frame.layoutMap);
      } catch (err) {
        check();
        if (!['invalid','unverified','target_mismatch','no_match'].includes(err.code)) throw err;
        stalls++;
        if (!automatic && stalls>=3) throw err;
        record(uiText`재관찰`, '', uiText`답변의 대상 또는 결과 근거가 현재 화면과 일치하지 않습니다. 새 관찰에서 다시 결정하세요.`);
        continue;
      }
      check();
      if (!answer || answer.observationId !== payload.observationId) {
        stalls++;
        record(uiText`재관찰`,'',uiText`이전 화면의 응답을 버렸어요. 현재 화면에서 대상을 다시 찾으세요.`);
        continue;
      }
      if (answer.decision) selection={...answer.decision,observationId:answer.observationId,targetId:answer.targetId,action:answer.action};
      if (answer.action==='ask_user') {
        if (finalCheck || !askUser) return {status:'blocked',message:answer.guide,history:log};
        const question=answer.guide.trim();
        if (answers.some(entry=>entry.question===question)) {
          record(uiText`재계획`,'',uiText`사용자 선택`);
          stalls++;
          continue;
        }
        if (!await clarify(question,answer.value ? answer.value.split('\n') : []))
          return {status:'blocked',message:question,history:log};
        // A user may answer long after the observation was issued. Obtain new IDs and positions.
        stalls=blockedReplans=0;
        continue;
      }
      if (pointOnly && ['recall','done'].includes(answer.action)) {
        stalls++;
        record(uiText`재관찰`,'',uiText`현재 화면에서 요청한 요소를 찾아 커서로 가리켜 주세요.`);
        continue;
      }
      if (answer.action === 'file_answer') {
        stalls++;
        record(uiText`재관찰`,'',uiText`첨부 내용은 웹 작업의 완료 근거가 아닙니다. 요청한 작업을 현재 페이지에서 수행하고 효과를 확인하세요.`);
        continue;
      }
      if (answer.action === 'recall') {
        const quote = answer.value;
        const inThread = typeof quote === 'string' && quote.trim() && quote.length <= 300 &&
          conversation.some(turn => [turn.question, turn.answer, turn.draft]
            .some(field => typeof field === 'string' && field.includes(quote)));
        // An archived quote answers a question about the conversation. It cannot
        // establish that an in-progress browser operation has succeeded.
        if (inThread && answer.targetId === '' && arrivalStep === 0 &&
            log.every(entry => entry.action === '재관찰' || entry.action === uiText`재관찰`)) {
          return {status:'recall',message:uiText`이 대화에서 찾은 내용이에요.
${quote}`,history:log};
        }
        stalls++;
        record(uiText`재관찰`,'',uiText`대화 기록의 인용으로 현재 화면의 작업 결과를 확인할 수 없어요.`);
        continue;
      }
      if (answer.action === 'blocked') {
        const reason = [answer.reason,answer.guide].join(' ');
        const reported=clip(answer.reason || answer.guide || uiText`요청한 결과를 화면에서 확인하지 못했어요.`,160);
        lastObstacle=lookup ? uiText`목록 확인을 마치지 못했어요. ${reported}` : reported;
        if (!finalCheck && waitForManual && requiresUser(reason)) {
          record(uiText`사용자 확인`, '', reported);
          await waitForManual(uiText`사이트에서 필요한 단계를 직접 마친 뒤 계속해 주세요.`,{step,history:log,...handoffContext()});
          check();
          record(uiText`재관찰`, '', uiText`사용자가 직접 조작을 마쳤어요. 현재 화면에서 결과를 다시 확인하세요.`);
          stalls=blockedReplans=0;
          continue;
        }
        if (memoryMiss.test(String(answer.reason).trim()) || requiresUser(reason))
          return {status:'blocked',message:lastObstacle,history:log};
        if (blockedReplans < 2) {
          const firstLook=!waitedViews.has(view);
          waitedViews.add(view);
          let changed = false;
          // Re-read immediately after inference; only a loading result warrants
          // a longer wait. Fresh IDs are acquired again before acting.
          const loading=!frame.candidates.length || temporary.test(reason);
          const waits=firstLook ? (loading ? [0,220,480,800,1200,1600] : [0,180,350]) : [0];
          for (const ms of waits) {
            if (ms) await pause(ms,signal);
            check();
            if (location.href!==observedURL || screenKey(page.observe(goal))!==stateKey) { changed=true; break; }
          }
          if (changed) {
            lastObstacle='';
            blockedReplans++;
            record(uiText`재관찰`,'',uiText`다음 화면으로 바뀌었습니다. 새로 나타난 요소와 결과를 확인하세요.`);
            continue;
          }
        }
        if (!automatic || finalCheck || !candidates.length) return {status:'blocked',message:lastObstacle,history:log};
        stalls=3;
        continue;
      }
      if (answer.action === 'done' && assess && contract) {
        const read = () => {
          const fresh=page.observe(goal);
          if (lookup) return inspect().filter(item=>!item.partial).map(item=>item.line);
          return ['set_value','drag_value'].includes(contract.action) ? page.valueEvidence(contract.value) :
            receipts.map(r=>r.line).concat(fresh.evidence.map(line=>clip(line))).slice(0,20);
        };
        const observed=read();
        let objection='';
        if (observed.length && location.href===observedURL) {
          const verificationId=observationId();
          const done=lookup ? frame.candidates.filter(row=>row.role==='link').slice(0,4).map(row=>uiText`현재 보이는 링크 · ${row.name}`) :
            ['set_value','drag_value'].includes(contract.action) ? [] : actionReceipts();
          const verified=await assess({phase:'verify',goal,...answerContext(),observationId:verificationId,
            observation:[...observed.slice(0,20-done.length),...done],candidates:[],history:[],conversation});
          check();
          // The supporting line must come from the page (or a visited tab), never from an action receipt.
          if (verified?.observationId===verificationId && verified.action==='done' && location.href===observedURL &&
              observed.includes(verified.value) && read().includes(verified.value)) {
            if (lookup) {
              const witness=inspect().find(item=>!item.partial && item.line===verified.value);
              if (witness?.found) {
                const stillMatches=()=>location.href===observedURL && witness.currentMatch();
                try {
                  await point({element:witness.element},{guide:contract.value,reason:''},signal,stillMatches);
                } catch { check(); continue; }
                check();
                if (!stillMatches()) continue;
                return {status:'done',message:witness.line,holdPointer:true,history:log};
              }
              if (witness) return {status:'done',message:witness.line,history:log};
            } else return {status:'done',message:verified.guide,evidence:verified.value,history:log};
          }
          if (verified?.observationId===verificationId && verified.action==='blocked') objection=clip(verified.reason,200);
        }
        if (lookup && !observed.length) objection=uiText`요청한 원문 목록을 끝까지 읽지 못해 포함 여부를 확인할 수 없어요.`;
        // An unchanged page gives the same verdict again. Stop with the checker's reason
        // instead of asking for the same completion over and over.
        const rejections=(rejectedCompletions.get(view) || 0)+1;
        rejectedCompletions.set(view,rejections);
        if (rejections>=2) return {status:'blocked',history:log,
          message:objection || uiText`요청한 결과를 현재 화면에서 끝까지 확인하지 못했어요.`};
        record(uiText`재관찰`, '', [uiText`완료를 뒷받침할 결과가 현재 화면에서 확인되지 않았습니다.`,objection].filter(Boolean).join(' '));
        stalls++;
        continue;
      }
      if (answer.action === 'done') {
        const proof = normalize(answer.value);
        // Verify again at display time. The page may have rerendered during inference.
        const receipt=receipts.find(r=>r.line===answer.value || r.quote===answer.value);
        if (proof && receipt && location.href===observedURL)
          return {status:'done',message:answer.guide,evidence:receipt.line,history:log};
        if (proof && location.href===observedURL && localEvidence.some(line => normalize(line).includes(proof)) &&
            page.observe(goal).evidence.some(line => normalize(line).includes(proof))) {
          return {status:'done', message:answer.guide, evidence:answer.value, history:log};
        }
        record(uiText`재관찰`, '', uiText`완료를 뒷받침할 결과가 현재 화면에서 확인되지 않았습니다.`);
        stalls++;
        continue;
      }
      // Carry a short excerpt of the source observation so a comparison or a
      // return to a form can use what was actually read in the previous tab.
      function transferHistory(action, target, key) {
        const evidence = localEvidence.map(YogiDestinations.shareableObservation)
          .filter(Boolean).slice(0,2).map(line=>clip(line,100)).join(' / ');
        const result = evidence ? uiText`이동 전 화면 · ${evidence}` : uiText`도착 화면에서 다음 단계를 확인하세요.`;
        return [...log,{action,target:clip(target,110),result,key,...(selection ? {decision:selection} : {})}].slice(-32);
      }
      const site = routes.get(answer.targetId);
      if (site && answer.action===site.action && answer.value==='') {
        canReportLookup=false;
        const returning = site.action==='return_tab';
        const guide = site.name+(returning ? uiText` · 이 탭으로 돌아가요.` : uiText` · 새 탭으로 이동해요.`);
        if (mode==='ask' && !await authorize({}, {...answer,guide}))
          return {status:'blocked',message:uiText`탭 이동을 취소했어요.`,history:log};
        check();
        if (location.href!==observedURL) continue;
        const history = transferHistory(site.action,site.name,site.key);
        update({message:guide});
        const opened = await control('tab',async () => {
          check();
          if (location.href!==observedURL) return {ok:false};
          const task = {runId,goal,step,history,...handoffContext()};
          // Reread after model latency and any approval dialog.
          if (returning) {
            const latest=page.observe(goal).evidence.map(line=>clip(line));
            task.referenceEvidence=localEvidence.filter(line=>latest.includes(line)).map(YogiDestinations.shareableObservation)
              .filter(Boolean).slice(0,4).map(line=>clip(line,160));
          }
          const reply = returning ? await returnDestination(task) : await openDestination({...task,expectedURL:site.url,freshTab:true,
            ...(site.searchHome ? {searchHome:true} : {}),...(site.recovery ? {recovery:true} : {})});
          return {ok:reply?.opened===true,changed:reply?.opened===true};
        });
        if (opened.ok) return {status:'handoff',message:guide,history};
        record(uiText`재관찰`,site.name,uiText`목적지 탭으로 이동하지 못했어요.`,site.key);
        continue;
      }
      let row = candidates.find(c => c.id === answer.targetId);
      let hit = row && page.resolve(row.id);
      if (!hit || !row.actions.includes(answer.action) ||
          (answer.action === 'press' && !row.keys?.includes(answer.value))) {
        record(uiText`재관찰`, '', uiText`대상이 사라졌거나 이 동작을 지원하지 않습니다.`);
        stalls++;
        continue;
      }
      canReportLookup=false;
      if (guideOnly && answer.action==='replace') {
        const matched=page.guidedReplacement?.(row.id,answer.value);
        if (matched) {
          record(uiText`입력 확인`,row.name,uiText`요청한 값이 이미 이 입력칸에 있어요. 같은 입력을 반복하지 말고 다음 단계나 실제 결과를 확인하세요.`);
          if (++stalls>=3) break;
          const focused=candidates.find(c=>c.id===matched.focusId);
          const active=focused && page.resolve(focused.id);
          if (!active) continue;
          row=focused; hit=active;
          answer={action:'press',value:'Tab',commitEdit:true,guide:uiText`Tab을 눌러 이 칸의 입력을 마쳐 주세요.`,reason:uiText`입력칸을 벗어난 뒤 결과를 확인해요.`};
        }
      }
      const label = {open_tab:uiText`새 탭에서 여는 중`,click:uiText`누르는 중`,type:uiText`입력하는 중`,replace:uiText`내용을 수정하는 중`,press:uiText`키를 누르는 중`,select:uiText`값을 선택하는 중`,scroll:uiText`스크롤하는 중`};
      const instruction = guideOnly && ['type','replace','select','press'].includes(answer.action) && !answer.guide.includes(answer.value)
        ? answer.guide + '\n' + answer.value : answer.guide;
      const actionLabel = guideOnly ? instruction : row.name + ' · ' + (label[answer.action] || uiText`조작 중`);
      const stillMatches = () => page.resolve(row.id)?.element === hit.element;
      const initialNav = navigation(page,row.id,answer.action,answer.value,hit,guideOnly);
      if (!guideOnly && arrivedURL && !initialNav?.newTab && initialNav?.url===arrivedURL && location.href===arrivedURL) {
        record(uiText`재계획`,row.name,uiText`이미 이 링크의 목적지에 도착했어요. 현재 화면에서 다음 작업에 필요한 다른 대상을 찾으세요.`);
        stalls++;
        continue;
      }
      update({message:actionLabel,cursorInstruction:true,...(guideOnly && answer.action!=='focus' ? {awaitingUser:true} : {})});
      if (guideOnly) {
        const nav=initialNav, watch=new AbortController();
        const cancel=()=>watch.abort();
        signal.addEventListener('abort',cancel,{once:true});
        let handedOff=false, armed=false;
        try {
          if (nav && !nav.fragment) {
            await arm({runId,goal,step,...handoffContext(),expectedURL:nav.url,newTab:nav.newTab,
              ...(answer.action==='press' ? {keyboardKey:answer.value} : {}),...(!allowNewTabs ? {allowPageTab:false} : {}),
              history:[...log,{action:uiText`사용자 안내`,target:clip(row.name,110),result:uiText`목적지 화면에서 이동 결과를 확인하세요.`}].slice(-32)});
            armed=true;
            check();
          }
          if (nav) expectRoute?.(nav);
          let result;
          try {
            if (answer.action==='focus') {
              const reacquire=()=>{
                if(signal.aborted || document.hidden || location.href!==observedURL)return null;
                const matching=page.observe(goal).candidates.filter(c=>c.name===row.name &&
                  c.role===row.role && c.context===row.context);
                if(matching.length!==1)return null;
                const id=matching[0].id, next=page.resolve(id);
                if(!next)return null;
                return {element:next.anchor || next.element,stillMatches:()=>page.resolve(id)?.element===next.element};
              };
              await point(hit,answer,watch.signal,stillMatches,reacquire);
              check();
              if (stillMatches()) {
                record(uiText`위치 안내`,row.name,uiText`현재 화면에서 대상의 위치를 가리켰어요.`);
                return {status:'guidance',message:instruction,history:log};
              }
              result={reason:uiText`위치를 안내하는 동안 대상이 바뀌었어요.`};
            } else {
              // A quick user can finish before the cursor lands. If the target
              // cannot be pointed at, don't keep waiting for an invisible click.
              const observed=page.waitForUser(row.id,answer,watch.signal);
              const pointed=point(hit,{...answer,guide:instruction},watch.signal,stillMatches);
              result=await Promise.race([observed,Promise.resolve(pointed).then(()=>observed)]);
              watch.abort();
            }
          } catch {
            check();
            result={reason:uiText`안내할 위치가 가려졌거나 바뀌어 현재 화면에서 다시 찾아요.`};
          }
          if (result.navigationPending) {
            const arrival=await waitForNavigation(nav,signal,observedURL);
            if (arrival==='handoff') {
              handedOff=true;
              return {status:'handoff',message:uiText`이동한 탭에서 다음 단계를 확인해요.`,history:log};
            }
            if (arrival==='same-document') {
              arrivedURL=nav.url;
              record(uiText`사용자 ${answer.action}`,row.name,uiText`안내한 목적지 주소로 이동한 것을 확인했어요.`);
              lastVerifiedStep=step;
              stalls=0;
              continue;
            }
          }
          check();
          if (result.ok && result.changed) {
            record(uiText`사용자 ${answer.action}`,row.name,(result.evidence || []).join(' / '));
            lastVerifiedStep=step;
            stalls=blockedReplans=0;
          } else {
            record(uiText`재관찰`,row.name,result.reason || uiText`안내한 조작의 결과를 다시 확인하세요.`);
            stalls++;
          }
        } finally {
          cancel();
          signal.removeEventListener('abort',cancel);
          if (nav?.fragment) expectRoute?.(null);
          if (armed && !handedOff && !signal.aborted && current()) await disarm(runId);
        }
        continue;
      }
      const move = {id:row.id,action:answer.action,value:answer.value,direction:answer.value,
        ...(answer.scrollPages!==undefined ? {pages:answer.scrollPages} : {})};
      // The action identity omits the random observation ID. Distinguish controls on
      // different screens and successive positions in a scrollable list.
      const controlKey=page.key(row.id);
      const identity = [location.origin, location.pathname, controlKey, move.action, move.value];
      if (move.action==='scroll') identity.push(page.scrollPosition?.(row.id)?.top);
      const key = await digest([...identity, row.state, observation]);
      const failedKey = await digest(['unverified',observedURL,...identity,row.state,lastNonScrollStep]);
      if (seenKeys.has(key) || seenKeys.has(failedKey)) {
        record(uiText`재계획`, row.name, uiText`같은 상태에서 이미 시도한 행동입니다. 다른 동작이나 완료 근거를 찾으세요.`);
        stalls++;
        continue;
      }
      try { await point(hit, {...answer,guide:actionLabel}, signal, stillMatches); }
      catch (err) {
        check();
        stalls++;
        record(uiText`재관찰`, row.name, uiText`커서가 도착하기 전에 대상이 바뀌었습니다.`);
        continue;
      }
      check();
      if (watchingSource()) await pause(90,signal);
      const allowed = mode !== 'ask' || await authorize(hit, answer);
      check();
      if (!allowed) return {status:'blocked',message:uiText`조작 승인을 받지 않아 멈췄어요.`,history:log};
      const latest = page.resolve(row.id);
      const nav = latest && navigation(page,row.id,move.action,move.value,latest);
      if (!latest || latest.element !== hit.element || nav?.url !== initialNav?.url ||
          !!nav?.newTab !== !!initialNav?.newTab || !writeAllowed(page,row.id,move.action,mode,goal)) {
        record(uiText`재관찰`, row.name, uiText`행동 직전에 대상이 교체됐습니다.`);
        stalls++;
        continue;
      }
      const scripted = !nav && move.action==='click' && page.canArmClick?.(row.id);
      const redirectedLink=move.action==='click' && !nav?.newTab && nav && latest.element.tagName==='A';
      const selectedHref=subjectMode==='act' && redirectedLink ? nav.url : '';
      const previousMarker=selectedHref ? page.destinationMarker(selectedHref) : '';
      const intent = scripted ? {url:observedURL,newTab:false,sameOriginClick:true} : redirectedLink ? {...nav,allowRedirect:true} : nav;
      const checkpoint = intent && {runId,goal,step,...handoffContext(),expectedURL:intent.url,newTab:intent.newTab,
        ...(intent.allowRedirect ? {allowRedirect:true} : {}),
        ...(move.action === 'press' ? {keyboardKey:move.value} : {}),...(!allowNewTabs ? {allowPageTab:false} : {}),
        ...(scripted ? {sameOriginClick:true,clickTargetId:row.id,allowPageTab:false} : {}),
        history:transferHistory(move.action,row.name,key)};
      const newTabLink = ['open_tab','click'].includes(move.action) && nav?.newTab && latest.element.tagName === 'A';
      if (move.action==='open_tab' && !(newTabLink && follow)) {
        record(uiText`재관찰`,row.name,uiText`새 탭으로 열 수 있는 실제 링크를 다시 확인하세요.`,failedKey);
        stalls++;
        continue;
      }
      if (checkpoint && !newTabLink && !scripted) await arm(checkpoint);
      let result, handedOff = false, nativeLinkAttempted = false;
      try {
        check();
        result = await control(move.action, async () => {
          check();
          if (inspected) {
            const before = inspected.get(row.id);
            const [now] = await readElements(frameId,[row.id]);
            check();
            if (!before || now?.id !== row.id || before.nodeId !== now.nodeId || before.role !== now.role ||
                Object.keys({...before.states,...now.states}).some(name=>before.states[name] !== now.states[name]) ||
                !stillMatches()) return {ok:false,changed:false,reason:uiText`실행 직전에 Chrome에서 대상이나 상태가 바뀐 것을 확인했어요.`};
          }
          if (move.action==='scroll' && (location.href!==observedURL || page.scrollPosition?.(row.id)?.top!==scrollOrigins.get(row.id)))
            return {ok:false,changed:false,reason:uiText`탐색할 영역이 이미 움직여 새 화면을 다시 확인해요.`};
          if (scripted) {
            await arm(checkpoint);
            check();
            if (!page.canArmClick(row.id)) return {ok:false,changed:false,reason:uiText`누르기 전에 버튼이 바뀌었어요.`};
            expectRoute?.(intent);
          }
          if (newTabLink) {
            let nativeClick=move.action==='click' && watchingSource();
            if (nativeClick) {
              // Install child attribution before firing the site's one actual click.
              await arm(checkpoint);
              check();
              if (!watchingSource()) {
                await disarm(runId);
                check();
                nativeClick=false;
              }
            }
            const link = page.resolve(row.id);
            const destination = link && navigation(page,row.id,move.action,move.value,link);
            if (location.href!==observedURL || link?.element !== latest.element || !destination?.newTab || destination.url !== nav.url)
              return {ok:false,changed:false,reason:uiText`링크의 대상이 바뀌었습니다.`};
            if (!nativeClick) {
              if (!follow) return {ok:false,changed:false,reason:uiText`작업 탭에서 새 링크를 열 수 없어요.`};
              const opened = await follow(move.action==='open_tab' ? {...checkpoint,openInNewTab:true} : checkpoint);
              return {ok:!!opened?.opened,changed:!!opened?.opened,handoff:!!opened?.opened,
                reason:uiText`목적지 탭을 열지 못했어요.`};
            }
            nativeLinkAttempted=true;
          }
          if (!writeAllowed(page,row.id,move.action,mode,goal))
            return {ok:false,changed:false,reason:uiText`입력할 내용이나 선택 범위가 바뀌었습니다.`};
          return page.execute(move, {signal,navigation:nav || undefined,allowWrite:true,
            allowExisting:true,mode,question:goal,goal});
        },scripted ? null : intent);
        if (result.handoff) {
          handedOff = true;
          return {status:'handoff',message:uiText`새 탭을 열었어요. 작업 전달 상태를 확인하고 있어요.`,history:checkpoint.history};
        }
        if (result.navigationPending || scripted && (observedURL!==location.href || !result.changed)) {
          const arrival = await waitForNavigation(intent, signal, observedURL);
          if (arrival === 'handoff') {
            handedOff = true;
            return {status:'handoff',message:uiText`탭 이동을 요청했어요. 목적지에서 요기가 작업을 받았는지 확인하고 있어요.`,history:checkpoint.history};
          }
          if (arrival==='same-document') {
            arrivedURL=location.href;
            const before=screenKey(frame), evidence=[scripted ? uiText`누른 버튼이 같은 사이트의 새 화면을 열었어요.`
              : arrivedURL!==nav.url ? uiText`누른 링크가 같은 사이트의 다른 공개 주소로 연결됐어요.` : uiText`현재 문서의 주소가 요청한 링크와 일치해요.`];
            let destinationVerified=false;
            for (const wait of [0,100,250,450,800,1400]) {
              if (wait) await pause(wait,signal);
              check();
              if (subjectMode==='act') {
                if (!selectedHref || location.href!==selectedHref || documentError(current)) break;
                const marker=page.destinationMarker(selectedHref);
                if (!marker || marker===previousMarker) continue;
                evidence.push(uiText`목적지에서 확인한 제목 · ${marker}`);
              } else {
                if (screenKey(page.observe(goal))===before) continue;
                evidence.push(uiText`이동 후 화면의 요소나 문구가 바뀐 것을 확인했어요.`);
              }
              destinationVerified=true;
              break;
            }
            result=subjectMode==='act' && !destinationVerified ?
              {ok:false,changed:false,reason:uiText`선택한 링크의 목적지 화면을 확인하지 못했어요.`} : {ok:true,changed:true,evidence};
          } else if (!scripted) result={ok:false,changed:false,reason:uiText`클릭 후 목적지 주소로 이동하지 않았습니다.`};
        }
      } finally {
        // On full-document navigation pagehide aborts this runner. Its successor
        // consumes the checkpoint. A same-document or rejected click releases it.
        if (intent && !handedOff && !signal.aborted && current()) await disarm(runId);
      }
      check();
      if (nativeLinkAttempted) {
        const message=uiText`링크를 누른 뒤 사이트가 연 새 탭을 확인하지 못해 작업을 멈췄어요.`;
        record(move.action,row.name,message,failedKey);
        return {status:'blocked',message,history:log};
      }
      const evidence = (result.evidence || []).slice(0, 3).join(' / ');
      const expected = uiText` · 예상 ${clip(answer.reason, 90)}`;
      if (subjectMode==='act') {
        if (!result.ok || !result.changed) return {status:'blocked',message:result.reason || uiText`선택한 항목을 눌렀지만 화면 변화를 확인하지 못했어요.`,history:log};
        record(move.action,row.name,uiText`화면 변화 확인. ${evidence}`,key);
        return {status:'done',message:uiText`선택한 항목을 눌렀어요.`,evidence,history:log};
      }
      if (!result.changed || !result.ok) {
        if (move.action==='click' || move.action==='press' && activationRole(row.role) && activationKey(move.value))
          failedClicks.set(controlKey,clickState(row));
        record(move.action, row.name, uiText`예상한 변화 미확인. ${result.reason || evidence || uiText`대상과 주변 단서를 다시 확인하세요.`}${expected}`, failedKey);
        stalls++;
      } else {
        stalls = blockedReplans = 0;
        lastVerifiedStep=step;
        // Scrolling can reveal another route, but cannot repair a failed button.
        if (move.action!=='scroll') lastNonScrollStep=step;
        lastObstacle='';
        record(move.action, row.name, uiText`화면 변화 확인. ${evidence || result.reason || ''}${expected}`, key, enteredValue(move));
      }
    }
    const lastTarget=log.at(-1)?.target;
    const obstacle=lastObstacle || (lastTarget ? uiText`‘${lastTarget}’ 이후 요청한 결과를 화면에서 확인하지 못했어요.` :
      uiText`현재 화면에서 요청한 결과를 확인하거나 이어서 조작할 대상을 찾지 못했어요.`);
    return {status:'blocked',message:step>stepLimit ? uiText`단계 한도에 도달했어요. 아래 기록에서 마지막으로 확인한 화면을 볼 수 있어요.` :
      obstacle,history:log};
  }
  globalThis.YogiAgentRunner = Object.freeze({run,maxSteps:windowSize,documentError,errorMessage,documentRoute,asksForControlLocation});
})();

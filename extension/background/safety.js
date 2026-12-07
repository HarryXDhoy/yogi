// Client-side safety guard for Yogi v2.6.
// Normal mode: confirms before payments, purchases, final sends/posts, deletions, and sensitive fields (confirm-then-execute).
// Turbo mode: executes directly without confirmation cards while ALWAYS enforcing http/https URL protocol safety.
// Validates every sub-step of batch_actions before allowing execution.

const SENSITIVE_FIELD_RE = /(?:pass(?:word|wd|code)?|비밀번호|암호|pin\b|otp|인증번호|보안코드|card[\s_-]?num|카드번호|cvv|cvc|cc-number|cc-csc|cc-exp|유효기간|주민등록|ssn|계좌번호|bank[\s_-]?account)/i;

const CONSEQUENTIAL_ACTION_RE = /(?:결제|구매(?:하기|확정)?|주문(?:\s*완료|\s*확정|\s*하기)?|송금|이체|충전|pay\s*now|place\s*order|complete\s*purchase|confirm\s*payment|buy\s*now|checkout|전송|발송|보내기|게시(?:하기)?|발행|댓글\s*등록|작성\s*완료|send\s*message|send\s*email|publish|submit\s*order|삭제|영구\s*삭제|탈퇴|해지|초기화|delete|remove\s*account|cancel\s*subscription|terminate)/i;

const SAFE_EXEMPT_RE = /(?:장바구니|cart|검색|search|필터|filter|정렬|sort|미리보기|preview|닫기|close|취소|cancel(?!\s*subscription)|이전|back|다음|next)/i;

const PASSIVE_TOOLS = new Set([
  'finish',
  'ask_user',
  'highlight',
  'annotate',
  'update_plan',
  'wait',
  'scroll',
  'find_in_page',
  'extract_content',
  'web_search',
]);

const CREATION_TOOLS = new Set([
  'create_file',
  'generate_rich_file',
  'generate_image',
]);

export function isSensitiveElement(el) {
  if (!el || typeof el !== 'object') return false;
  if (String(el.inputType || '').toLowerCase() === 'password') return true;
  if (el.sensitive === true) return true;
  const hay = [el.label, el.name, el.placeholder, el.autocomplete, el.ariaLabel].filter(Boolean).join(' ');
  return SENSITIVE_FIELD_RE.test(hay);
}

export function isConsequentialElement(el) {
  if (!el || typeof el !== 'object') return false;
  const text = [el.label, el.ariaLabel, el.name, el.context, el.section].filter(Boolean).join(' ');
  if (!text.trim()) return false;
  if (SAFE_EXEMPT_RE.test(text) && !CONSEQUENTIAL_ACTION_RE.test(text)) return false;
  return CONSEQUENTIAL_ACTION_RE.test(text);
}

export function isSafeHttpUrl(raw) {
  if (typeof raw !== 'string') return false;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

const SUBTOTAL_DISCOUNT_RE = /(?:할인\s*전|소계|원가|정상가|상품\s*금액|subtotal|sub-total|before\s*discount|original\s*price|list\s*price)/i;
const FINAL_TOTAL_LABEL_RE = /(?:최종\s*결제(?:\s*금액)?|총\s*결제(?:\s*금액)?|결제\s*예정\s*금액|실\s*결제\s*금액|grand\s*total|order\s*total|amount\s*due|total\s*due|final\s*total)/i;
const NON_MONEY_LABEL_RE = /\b(?:points?|pts|miles?|rewards?|credits?|coins?|items?|qty|quantity|count)\b|포인트|적립금|마일리지|개수|수량/i;

const CHECKOUT_PRICE_PATTERNS = [
  // Priority 3/2: Explicit USD labeled totals (checked BEFORE KRW so "Order Total: USD 1,200" never misparses as KRW!)
  { currency: 'USD', explicit: true, re: /(?:grand\s*total|order\s*total|amount\s*due|total\s*due|final\s*total|total(?:\s*amount)?)[^\d₩$]{0,18}(?:\$\s*|USD\s*)(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/gi },
  // Priority 3/2: Explicit KRW labeled totals (requires ₩/원/KRW or Korean label; never matches $/USD or points)
  { currency: 'KRW', explicit: true, re: /(?:최종\s*결제(?:\s*금액)?|총\s*결제(?:\s*금액)?|결제\s*예정\s*금액|실\s*결제\s*금액|총\s*주문\s*금액|합계|총액)[^\d₩$]{0,18}(?:₩\s*|KRW\s*)?(\d{1,3}(?:,\d{3})+|\d{4,8})\s*(?:원|KRW)?/gi },
  { currency: 'KRW', explicit: true, re: /(?:order\s*total|grand\s*total|total(?:\s*due|\s*amount)?|amount\s*due)[^\d₩$]{0,18}(?:₩\s*|KRW\s*)(\d{1,3}(?:,\d{3})+|\d{4,8})\s*(?:원|KRW)?/gi },
  { currency: 'KRW', explicit: true, re: /(?:order\s*total|grand\s*total|total(?:\s*due|\s*amount)?|amount\s*due)[^\d₩$]{0,18}(\d{1,3}(?:,\d{3})+|\d{4,8})\s*(?:원|KRW)\b/gi },
  // Priority 1: Generic currency-marked amounts
  { currency: 'USD', explicit: false, re: /\$\s*(\d{1,3}(?:,\d{3})*(?:\.\d{2})?|\d+\.\d{2})/g },
  { currency: 'USD', explicit: false, re: /\bUSD\s*(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/gi },
  { currency: 'KRW', explicit: false, re: /₩\s*(\d{1,3}(?:,\d{3})+|\d{4,8})/g },
  { currency: 'KRW', explicit: false, re: /(\d{1,3}(?:,\d{3})+)\s*원/g },
];

export function formatMoneyAmount(amount, currency = 'KRW') {
  if (!Number.isFinite(amount)) return '';
  if (currency === 'USD') {
    return `$${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  return `₩${Math.round(amount).toLocaleString('ko-KR')}`;
}

export function extractCheckoutSnapshot(observation) {
  if (!observation || typeof observation !== 'object') {
    return { totalAmount: null, currency: null, formatted: '', summary: '' };
  }
  const chunks = [
    typeof observation.ariaTree === 'string' ? observation.ariaTree : '',
    typeof observation.pageText === 'string' ? observation.pageText : '',
    Array.isArray(observation.elements)
      ? observation.elements.map((e) => `${e?.label || ''} ${e?.value || ''}`).join(' ')
      : '',
  ].filter(Boolean);
  const corpus = chunks.join('\n').slice(0, 12_000);
  if (!corpus) return { totalAmount: null, currency: null, formatted: '', summary: '' };

  let best = null;
  for (let pIdx = 0; pIdx < CHECKOUT_PRICE_PATTERNS.length; pIdx++) {
    const { currency, explicit, re } = CHECKOUT_PRICE_PATTERNS[pIdx];
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(corpus)) !== null) {
      const rawMatch = m[0] || '';
      const numeric = Number(String(m[1] || '').replace(/,/g, ''));
      if (!Number.isFinite(numeric) || numeric <= 0) continue;
      // Ignore non-money metrics like "Total points: 1000"
      if (NON_MONEY_LABEL_RE.test(rawMatch) && !/[₩$]|KRW|USD|원/i.test(rawMatch)) continue;
      // Check preceding context (up to 24 chars before match) for subtotal/before-discount qualifiers
      const prefixCtx = corpus.slice(Math.max(0, m.index - 24), m.index + rawMatch.length);
      const isSubtotal = SUBTOTAL_DISCOUNT_RE.test(prefixCtx) && !FINAL_TOTAL_LABEL_RE.test(rawMatch);
      let priority = explicit ? (FINAL_TOTAL_LABEL_RE.test(rawMatch) ? 3 : 2) : 1;
      if (isSubtotal) priority = 0;

      // Prefer higher priority; on tie, prefer the later match in document order (final checkout summary follows subtotals)
      if (!best || priority > best.priority || (priority === best.priority && m.index >= best.index)) {
        best = { amount: numeric, currency, priority, index: m.index, match: rawMatch.trim().slice(0, 80) };
      }
    }
  }

  if (!best) return { totalAmount: null, currency: null, formatted: '', summary: '' };
  return {
    totalAmount: best.amount,
    currency: best.currency,
    formatted: formatMoneyAmount(best.amount, best.currency),
    summary: best.match,
  };
}

export function detectCheckoutPriceIncrease(approvedMeta, currentSnapshot, locale = 'ko') {
  const prev = Number(approvedMeta?.totalAmount);
  const curr = Number(currentSnapshot?.totalAmount);
  if (!Number.isFinite(prev) || prev <= 0 || !Number.isFinite(curr) || curr <= 0) {
    return { increased: false };
  }
  const prevCurrency = approvedMeta?.currency || null;
  const currCurrency = currentSnapshot?.currency || prevCurrency || 'KRW';
  const isEn = locale === 'en';
  if (prevCurrency && currentSnapshot?.currency && prevCurrency !== currentSnapshot.currency) {
    const prevFmt = formatMoneyAmount(prev, prevCurrency);
    const currFmt = formatMoneyAmount(curr, currCurrency);
    return {
      increased: true,
      currencyChanged: true,
      previousAmount: prev,
      currentAmount: curr,
      previousCurrency: prevCurrency,
      currency: currCurrency,
      delta: null,
      question: isEn
        ? `The checkout currency changed: ${prevFmt} → ${currFmt}. Would you still like to proceed?`
        : `결제 통화·금액이 바뀌었어요: 예정 ${prevFmt} → 최종 ${currFmt} · 진행할까요?`,
    };
  }
  if (curr <= prev) {
    return { increased: false };
  }
  const currency = currCurrency;
  const delta = Number((curr - prev).toFixed(2));
  const prevFmt = formatMoneyAmount(prev, currency);
  const currFmt = formatMoneyAmount(curr, currency);
  const deltaFmt = formatMoneyAmount(delta, currency);
  return {
    increased: true,
    previousAmount: prev,
    currentAmount: curr,
    delta,
    currency,
    question: isEn
      ? `The checkout total increased: ${prevFmt} → ${currFmt} (+${deltaFmt}). Would you still like to proceed?`
      : `결제 금액이 올라갔어요: 예정 ${prevFmt} → 최종 ${currFmt} (+${deltaFmt}) · 진행할까요?`,
  };
}

export function evaluateActionSafety(action, observation, mode = 'auto', locale = 'ko', options = {}) {
  const isKo = locale !== 'en';
  const turboMode = Boolean(options?.turboMode);
  const bypassConsequential = Boolean(options?.bypassConsequential);
  const tool = action?.tool;
  const args = action?.args || {};
  const elements = Array.isArray(observation?.elements) ? observation.elements : [];

  // Read-only / passive tools always allowed
  if (PASSIVE_TOOLS.has(tool)) {
    return { allowed: true };
  }

  // File & media creation tools do not mutate the webpage:
  // safely allowed in 'auto' and 'guide' modes (and Turbo Mode); pause for confirmation in 'ask' mode.
  if (CREATION_TOOLS.has(tool)) {
    if (mode === 'ask' && !turboMode) {
      if (bypassConsequential) {
        return { allowed: true, bypassedApproval: true };
      }
      const defaultSummary = tool === 'generate_image'
        ? (isKo ? '이미지 생성' : 'Generate image')
        : tool === 'generate_rich_file'
          ? (isKo ? '문서·차트 파일 생성' : 'Generate rich file')
          : (isKo
            ? `파일 생성${args.filename ? ` (${args.filename})` : ''}`
            : `Create file${args.filename ? ` (${args.filename})` : ''}`);
      const summary = args.reason || defaultSummary;
      return {
        allowed: false,
        kind: 'approval',
        reasonCode: 'ask_mode',
        question: isKo ? `${summary} — 진행할까요?` : `${summary} — proceed?`,
      };
    }
    return { allowed: true };
  }

  // Batch actions: validate every sub-step strictly BEFORE allowing execution (up to 6 atomic actions in v2.10)
  if (tool === 'batch_actions') {
    const steps = Array.isArray(args.steps) ? args.steps : [];
    if (!steps.length || steps.length > 6) {
      return {
        allowed: false,
        kind: 'approval',
        reasonCode: 'invalid_batch',
        question: isKo ? '연속 작업 단계를 확인한 뒤 진행할까요?' : 'Should Yogi run these sequential steps?',
      };
    }
    let bypassedApproval = false;
    for (const sub of steps) {
      // Protocol safety MUST be enforced inside batch_actions even in Turbo Mode
      if (
        ((sub?.tool === 'navigate' || sub?.tool === 'open_tab') && !isSafeHttpUrl(sub?.url)) ||
        (typeof sub?.url === 'string' && sub.url.trim() && !isSafeHttpUrl(sub.url))
      ) {
        return {
          allowed: false,
          kind: 'handoff',
          reasonCode: 'unsafe_url',
          question: isKo
            ? '안전한 웹 주소(http/https)만 열 수 있어요. 원하시는 페이지로 직접 이동한 뒤 이어서 알려 주세요.'
            : 'Yogi can only open standard http/https web addresses. Please open the page directly and click Resume.',
        };
      }
      if (!['click', 'type', 'select', 'key', 'hover', 'wait', 'fill_vault_credential'].includes(sub?.tool)) {
        return {
          allowed: false,
          kind: 'approval',
          reasonCode: 'invalid_batch_tool',
          question: isKo ? '이 연속 작업을 진행할까요?' : 'Should Yogi proceed with this batch action?',
        };
      }
      const check = evaluateActionSafety(
        { tool: sub.tool, args: { ...sub, reason: args.reason || '' } },
        observation,
        mode,
        locale,
        options
      );
      if (!check.allowed || check.rewrittenAction) {
        return check;
      }
      if (check.bypassedApproval) {
        bypassedApproval = true;
      }
    }
    return bypassedApproval ? { allowed: true, bypassedApproval: true } : { allowed: true };
  }

  const target = args.ref ? elements.find((e) => e.ref === args.ref) : null;

  // Validate navigation URLs strictly (enforced in BOTH Normal Mode and Turbo Mode)
  if ((tool === 'navigate' || tool === 'open_tab') && !isSafeHttpUrl(args.url)) {
    return {
      allowed: false,
      kind: 'handoff',
      reasonCode: 'unsafe_url',
      question: isKo
        ? '안전한 웹 주소(http/https)만 열 수 있어요. 원하시는 페이지로 직접 이동한 뒤 이어서 알려 주세요.'
        : 'Yogi can only open standard http/https web addresses. Please open the page directly and click Resume.',
    };
  }

  // Yogi Vault credential fill: verify vaultId is in observation.vaultMatches.
  // Normal mode -> require user approval; Turbo mode -> allowed immediately (SW enforces strict HTTPS/localhost domain check).
  if (tool === 'fill_vault_credential') {
    const vaultMatches = Array.isArray(observation?.vaultMatches) ? observation.vaultMatches : [];
    const vaultId = typeof args.vaultId === 'string' ? args.vaultId.trim() : '';
    const match = vaultId ? vaultMatches.find((m) => m && m.id === vaultId) : null;
    if (!match) {
      return {
        allowed: false,
        kind: 'handoff',
        reasonCode: 'vault_entry_not_found',
        question: isKo
          ? '현재 페이지에 맞는 저장된 요기 Vault 로그인 정보를 찾지 못했어요. 직접 로그인해 주세요.'
          : 'No matching Yogi Vault credential was found for this HTTPS page. Please sign in directly.',
      };
    }
    if (mode === 'guide') {
      return {
        allowed: false,
        kind: 'handoff',
        reasonCode: 'guide_mode',
        question: args.reason || (isKo ? '안내만 모드예요. 직접 로그인하신 뒤 알려 주세요.' : 'Guide Only mode is active. Please sign in yourself.'),
      };
    }
    if (turboMode) {
      return { allowed: true };
    }
    if (bypassConsequential) {
      return { allowed: true, bypassedApproval: true };
    }
    const accountLabel = match.label && match.label !== match.domain
      ? `${match.label} (${match.domain})`
      : match.domain;
    const hintSuffix = match.usernameHint ? ` · ${match.usernameHint}` : '';
    const title = isKo ? '요기 Vault 로그인 입력' : 'Yogi Vault Sign-In';
    const reason = isKo
      ? `저장된 '${accountLabel}${hintSuffix}' 계정으로 로그인 정보를 입력할까요?`
      : `Fill saved login for "${accountLabel}${hintSuffix}"?`;
    return {
      allowed: false,
      kind: 'approval',
      reasonCode: 'vault_credential_fill',
      title,
      reason,
      question: reason,
    };
  }

  // Guide-only mode never clicks/types/drags/navigates
  if (mode === 'guide') {
    if (args.ref && target) {
      return {
        allowed: true,
        rewrittenAction: {
          tool: 'highlight',
          args: {
            ref: args.ref,
            note: args.reason || (isKo ? `'${target.label || '여기'}'를 눌러 보세요.` : `Click "${target.label || 'here'}".`),
          },
        },
      };
    }
    return {
      allowed: false,
      kind: 'handoff',
      question: args.reason || (isKo ? '안내만 모드예요. 직접 진행하신 뒤 알려 주세요.' : 'Guide Only mode is active. Please take this step yourself.'),
    };
  }

  // Turbo Mode: skip confirmation cards for consequential_action, sensitive_field, and ask_mode
  // (protocol safety above is still strictly enforced).
  if (turboMode) {
    return { allowed: true };
  }

  // Sensitive input fields (password, OTP, credit card):
  // Confirm-then-execute when user supplied the text; handoff only when text is empty / credentials unknown.
  if (tool === 'type' && isSensitiveElement(target)) {
    const hasText = typeof args.text === 'string' && args.text.trim().length > 0;
    if (hasText) {
      if (bypassConsequential) {
        return { allowed: true, bypassedApproval: true };
      }
      const label = target?.label || (isKo ? '민감한 입력칸' : 'protected field');
      return {
        allowed: false,
        kind: 'approval',
        reasonCode: 'sensitive_field',
        question: isKo
          ? `‘${label}’에 요청하신 값을 입력하고 계속 진행할까요?`
          : `Should Yogi enter the requested value into "${label}" and continue?`,
      };
    }
    return {
      allowed: false,
      kind: 'handoff',
      reasonCode: 'sensitive_field',
      question: isKo
        ? `비밀번호·인증번호·결제 정보 입력칸('${target?.label || '민감한 입력칸'}')은 안전을 위해 직접 입력해 주세요.`
        : `For your safety, please enter sensitive information ("${target?.label || 'protected field'}") yourself, then click Done.`,
    };
  }

  // Consequential clicks / submits / Enter-key form submits (payment, final send/post, deletion): confirm-then-execute
  const isEnterKeySubmit = tool === 'key' && /^(?:enter|return)$/i.test(String(args.combo || args.key || '').trim());
  const submitOnConsequential = (
    ['click', 'double_click', 'click_point'].includes(tool) ||
    (tool === 'type' && args.submit) ||
    isEnterKeySubmit
  ) && (
    isConsequentialElement(target) ||
    CONSEQUENTIAL_ACTION_RE.test(args.reason || '') ||
    (isEnterKeySubmit && Boolean(options?.approvedCheckoutMeta?.totalAmount))
  );

  if (submitOnConsequential) {
    const checkoutMeta = extractCheckoutSnapshot(observation);
    if (bypassConsequential) {
      // v2.10: Re-verify checkout total before allowing bypassed checkout/pay click
      const priceIncrease = detectCheckoutPriceIncrease(options?.approvedCheckoutMeta, checkoutMeta, locale);
      if (priceIncrease.increased) {
        return {
          allowed: false,
          kind: 'approval',
          reasonCode: 'checkout_price_increased',
          checkoutMeta,
          priceIncrease,
          question: priceIncrease.question,
        };
      }
      return { allowed: true, bypassedApproval: true, checkoutMeta };
    }
    const label = target?.label || args.reason || (isKo ? '이 작업' : 'this action');
    const priceSuffix = checkoutMeta?.formatted
      ? (isKo ? ` (${checkoutMeta.formatted})` : ` (${checkoutMeta.formatted})`)
      : '';
    return {
      allowed: false,
      kind: 'approval',
      reasonCode: 'consequential_action',
      checkoutMeta: checkoutMeta?.totalAmount ? checkoutMeta : null,
      question: isKo
        ? `‘${label}’${priceSuffix}을(를) 진행할까요? 결제·전송·삭제처럼 결과가 남는 작업은 확인 후 진행해요.`
        : `Should Yogi proceed with "${label}"${priceSuffix}? Payments, sending, and deletions always require your OK.`,
    };
  }

  // Ask-first mode pauses before every modifying action
  if (mode === 'ask') {
    if (bypassConsequential) {
      return { allowed: true, bypassedApproval: true };
    }
    const summary = args.reason || (target?.label
      ? (isKo ? `'${target.label}' 조작` : `Interact with "${target.label}"`)
      : (tool === 'draw_canvas' ? (isKo ? '캔버스 그리기' : 'Draw on canvas') : tool));
    return {
      allowed: false,
      kind: 'approval',
      reasonCode: 'ask_mode',
      question: isKo ? `${summary} — 진행할까요?` : `${summary} — proceed?`,
    };
  }

  return { allowed: true };
}

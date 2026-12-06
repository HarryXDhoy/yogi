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

  // Batch actions: validate every sub-step strictly BEFORE allowing execution
  if (tool === 'batch_actions') {
    const steps = Array.isArray(args.steps) ? args.steps : [];
    if (!steps.length || steps.length > 5) {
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

  // Consequential clicks / submits (payment, final send/post, deletion): confirm-then-execute
  const submitOnConsequential = (
    ['click', 'double_click', 'click_point'].includes(tool) ||
    (tool === 'type' && args.submit)
  ) && (isConsequentialElement(target) || CONSEQUENTIAL_ACTION_RE.test(args.reason || ''));

  if (submitOnConsequential) {
    if (bypassConsequential) {
      return { allowed: true, bypassedApproval: true };
    }
    const label = target?.label || args.reason || (isKo ? '이 작업' : 'this action');
    return {
      allowed: false,
      kind: 'approval',
      reasonCode: 'consequential_action',
      question: isKo
        ? `‘${label}’을(를) 진행할까요? 결제·전송·삭제처럼 결과가 남는 작업은 확인 후 진행해요.`
        : `Should Yogi proceed with "${label}"? Payments, sending, and deletions always require your OK.`,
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

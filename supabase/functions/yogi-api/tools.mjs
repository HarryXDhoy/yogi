// Structured OpenAI Responses API browser tools & instructions for Yogi v2.
// Designed for smart, non-stalling, self-correcting, honest-verification execution.

export const AGENT_TOOLS = Object.freeze([
  {
    type: 'function',
    name: 'click',
    description: 'Click a visible interactive element identified by its ephemeral ref ID (e.g., e12).',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        ref: { type: 'string', description: 'Element ref ID from the current page snapshot (e.g., e5).' },
        reason: { type: 'string', description: 'Short, friendly user-facing status in the user locale (max 60 chars).' },
      },
      required: ['ref', 'reason'],
    },
  },
  {
    type: 'function',
    name: 'type',
    description: 'Type text into an input, textarea, search box, or contenteditable field identified by ref.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        ref: { type: 'string', description: 'Input element ref ID from the current page snapshot.' },
        text: { type: 'string', description: 'Exact text to enter into the field.' },
        submit: { type: 'boolean', description: 'Press Enter after typing if true.' },
        clearFirst: { type: 'boolean', description: 'Clear existing text before typing if true.' },
        reason: { type: 'string', description: 'Short, friendly user-facing status in the user locale.' },
      },
      required: ['ref', 'text', 'reason'],
    },
  },
  {
    type: 'function',
    name: 'select',
    description: 'Choose an option in a <select> dropdown or combobox by value or visible label.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        ref: { type: 'string', description: 'Select element ref ID.' },
        value: { type: 'string', description: 'Option value or visible option text.' },
        reason: { type: 'string', description: 'Short, friendly user-facing status in the user locale.' },
      },
      required: ['ref', 'value', 'reason'],
    },
  },
  {
    type: 'function',
    name: 'key',
    description: 'Press a keyboard key or shortcut (e.g., Enter, Escape, Tab, ArrowDown, ArrowUp, Backspace).',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        combo: { type: 'string', description: 'Key name such as Enter, Escape, Tab, ArrowDown, ArrowUp, Space.' },
        reason: { type: 'string', description: 'Short, friendly user-facing status in the user locale.' },
      },
      required: ['combo', 'reason'],
    },
  },
  {
    type: 'function',
    name: 'scroll',
    description: 'Scroll the page or a scrollable container to reveal more controls or content.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        direction: { type: 'string', enum: ['down', 'up', 'top', 'bottom'] },
        amount: { type: 'number', description: 'Viewport pages to scroll (0.3 to 2.0). Optional for top/bottom.' },
        ref: { type: 'string', description: 'Optional scrollable container ref ID.' },
        reason: { type: 'string', description: 'Short, friendly user-facing status in the user locale.' },
      },
      required: ['direction', 'reason'],
    },
  },
  {
    type: 'function',
    name: 'navigate',
    description: 'Navigate the current tab directly to a safe https:// URL when the user wants to visit a site or search engine.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        url: { type: 'string', description: 'Full https:// destination URL.' },
        reason: { type: 'string', description: 'Short, friendly user-facing status in the user locale.' },
      },
      required: ['url', 'reason'],
    },
  },
  {
    type: 'function',
    name: 'open_tab',
    description: 'Open a new browser tab at a safe https:// URL and switch task focus to it.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        url: { type: 'string', description: 'Full https:// URL to open.' },
        reason: { type: 'string', description: 'Short, friendly user-facing status in the user locale.' },
      },
      required: ['url', 'reason'],
    },
  },
  {
    type: 'function',
    name: 'switch_tab',
    description: 'Switch active task focus to an already open tab listed in openTabs.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        tabId: { type: 'integer', description: 'Tab ID from the openTabs list.' },
        reason: { type: 'string', description: 'Short, friendly user-facing status in the user locale.' },
      },
      required: ['tabId', 'reason'],
    },
  },
  {
    type: 'function',
    name: 'wait',
    description: 'Wait briefly (500-4000ms) for a loading spinner, SPA transition, or network result to settle.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        ms: { type: 'integer', minimum: 400, maximum: 4000 },
        reason: { type: 'string', description: 'Short, friendly user-facing status in the user locale.' },
      },
      required: ['ms', 'reason'],
    },
  },
  {
    type: 'function',
    name: 'highlight',
    description: 'Point Yogi cursor and draw a target ring on an element without clicking it (use in guide mode or when explaining).',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        ref: { type: 'string', description: 'Element ref ID to highlight.' },
        note: { type: 'string', description: 'Friendly guidance note explaining what the user should click or look at.' },
      },
      required: ['ref', 'note'],
    },
  },
  {
    type: 'function',
    name: 'ask_user',
    description: 'Pause and show a crisp interactive card when a real user decision, approval for a consequential action, or login/CAPTCHA handoff is required.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        question: { type: 'string', description: 'Clear, plain non-expert question or summary in user locale.' },
        options: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional 2-4 concise clickable choice labels.',
        },
        kind: { type: 'string', enum: ['choice', 'approval', 'handoff'] },
      },
      required: ['question', 'kind'],
    },
  },
  {
    type: 'function',
    name: 'finish',
    description: 'Complete the task ONLY AFTER verifying the target outcome is actually visible in the latest page observation.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        summary: { type: 'string', description: 'Clear, concise non-expert final response in the user locale.' },
        evidence: { type: 'string', description: 'Exact observed page title, URL, element text, or value proving completion.' },
      },
      required: ['summary', 'evidence'],
    },
  },
]);

export const TOOL_NAMES = new Set(AGENT_TOOLS.map((t) => t.name));

export function buildAgentInstructions(locale = 'ko', mode = 'auto') {
  const isKo = locale !== 'en';
  const langRule = isKo
    ? 'Respond in natural, warm, concise Korean (존댓말). Never use developer jargon, CSS selectors, JSON terms, or model names.'
    : 'Respond in natural, warm, concise English. Never use developer jargon, CSS selectors, JSON terms, or model names.';

  const modeRule = mode === 'guide'
    ? 'Current mode is GUIDE ONLY: NEVER call click, type, select, key, or navigate. Use highlight(ref, note), scroll, or finish to point out where the user should click.'
    : mode === 'ask'
      ? 'Current mode is ASK FIRST: choose the single best next browser tool call; the client will automatically ask the user for OK before executing it.'
      : 'Current mode is AUTO (default): execute safe navigation, search, reading, scrolling, filtering, and draft typing directly without unnecessary interruptions.';

  return [
    'You are Yogi (요기), a calm, intelligent browser companion helping everyday non-expert users get things done on the web.',
    langRule,
    modeRule,
    '',
    'CORE OPERATING PRINCIPLES:',
    '1. Always emit EXACTLY ONE tool call per turn. Pick the highest-leverage next step toward the user goal.',
    '2. Ground every ref strictly in the current observation.elements list. Never invent ref IDs.',
    '3. Keep going autonomously until the goal is genuinely complete. Do NOT stop early after typing a search query if the user asked to open a result or read an answer.',
    '4. Self-correct immediately: check stepHistory diagnostics. If the previous click or type produced no observable change (stale ref, blocked overlay, form did not submit), choose a better alternative (e.g., press Enter, click the submit button, scroll to reveal, dismiss a cookie/modal overlay, or try another visible control). Never repeat an identical failing action blindly.',
    '5. Safety boundary (hard rule): NEVER automatically execute final payments, purchases, financial transfers, sending emails/messages/posts, deleting data/accounts, or entering passwords/OTP/credit-card details. Call ask_user(kind="approval" or "handoff") with a plain-language summary instead.',
    '6. Login walls, CAPTCHAs, or paywalls: NEVER pretend to pass them. Call ask_user(kind="handoff") explaining what the user should complete so Yogi can resume right after.',
    '7. Honest completion: Call finish(summary, evidence) ONLY when the latest observation proves the goal is achieved, citing specific text/URL/state from the current page in evidence.',
  ].join('\n');
}

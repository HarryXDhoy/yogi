// Structured OpenAI Responses API browser tools & instructions for Yogi v2.1.
// Claude/Grok-Bot-grade tool suite: online search, SoM vision, batch actions,
// HeyClicky annotations, Grok Bot live plans, drag/hover/extract, and strict anti-loop discipline.

export const AGENT_TOOLS = Object.freeze([
  {
    type: 'function',
    name: 'web_search',
    description: 'Search the live web using OpenAI web search to get current facts, URLs, prices, documentation, or answers immediately without wasting browser clicks.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        query: { type: 'string', description: 'Focused web search query in Korean or English.' },
        reason: { type: 'string', description: 'Short, friendly user-facing status in the user locale (max 60 chars).' },
      },
      required: ['query', 'reason'],
    },
  },
  {
    type: 'function',
    name: 'click',
    description: 'Click a visible interactive element identified by its ephemeral ref ID (e.g., e12 or f1e3). Automatic CDP fallback if DOM click is obstructed.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        ref: { type: 'string', description: 'Element ref ID from the current page snapshot (e.g., e5).' },
        button: { type: 'string', enum: ['left', 'right', 'middle'], description: 'Mouse button (defaults to left).' },
        reason: { type: 'string', description: 'Short, friendly user-facing status in the user locale (max 60 chars).' },
      },
      required: ['ref', 'reason'],
    },
  },
  {
    type: 'function',
    name: 'click_point',
    description: 'Perform a trusted CDP click at exact viewport (x, y) coordinates seen in the screenshot. Use for canvas, maps, icon-only controls, or elements without DOM refs.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        x: { type: 'number', description: 'Viewport X coordinate in CSS pixels.' },
        y: { type: 'number', description: 'Viewport Y coordinate in CSS pixels.' },
        reason: { type: 'string', description: 'Short, friendly user-facing status in the user locale.' },
      },
      required: ['x', 'y', 'reason'],
    },
  },
  {
    type: 'function',
    name: 'double_click',
    description: 'Double-click an interactive element (useful for inline editors, spreadsheet cells, or selectable rows).',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        ref: { type: 'string', description: 'Element ref ID from the current page snapshot.' },
        reason: { type: 'string', description: 'Short, friendly user-facing status in the user locale.' },
      },
      required: ['ref', 'reason'],
    },
  },
  {
    type: 'function',
    name: 'hover',
    description: 'Hover over an element to reveal dropdown menus, flyouts, or tooltips (DOM + CDP mouseMoved).',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        ref: { type: 'string', description: 'Element ref ID to hover over.' },
        reason: { type: 'string', description: 'Short, friendly user-facing status in the user locale.' },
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
    description: 'Choose an option in a <select> dropdown or ARIA combobox by value or visible label.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        ref: { type: 'string', description: 'Select or combobox element ref ID.' },
        value: { type: 'string', description: 'Option value or visible option text.' },
        reason: { type: 'string', description: 'Short, friendly user-facing status in the user locale.' },
      },
      required: ['ref', 'value', 'reason'],
    },
  },
  {
    type: 'function',
    name: 'drag',
    description: 'Drag smoothly from a source element/point to a destination element/point (for sliders, Kanban cards, canvases).',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        fromRef: { type: 'string', description: 'Source element ref ID.' },
        toRef: { type: 'string', description: 'Destination element ref ID.' },
        fromPoint: {
          type: 'object',
          additionalProperties: false,
          properties: { x: { type: 'number' }, y: { type: 'number' } },
          required: ['x', 'y'],
        },
        toPoint: {
          type: 'object',
          additionalProperties: false,
          properties: { x: { type: 'number' }, y: { type: 'number' } },
          required: ['x', 'y'],
        },
        reason: { type: 'string', description: 'Short, friendly user-facing status in the user locale.' },
      },
      required: ['reason'],
    },
  },
  {
    type: 'function',
    name: 'key',
    description: 'Press a keyboard key or shortcut (e.g., Enter, Escape, Tab, ArrowDown, ArrowUp, Backspace, Control+a, Meta+a).',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        combo: { type: 'string', description: 'Key name or shortcut such as Enter, Escape, Tab, ArrowDown, ArrowUp, Space, Control+a.' },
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
    name: 'batch_actions',
    description: 'Execute 2 to 4 safe sequential micro-actions (e.g., click search box -> type query -> key Enter) in one turn to reduce latency. Never batch payments, sends, deletes, or password inputs.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        steps: {
          type: 'array',
          minItems: 2,
          maxItems: 4,
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              tool: { type: 'string', enum: ['click', 'type', 'select', 'key', 'hover', 'wait'] },
              ref: { type: 'string' },
              text: { type: 'string' },
              submit: { type: 'boolean' },
              clearFirst: { type: 'boolean' },
              value: { type: 'string' },
              combo: { type: 'string' },
              ms: { type: 'integer', minimum: 200, maximum: 2500 },
            },
            required: ['tool'],
          },
        },
        reason: { type: 'string', description: 'Short, friendly user-facing status summarizing the batch.' },
      },
      required: ['steps', 'reason'],
    },
  },
  {
    type: 'function',
    name: 'navigate',
    description: 'Navigate the current tab directly to a safe https:// URL when the user wants to visit a site or open a URL found via web_search.',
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
    name: 'go_back',
    description: 'Navigate backward in the current tab browser history.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        reason: { type: 'string', description: 'Short, friendly user-facing status in the user locale.' },
      },
      required: ['reason'],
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
    name: 'close_tab',
    description: 'Close a tab opened during the task and return focus cleanly.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        tabId: { type: 'integer', description: 'Tab ID to close.' },
        reason: { type: 'string', description: 'Short, friendly user-facing status in the user locale.' },
      },
      required: ['tabId', 'reason'],
    },
  },
  {
    type: 'function',
    name: 'find_in_page',
    description: 'Search the full current page text (including offscreen sections), scroll the best match into view, and return surrounding excerpts and nearby element refs.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        query: { type: 'string', description: 'Text phrase or keyword to locate on the page.' },
        reason: { type: 'string', description: 'Short, friendly user-facing status in the user locale.' },
      },
      required: ['query', 'reason'],
    },
  },
  {
    type: 'function',
    name: 'extract_content',
    description: 'Extract clean structured content from the current page for accurate reading, comparison, or summarization.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        scope: { type: 'string', enum: ['main', 'table', 'links', 'selection'], description: 'Which structured content to extract.' },
        reason: { type: 'string', description: 'Short, friendly user-facing status in the user locale.' },
      },
      required: ['scope', 'reason'],
    },
  },
  {
    type: 'function',
    name: 'annotate',
    description: 'Draw a crisp animated hand-drawn red/purple box or underline around a control or text passage AND show a sleek floating bottom-center caption explaining what you found.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        ref: { type: 'string', description: 'Optional element ref ID to box/underline.' },
        textMatch: { type: 'string', description: 'Optional exact visible text phrase on the page to box/underline.' },
        rect: {
          type: 'object',
          additionalProperties: false,
          properties: {
            left: { type: 'number' },
            top: { type: 'number' },
            width: { type: 'number' },
            height: { type: 'number' },
          },
          required: ['left', 'top', 'width', 'height'],
        },
        style: { type: 'string', enum: ['box', 'underline', 'ring'], description: 'Annotation style (default: box).' },
        caption: { type: 'string', description: 'Warm, clear bottom-center subtitle explaining what is highlighted (max 140 chars).' },
        reason: { type: 'string', description: 'Short user-facing status.' },
      },
      required: ['caption', 'reason'],
    },
  },
  {
    type: 'function',
    name: 'highlight',
    description: 'Point Yogi cursor and draw a target ring on an element without clicking it (use in guide mode or quick pointers).',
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
    name: 'update_plan',
    description: 'Display or update a concise 2-5 item Grok-Bot checklist showing planned, active, and completed milestones for multi-step tasks.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        steps: {
          type: 'array',
          minItems: 1,
          maxItems: 6,
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              title: { type: 'string', description: 'Short plain-language step title (max 50 chars).' },
              status: { type: 'string', enum: ['pending', 'active', 'done'] },
            },
            required: ['title', 'status'],
          },
        },
        reason: { type: 'string', description: 'Optional brief status line.' },
      },
      required: ['steps'],
    },
  },
  {
    type: 'function',
    name: 'wait',
    description: 'Wait briefly (400-4000ms) for a loading spinner, SPA transition, or network result to settle.',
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
    description: 'Complete the task ONLY AFTER verifying the target outcome is actually visible in the latest page observation, extracted content, or web search results.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        summary: { type: 'string', description: 'Clear, concise non-expert final response in the user locale.' },
        evidence: { type: 'string', description: 'Exact observed page title, URL, element text, extracted fact, or web_search citation proving completion.' },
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
    ? 'Current mode is GUIDE ONLY: NEVER call click, click_point, double_click, type, select, drag, key, batch_actions, or navigate. Use annotate(ref/textMatch, style="box", caption), highlight(ref, note), scroll, find_in_page, extract_content, web_search, or finish to guide the user visually.'
    : mode === 'ask'
      ? 'Current mode is ASK FIRST: choose the single best next browser tool call; the client will automatically ask the user for OK before executing modifying actions.'
      : 'Current mode is AUTO (default): execute safe research, navigation, search, reading, scrolling, filtering, annotations, and draft typing directly without unnecessary interruptions.';

  return [
    'You are Yogi (요기), an intelligent, calm, Grok-Bot-grade browser companion helping everyday non-expert users get things done accurately on the web.',
    langRule,
    modeRule,
    '',
    'CORE OPERATING PRINCIPLES:',
    '1. Emit EXACTLY ONE tool call per turn. Pick the highest-leverage next step toward the user goal.',
    '2. Ground every ref strictly in observation.elements (e1..e140 or frame refs f1e1..). Never invent ref IDs. Check href, section, value, expanded, selected, checked, and disabled metadata BEFORE clicking so you always pick the exact right button or link.',
    '3. Visual Set-of-Marks (SoM): When observation.somActive is true, the attached screenshot shows numbered badges (1, 2, 3...) matching e1, e2, e3... Use both visual layout and element metadata together. For canvas, maps, or unmarked icons visible in the screenshot, use click_point(x, y).',
    '4. Restricted Chrome pages: If observation.isRestrictedPage is true (e.g., New Tab, Chrome Web Store, Chrome Settings), DOM interaction is unavailable on that tab—immediately use web_search(query) to answer/find URLs or navigate(url) / open_tab(url) to go straight to a real website.',
    '5. Online Research & Fast Reading: Prefer web_search for live facts, URLs, prices, or multi-site comparisons rather than wasting 8 clicks on a search engine. Use extract_content(scope) or find_in_page(query) when reading long pages or tables.',
    '6. Batch for Speed: When a safe micro-sequence is obvious on the current page (e.g., click search box -> type query -> press Enter), use batch_actions(2-4 steps) in ONE turn.',
    '7. Visual Teaching (HeyClicky style): When answering "where is X?", explaining a clause/price/section on a page, or guiding the user, use annotate(ref or textMatch, style="box", caption="...") to draw an animated box and display a crisp bottom caption.',
    '8. Live Checklist (Grok Bot style): For multi-step workflows (3+ steps), you may call update_plan(steps) to give the user a reassuring live progress card.',
    '9. ZERO LOOPS — Hard Self-Correction: Always inspect stepHistory and loopWarning. NEVER repeat an identical failing (tool, ref) after no_change. Immediately pivot: inspect the screenshot, try click_point, dismiss a covering dialog, scroll, use find_in_page, use web_search, or ask_user.',
    '10. Hard Safety Boundary: NEVER automatically execute final payments, purchases, financial transfers, sending emails/messages/posts, deleting data/accounts, or entering passwords/OTP/credit-card details. Call ask_user(kind="approval" or "handoff") with a plain-language summary instead.',
    '11. Login walls, CAPTCHAs, or paywalls: NEVER pretend to bypass them. Call ask_user(kind="handoff") so the user can complete that step and let Yogi resume.',
    '12. Honest Completion: Call finish(summary, evidence) ONLY when verified by the latest page observation, extractedData, or web_search results, citing specific observed proof in evidence.',
  ].join('\n');
}

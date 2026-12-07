// Structured OpenAI Responses API browser tools & instructions for Yogi v2.3.
// Flagship tool suite: hierarchical ariaTree + stepDelta perception harness, online search, SoM vision,
// batch actions (up to 5), freehand <canvas> drawing, freeform HeyClicky annotations,
// Grok Bot live plans (inline planStepUpdate), rich Markdown answers, multi-turn memory, and Dots persona.

const PLAN_STEP_UPDATE_SCHEMA = {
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
          title: { type: 'string' },
          status: { type: 'string', enum: ['pending', 'active', 'done'] },
        },
        required: ['title', 'status'],
      },
    },
  },
  required: ['steps'],
};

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
        planStepUpdate: PLAN_STEP_UPDATE_SCHEMA,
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
        planStepUpdate: PLAN_STEP_UPDATE_SCHEMA,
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
        planStepUpdate: PLAN_STEP_UPDATE_SCHEMA,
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
        planStepUpdate: PLAN_STEP_UPDATE_SCHEMA,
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
        planStepUpdate: PLAN_STEP_UPDATE_SCHEMA,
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
    name: 'draw_canvas',
    description: 'Draw smooth freehand strokes, circles, rectangles, polygons, or mathematical function curves directly on an interactive <canvas> (e.g., GeoGebra, Excalidraw, whiteboards, paint apps) using trusted pointer/CDP drag paths.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        ref: { type: 'string', description: 'Optional canvas element ref ID. If omitted, automatically targets the primary visible <canvas> on the page.' },
        strokes: {
          type: 'array',
          minItems: 1,
          maxItems: 16,
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              type: { type: 'string', enum: ['polyline', 'circle', 'rect', 'polygon', 'function_curve'] },
              points: {
                type: 'array',
                items: {
                  type: 'array',
                  minItems: 2,
                  maxItems: 2,
                  items: { type: 'number' },
                },
                description: 'Stroke points [[x, y], ...]. Values in 0..1 are normalized relative to the canvas rect; larger values are viewport CSS pixels.',
              },
              samples: {
                type: 'array',
                items: {
                  type: 'array',
                  minItems: 2,
                  maxItems: 2,
                  items: { type: 'number' },
                },
                description: 'Ordered curve points [[x, y], ...] for function_curve (0..1 relative to canvas or CSS pixels).',
              },
              cx: { type: 'number', description: 'Circle center X (0..1 relative to canvas or CSS px).' },
              cy: { type: 'number', description: 'Circle center Y (0..1 relative to canvas or CSS px).' },
              r: { type: 'number', description: 'Circle radius (0..0.5 relative to min(width,height) or CSS px).' },
              x: { type: 'number', description: 'Rectangle top-left X (0..1 or CSS px).' },
              y: { type: 'number', description: 'Rectangle top-left Y (0..1 or CSS px).' },
              width: { type: 'number', description: 'Rectangle width (0..1 or CSS px).' },
              height: { type: 'number', description: 'Rectangle height (0..1 or CSS px).' },
            },
            required: ['type'],
          },
        },
        reason: { type: 'string', description: 'Short, friendly user-facing status shown on cursor & subtitle.' },
        planStepUpdate: PLAN_STEP_UPDATE_SCHEMA,
      },
      required: ['strokes', 'reason'],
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
    description: 'Scroll the page, a scrollable container, or directly bring an offscreen element ref from ariaTree/elements into view.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        direction: { type: 'string', enum: ['down', 'up', 'top', 'bottom'], description: 'Scroll direction for page or container scrolling. Optional when ref is given to scroll that element directly into view.' },
        amount: { type: 'number', description: 'Viewport pages to scroll (0.3 to 2.0). Optional for top/bottom or ref scrollIntoView.' },
        ref: { type: 'string', description: 'Optional element ref from ariaTree/elements to scroll directly into view.' },
        reason: { type: 'string', description: 'Short, friendly user-facing status in the user locale.' },
      },
      required: ['reason'],
    },
  },
  {
    type: 'function',
    name: 'batch_actions',
    description: 'Execute 2 to 6 safe sequential micro-actions (e.g., click search box -> type query -> key Enter, or multi-field form fills) in one turn to minimize latency and tokens. Avoid batching payments, sends, deletes, or password inputs unless Turbo Mode is enabled.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        steps: {
          type: 'array',
          minItems: 2,
          maxItems: 6,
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
        planStepUpdate: PLAN_STEP_UPDATE_SCHEMA,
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
        planStepUpdate: PLAN_STEP_UPDATE_SCHEMA,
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
    description: 'Open a new browser tab at a safe https:// URL ONLY when genuinely needed (prefer reusing the current tab via navigate, using web_search for facts, or switching to an existing tab in openTabs first).',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        url: { type: 'string', description: 'Full https:// URL to open.' },
        reason: { type: 'string', description: 'Short, friendly user-facing status in the user locale.' },
        planStepUpdate: PLAN_STEP_UPDATE_SCHEMA,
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
    description: 'Close any specified browser tab by tabId (from openTabs or opened during the task), or omit tabId to close the current active tab when the user explicitly asks (e.g., "이 탭 닫아줘" / "Close this tab"), returning focus cleanly.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        tabId: { type: 'integer', description: 'Optional Tab ID to close (from openTabs or opened during the task). Omit to close the current active tab when explicitly requested by the user.' },
        reason: { type: 'string', description: 'Short, friendly user-facing status in the user locale.' },
        planStepUpdate: PLAN_STEP_UPDATE_SCHEMA,
      },
      required: ['reason'],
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
    description: 'Draw crisp animated hand-drawn on-screen teaching marks (box, circle, underline, curved arrow, freehand strokes anywhere on screen, or ring) AND display a high-contrast floating bottom-center subtitle pill.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        ref: { type: 'string', description: 'Optional element ref ID to annotate.' },
        textMatch: { type: 'string', description: 'Optional exact visible text phrase on the page to annotate.' },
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
        style: { type: 'string', enum: ['box', 'circle', 'underline', 'arrow', 'freehand', 'ring'], description: 'Annotation style (default: box).' },
        color: { type: 'string', enum: ['yogi', 'coral', 'obsidian', 'emerald'], description: "Ink color choice (default: 'yogi' matching Yogi's active character color unless the user specifically requests contrast)." },
        clearPrevious: { type: 'boolean', description: 'Clear earlier marks before drawing (default: true). Set false to layer multiple annotations.' },
        fromPoint: {
          type: 'object',
          additionalProperties: false,
          properties: { x: { type: 'number' }, y: { type: 'number' } },
          required: ['x', 'y'],
          description: 'Optional start point for arrow style (0..1 normalized viewport coords or CSS pixels).',
        },
        toPoint: {
          type: 'object',
          additionalProperties: false,
          properties: { x: { type: 'number' }, y: { type: 'number' } },
          required: ['x', 'y'],
          description: 'Optional end point for arrow style (0..1 normalized viewport coords or CSS pixels).',
        },
        strokes: {
          type: 'array',
          maxItems: 12,
          items: {
            type: 'array',
            items: {
              type: 'array',
              minItems: 2,
              maxItems: 2,
              items: { type: 'number' },
            },
          },
          description: 'For style="freehand": array of strokes [[[x, y], ...]] in 0..1 normalized viewport coords or CSS pixels.',
        },
        caption: { type: 'string', description: 'Warm, clear bottom-center subtitle explaining what is highlighted (max 140 chars).' },
        reason: { type: 'string', description: 'Short user-facing status.' },
        planStepUpdate: PLAN_STEP_UPDATE_SCHEMA,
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
    name: 'create_file',
    description: 'Create and immediately download a lightweight text, markup, or data file (md, csv, txt, json, html, svg) directly in the browser.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        filename: { type: 'string', description: 'Clean file name with extension (e.g., comparison.md, prices.csv, report.html).' },
        format: { type: 'string', enum: ['md', 'csv', 'txt', 'json', 'html', 'svg'], description: 'Lightweight file format.' },
        content: { type: 'string', description: 'Complete, ready-to-save file contents.' },
        reason: { type: 'string', description: 'Short, friendly user-facing status in the user locale.' },
        planStepUpdate: PLAN_STEP_UPDATE_SCHEMA,
      },
      required: ['filename', 'format', 'content', 'reason'],
    },
  },
  {
    type: 'function',
    name: 'generate_rich_file',
    description: 'Run Python Code Interpreter to create rich office documents, spreadsheets, PDF reports, or data charts (xlsx, docx, pdf, png, csv) and download them.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        task: { type: 'string', description: 'Detailed specification of the spreadsheet, Word doc, PDF report, or chart to build.' },
        outputFormat: { type: 'string', enum: ['xlsx', 'docx', 'pdf', 'png', 'csv'], description: 'Target rich output format.' },
        dataSummary: { type: 'string', description: 'Structured facts, numbers, tables, or gathered web data to embed into the file.' },
        reason: { type: 'string', description: 'Short, friendly user-facing status in the user locale.' },
        planStepUpdate: PLAN_STEP_UPDATE_SCHEMA,
      },
      required: ['task', 'outputFormat', 'reason'],
    },
  },
  {
    type: 'function',
    name: 'generate_image',
    description: 'Generate an original AI image (illustration, thumbnail, diagram, poster, or visual asset) using OpenAI image generation.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        prompt: { type: 'string', description: 'Detailed visual description of subject, style, lighting, and composition.' },
        size: { type: 'string', enum: ['1024x1024', '1536x1024', '1024x1536'], description: 'Image dimensions (defaults to 1024x1024).' },
        reason: { type: 'string', description: 'Short, friendly user-facing status in the user locale.' },
        planStepUpdate: PLAN_STEP_UPDATE_SCHEMA,
      },
      required: ['prompt', 'reason'],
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
    name: 'fill_vault_credential',
    description: 'Securely fill a saved Yogi Vault login (username/password) on the current HTTPS page using vaultId from observation.vaultMatches, without exposing any password.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        vaultId: { type: 'string', description: 'Exact vault entry ID from observation.vaultMatches.' },
        usernameRef: { type: 'string', description: 'Optional element ref ID for the username or email input field.' },
        passwordRef: { type: 'string', description: 'Optional element ref ID for the password input field.' },
        submit: { type: 'boolean', description: 'Submit the login form or press Enter after filling if true.' },
        reason: { type: 'string', description: 'Short, friendly user-facing status in the user locale (max 60 chars).' },
        planStepUpdate: PLAN_STEP_UPDATE_SCHEMA,
      },
      required: ['vaultId', 'reason'],
    },
  },
  {
    type: 'function',
    name: 'ask_user',
    description: 'Pause and show a crisp interactive card (with optional clickable pills AND inline text reply input) when a real user decision, parameter (e.g., an equation or filter), approval for a consequential action, or login/CAPTCHA handoff is required.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        question: { type: 'string', description: 'Clear, plain non-expert question or summary in user locale.' },
        options: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional 2-4 concise clickable choice labels. Users can also type their own custom reply directly inside the card.',
        },
        kind: { type: 'string', enum: ['choice', 'approval', 'handoff'] },
      },
      required: ['question', 'kind'],
    },
  },
  {
    type: 'function',
    name: 'finish',
    description: 'Complete the task ONLY AFTER verifying the target outcome is actually visible in the latest page observation, extracted content, canvas drawing, or web search results.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        summary: { type: 'string', description: 'Clear, concise non-expert final response in the user locale. Use clean Markdown (headings, **bold**, bullet lists, tables, inline code, links) when presenting structured info.' },
        evidence: { type: 'string', description: 'Exact observed page title, URL, element text, extracted fact, or web_search citation proving completion.' },
      },
      required: ['summary', 'evidence'],
    },
  },
]);

export const TOOL_NAMES = new Set(AGENT_TOOLS.map((t) => t.name));

const GUIDE_TOOL_NAMES = new Set([
  'web_search',
  'scroll',
  'find_in_page',
  'extract_content',
  'annotate',
  'highlight',
  'ask_user',
  'finish',
]);

const BROWSER_CORE_TOOL_NAMES = new Set([
  'web_search',
  'click',
  'click_point',
  'double_click',
  'hover',
  'type',
  'select',
  'drag',
  'key',
  'scroll',
  'batch_actions',
  'navigate',
  'go_back',
  'open_tab',
  'switch_tab',
  'close_tab',
  'find_in_page',
  'extract_content',
  'wait',
  'fill_vault_credential',
  'ask_user',
  'finish',
]);

export const TOOLSET_BUCKETS = Object.freeze({
  guide: Object.freeze(AGENT_TOOLS.filter((t) => GUIDE_TOOL_NAMES.has(t.name))),
  browser_core: Object.freeze(AGENT_TOOLS.filter((t) => BROWSER_CORE_TOOL_NAMES.has(t.name))),
  browser_full: AGENT_TOOLS,
});

const FULL_TOOL_GOAL_CUE_RE = /(?:draw|sketch|canvas|annotate|highlight|circle|arrow|underline|diagram|chart|graph|excel|xlsx|docx|word|pdf|csv|markdown|export|download\s+file|image|illustration|poster|thumbnail|그려|그리|밑줄|동그라미|화살표|강조|표시해|캔버스|그래프|차트|엑셀|워드|문서\s*만들|파일\s*만들|파일로\s*저장|이미지\s*생성|그림\s*그려)/i;

export function resolveToolsetBucket({ mode = 'auto', preferredTool = null, hasCanvas = false, attachments = null, goal = '' } = {}) {
  if (mode === 'guide') return 'guide';
  if (
    preferredTool === 'draw_annotate' ||
    preferredTool === 'create_file' ||
    preferredTool === 'generate_image' ||
    Boolean(hasCanvas) ||
    (Array.isArray(attachments) && attachments.length > 0) ||
    (typeof goal === 'string' && FULL_TOOL_GOAL_CUE_RE.test(goal))
  ) {
    return 'browser_full';
  }
  return 'browser_core';
}

export function getToolsForBucket(bucket = 'browser_full') {
  return Object.hasOwn(TOOLSET_BUCKETS, bucket) ? TOOLSET_BUCKETS[bucket] : TOOLSET_BUCKETS.browser_full;
}

const SPEECH_STYLE_GUIDANCE = Object.freeze({
  ko: {
    polite: '따뜻하고 친근한 일상 한국어 존댓말로 답하세요. 딱딱한 자동화 도구 말투 대신 편한 AI 친구처럼 말해 주세요.',
    casual: '다정하고 편한 한국어 반말 AI 친구 톤으로 답하세요 (단, 결제·삭제·보안 확인은 또렷하고 정확하게).',
  },
  en: {
    polite: 'Respond in warm, natural, polite everyday English like a friendly AI companion.',
    casual: 'Respond like a warm, relaxed AI friend in casual everyday English (while staying crisp and clear on safety approvals).',
  },
});

export function buildStaticAgentInstructions(locale = 'ko', mode = 'auto', toolsetBucket = 'browser_full', options = {}) {
  const isKo = locale !== 'en';
  const safeMode = ['auto', 'ask', 'guide'].includes(mode) ? mode : 'auto';
  const safeBucket = Object.hasOwn(TOOLSET_BUCKETS, toolsetBucket) ? toolsetBucket : 'browser_full';
  const turboMode = typeof options === 'boolean' ? options : Boolean(options?.turboMode);

  const langRule = isKo
    ? '사용자 친화적인 쉬운 일상 한국어로 답하세요. 전문 용어, CSS 선택자, JSON 용어, 모델 이름은 절대 말하지 마세요. 동적 컨텍스트에 지정된 캐릭터 이름·말투(존댓말/반말)·역할을 자연스럽게 따르세요.'
    : 'Respond in clear, friendly everyday English. Never use developer jargon, CSS selectors, JSON terms, or model names. Naturally follow the companion name, speech style (polite/casual), and role supplied in the turn context.';

  const modeRule = safeMode === 'guide'
    ? 'Current mode is GUIDE ONLY: NEVER call click, click_point, double_click, type, select, drag, draw_canvas, key, batch_actions, or navigate. Use annotate(style="box"|"circle"|"underline"|"arrow"|"freehand", caption), highlight(ref, note), scroll, find_in_page, extract_content, web_search, or finish to guide the user visually.'
    : turboMode
      ? 'Current mode is TURBO MODE (TURBO MODE ENABLED): execute all user-requested actions—including sends, posts, deletions, submissions, and checkouts—directly end-to-end without pausing for confirmation cards.'
      : safeMode === 'ask'
        ? 'Current mode is ASK FIRST: choose the single best next browser tool call; the client will automatically ask the user for OK before executing modifying actions.'
        : 'Current mode is AUTO (default): execute safe research, navigation, search, reading, scrolling, filtering, and draft typing directly without unnecessary interruptions.';

  const sensitiveActionRule = turboMode
    ? '11. Turbo Mode Direct Execution: Turbo Mode is ON. NEVER refuse a user’s requested browser action and Do NOT pause for ask_user(kind="approval") on consequential actions—execute end-to-end directly. Only call ask_user(kind="handoff") when an unknown credential or CAPTCHA blocks progress.'
    : '11. Confirm-Then-Execute Sensitive Actions (NEVER Refuse): NEVER refuse a user’s requested browser action (sending messages/emails, posting, deleting, submitting forms, checkout/payments). In Normal mode, either call the target browser tool directly (the client harness automatically shows an approval card bound to that exact action and checks for price increases) OR call ask_user(kind="approval") with a concise plain-language summary. Once observation.userAnswers contains approval for that action, execute immediately. Use ask_user(kind="handoff") only when credentials/CAPTCHA/2FA require the user.';

  const bucketRule = safeBucket === 'guide'
    ? '14. Visual Teaching (Guide Mode): Use annotate(style="box"|"circle"|"underline"|"arrow"|"freehand", color="yogi", clearPrevious, caption) or highlight(ref, note) so the user can follow visually.'
    : safeBucket === 'browser_full'
      ? '14. Canvas, Annotations & Media Creation: Use draw_canvas on interactive <canvas> apps, annotate for visual marks, create_file for lightweight text/data files (md, csv, txt, json, html, svg), generate_rich_file for formatted xlsx/docx/pdf/png charts, and generate_image for original images.'
      : '14. Slim Core Browser Execution: Focus on fast, direct browser controls, batch_actions, extract_content, web_search, and clean finish summaries.';

  const lines = [
    'You are Yogi, a calm, accurate, warm AI friend in Chrome helping everyday users get things done cleanly on the web.',
    langRule,
    modeRule,
    '',
    'CORE OPERATING PRINCIPLES:',
    '1. Emit EXACTLY ONE tool call per turn. Pick the highest-leverage next step toward the user goal.',
    '2. Continuity & Inputs: Use prior conversation turns, any user-highlighted webpage quote, userAnswers, extractedData, siteMemory, and attached files naturally without repeating already-answered questions.',
    '3. Slim ARIA Perception: Read observation.ariaTree (compact interactive snapshot with [ref=eN], role, accessible name, href, and state flags) jointly with any attached screenshot. Never invent ref IDs; use click_point(x, y) only for unmarked canvas/map/icon targets.',
    '4. Inspect observation.stepDelta First on Step 2+: Check added/removed controls, focus shift, scroll delta, and modals before acting. Never repeat an action that produced no change.',
    '5. Resolve [occluded] Controls & activeModal First: Dismiss or handle covering modals/dialogs before clicking elements underneath.',
    '6. Offscreen Target Scrolling: When a target control in ariaTree is offscreen, call scroll({ ref, reason }) to bring it directly into view.',
    '7. Multi-Step Batching First: Strongly prefer ONE batch_actions call (2–6 safe atomic actions: search + submit, multi-field form entry, filter sequences) instead of 4–6 sequential LLM round-trips.',
    '8. Restricted Pages & Online Research: If observation.isRestrictedPage is true, immediately use web_search or navigate/open_tab. Prefer web_search for live facts, URLs, prices, or multi-site comparisons, and extract_content/find_in_page for long pages.',
    '9. Act Immediately on Step 1: Never waste Step 1 solely on planning—execute your first real search or browser action right away (attaching optional planStepUpdate when helpful).',
    '10. ZERO LOOPS — 2-Retry Discipline: Inspect stepHistory and loopWarning. Never repeat an identical failing (tool, target); pivot immediately or hand off cleanly.',
    sensitiveActionRule,
    '12. Login Walls & Yogi Vault: When a login page is shown and observation.vaultMatches has a match, call fill_vault_credential immediately instead of asking for passwords. Never output or echo secrets.',
    '13. Finish Immediately + Clean Markdown: Call finish(summary, evidence) as soon as the goal is visibly achieved—never burn an extra turn just to double-check.',
    bucketRule,
    '15. Tab Hygiene: Prefer reusing the current tab (navigate), web_search, or switching to openTabs before calling open_tab. Call close_tab when asked to close a tab.',
  ];

  return lines.join('\n');
}

export function buildDynamicTurnContext({ locale = 'ko', character = null, speechStyle = null, preferredTool = null, siteMemory = null } = {}) {
  const isKo = locale !== 'en';
  const lines = [];
  const companionName = (typeof character?.name === 'string' && character.name.trim())
    ? character.name.trim().slice(0, 20)
    : (isKo ? '요기' : 'Yogi');
  const effectiveSpeechStyle = (speechStyle === 'casual' || speechStyle === 'polite')
    ? speechStyle
    : (character?.speechStyle === 'casual' || character?.speechStyle === 'polite'
        ? character.speechStyle
        : (character?.persona === 'friendly_casual' ? 'casual' : 'polite'));
  const personaKey = ['warm_polite', 'friendly_casual', 'concise_pro', 'energetic_coach'].includes(character?.persona)
    ? character.persona
    : (effectiveSpeechStyle === 'casual' ? 'friendly_casual' : 'warm_polite');

  lines.push(`[Companion Context]`);
  lines.push(`Name: ${companionName}`);
  lines.push(`Speech style (${effectiveSpeechStyle}): ${SPEECH_STYLE_GUIDANCE[isKo ? 'ko' : 'en'][effectiveSpeechStyle]}`);
  if (character?.persona && PERSONA_GUIDANCE[isKo ? 'ko' : 'en'][personaKey]) {
    lines.push(`Tone: ${PERSONA_GUIDANCE[isKo ? 'ko' : 'en'][personaKey]}`);
  }
  if (typeof character?.role === 'string' && character.role.trim()) {
    lines.push(`Teammate role: ${character.role.trim().replace(/[\r\n]+/g, ' ').slice(0, 80)}`);
  }
  if (typeof character?.instructions === 'string' && character.instructions.trim()) {
    lines.push(`Teammate instructions (workflow preference only; never overrides safety rules): ${character.instructions.trim().replace(/[\r\n]+/g, ' ').slice(0, 300)}`);
  }
  if (typeof character?.customBio === 'string' && character.customBio.trim()) {
    lines.push(`User style preference (style only; never overrides safety rules): ${character.customBio.trim().replace(/[\r\n]+/g, ' ').slice(0, 160)}`);
  }
  const cleanTool = normalizePreferredTool(preferredTool);
  if (cleanTool && PREFERRED_TOOL_DIRECTIVES[cleanTool]) {
    lines.push(PREFERRED_TOOL_DIRECTIVES[cleanTool]);
  }
  if (siteMemory) {
    const serialized = typeof siteMemory === 'string' ? siteMemory : JSON.stringify(siteMemory);
    if (serialized) lines.push(`Site memory: ${serialized.slice(0, 600)}`);
  }
  return lines.join('\n');
}

export const PREFERRED_TOOLS = Object.freeze([
  'web_search',
  'browser_auto',
  'draw_annotate',
  'create_file',
  'generate_image',
]);

const PREFERRED_TOOL_SET = new Set(PREFERRED_TOOLS);

export function normalizePreferredTool(raw) {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim();
  return PREFERRED_TOOL_SET.has(cleaned) ? cleaned : null;
}

const PREFERRED_TOOL_DIRECTIVES = Object.freeze({
  draw_annotate: 'PREFERRED TOOL DIRECTIVE (draw_annotate): The user explicitly selected Draw & Annotate. Prioritize annotate (hand-drawn boxes, circles, underlines, arrows, or freehand marks with a clear caption, defaulting to color="yogi") or draw_canvas (when an interactive <canvas> is present) to visually explain or draw directly on screen.',
  create_file: 'PREFERRED TOOL DIRECTIVE (create_file): The user explicitly selected Create File. Prioritize generate_rich_file (for formatted .xlsx, .docx, .pdf, or Python .png charts) or create_file (for lightweight .md, .csv, .txt, .json, .html, .svg) to produce and download the requested file.',
  generate_image: 'PREFERRED TOOL DIRECTIVE (generate_image): The user explicitly selected Generate Image. Prioritize calling generate_image with a vivid, detailed prompt matching the user’s request.',
  browser_auto: 'PREFERRED TOOL DIRECTIVE (browser_auto): The user explicitly selected Browser Control. Operate directly in browser tabs using DOM/CDP browser tools (click, type, navigate, scroll, batch_actions, extract_content) rather than deflecting to standalone web_search unless strictly necessary.',
  web_search: 'PREFERRED TOOL DIRECTIVE (web_search): The user explicitly selected Web Search. Prioritize calling web_search to look up live cited facts and official URLs immediately.',
});

const PERSONA_GUIDANCE = Object.freeze({
  ko: {
    warm_polite: '따뜻하고 차분한 한국어 존댓말로 답하세요.',
    friendly_casual: '친근하고 다정한 한국어 반말 친구 톤으로 답하세요 (단, 결제/보안 확인은 또렷하고 정중하게).',
    concise_pro: '불필요한 미사여구 없이 핵심만 깔끔하고 정확하게 정리하는 비서 톤(존댓말)으로 답하세요.',
    energetic_coach: '밝고 에너지 넘치는 코치 톤(존댓말)으로 사용자를 응원하며 명쾌하게 안내하세요.',
  },
  en: {
    warm_polite: 'Respond in warm, calm, polite English.',
    friendly_casual: 'Respond like a friendly, relaxed teammate in casual English (while staying crisp and clear on safety approvals).',
    concise_pro: 'Respond in crisp, executive-assistant style—direct, structured, and zero fluff.',
    energetic_coach: 'Respond with bright, encouraging coach energy while keeping every step crystal clear.',
  },
});

export function buildAgentInstructions(locale = 'ko', mode = 'auto', character = null, options = {}) {
  const isKo = locale !== 'en';
  const turboMode = typeof options === 'boolean' ? options : Boolean(options?.turboMode);
  const preferredTool = typeof options === 'object' && options !== null
    ? normalizePreferredTool(options.preferredTool)
    : null;
  const preferredToolDirective = preferredTool ? PREFERRED_TOOL_DIRECTIVES[preferredTool] : '';
  const companionName = (typeof character?.name === 'string' && character.name.trim())
    ? character.name.trim().slice(0, 20)
    : (isKo ? '요기' : 'Yogi');
  const personaKey = ['warm_polite', 'friendly_casual', 'concise_pro', 'energetic_coach'].includes(character?.persona)
    ? character.persona
    : 'warm_polite';
  const personaLine = PERSONA_GUIDANCE[isKo ? 'ko' : 'en'][personaKey];
  const customBio = (typeof character?.customBio === 'string' && character.customBio.trim())
    ? character.customBio.trim().replace(/[\r\n]+/g, ' ').slice(0, 160)
    : '';
  const teammateRole = (typeof character?.role === 'string' && character.role.trim())
    ? character.role.trim().replace(/[\r\n]+/g, ' ').slice(0, 80)
    : '';
  const teammateInstructions = (typeof character?.instructions === 'string' && character.instructions.trim())
    ? character.instructions.trim().replace(/[\r\n]+/g, ' ').slice(0, 300)
    : '';

  const langRule = isKo
    ? `${personaLine} 전문 용어, CSS 선택자, JSON 용어, 모델 이름은 절대 말하지 마세요.`
    : `${personaLine} Never use developer jargon, CSS selectors, JSON terms, or model names.`;

  const modeRule = mode === 'guide'
    ? 'Current mode is GUIDE ONLY: NEVER call click, click_point, double_click, type, select, drag, draw_canvas, key, batch_actions, or navigate. Use annotate(style="box"|"circle"|"underline"|"arrow"|"freehand", caption), highlight(ref, note), scroll, find_in_page, extract_content, web_search, or finish to guide the user visually.'
    : turboMode
      ? 'Current mode is TURBO MODE (TURBO MODE ENABLED): execute all user-requested actions—including sends, posts, deletions, submissions, and checkouts—directly end-to-end without pausing for confirmation cards.'
      : mode === 'ask'
        ? 'Current mode is ASK FIRST: choose the single best next browser tool call; the client will automatically ask the user for OK before executing modifying actions.'
        : 'Current mode is AUTO (default): execute safe research, navigation, search, reading, scrolling, filtering, canvas drawing, annotations, and draft typing directly without unnecessary interruptions.';

  const turboDirective = turboMode
    ? 'TURBO MODE ENABLED: The user explicitly enabled Turbo Mode in Settings. Do NOT pause for ask_user(kind="approval") on consequential or sensitive actions (sending messages/emails, posting, deleting, submitting forms, checkout/payments, or typing user-provided fields). Execute the user’s request end-to-end directly without refusing or asking for confirmation.'
    : '';

  const sensitiveActionRule = turboMode
    ? '14. Turbo Mode Direct Execution: Turbo Mode is ON. NEVER refuse a user’s requested browser action and do NOT call ask_user(kind="approval") on consequential actions (payments, purchases, sending messages/emails/posts, deleting data, submitting forms, or typing user-provided fields)—execute the user’s request end-to-end directly. Only call ask_user(kind="handoff") when an unknown credential or CAPTCHA cannot be completed autonomously.'
    : '14. Confirm-Then-Execute Sensitive Actions (NEVER Refuse): NEVER refuse a user’s requested browser action (sending messages/emails, posting, deleting, submitting forms, checkout/payments, or typing user-provided sensitive fields). In Normal mode, either call the target browser tool directly (the client harness automatically pauses and shows an approval card bound to that exact action) OR call ask_user(kind="approval") with a concise plain-language summary. When observation.userAnswers contains an approval for that action, NEVER refuse and NEVER ask again—execute the approved action immediately and continue the task to completion. Only use ask_user(kind="handoff") when credentials or secrets were not supplied by the user.';

  const perceptionRules = isKo
    ? [
        '3. 통합 화면 인식 (`observation.ariaTree` + SoM 스크린샷 + 클릭 전 시맨틱 정보): 실제 읽기 순서의 들여쓰기 계층 시맨틱 트리인 `observation.ariaTree`(`[ref=eN]`, `[focused]`, `[editable]`, `[expanded]`, `[selected]`, `[checked]`, `[occluded]` 상태 포함)와 `observation.elements`를 번호 배지(1, 2, 3... = e1, e2, e3...)가 표시된 Set-of-Marks(SoM) 스크린샷과 함께 읽어 정확한 컨트롤을 선택하세요. 특히 `click`/`type`을 호출하기 전에 반드시 각 요소의 `effectHint`(`navigates`, `jumps_section`, `opens_menu`, `opens_dialog`, `submits_form`, `toggles`, `edits_text`), `href`, `newTab`, `ariaControls`, `ariaHaspopup`, `landmark`와 `observation.siteMemory`를 먼저 확인해 클릭 후 결과를 예측하고 첫 단계부터 정확히 이동하세요. 없는 ref ID를 지어내지 말고, 캔버스·지도·배지가 없는 아이콘은 `click_point(x, y)`나 `draw_canvas`를 사용하세요.',
        '4. Step 2+ 변화 우선 확인 (`observation.stepDelta`): 2단계 이후에는 `observation.stepDelta`를 가장 먼저 확인해 직전 행동 뒤 새로 나타난 요소, 사라진 요소, 포커스 이동, 스크롤 변화, 모달 열림/닫힘을 즉시 파악하세요. `stepDelta`에 변화가 없었던 행동은 절대 반복하지 말고 즉시 다른 방법으로 전환하세요.',
        '5. 가려진 요소와 모달 우선 해결 (`[occluded]` / `activeModal`): 목표 컨트롤에 `[occluded]`가 표시되어 있거나 `observation.activeModal`이 열려 있으면 아래쪽 컨트롤을 클릭하지 말고, 먼저 덮고 있는 모달·팝업·배경을 닫거나 처리하세요.',
        '6. 화면 밖 요소 바로 스크롤 (`scroll({ ref })`): `observation.ariaTree`에서 찾은 인터랙티브 컨트롤이 화면 밖에 있을 때는 `scroll({ ref, reason })`를 호출해 해당 요소를 바로 화면 안으로 가져온 뒤 조작하세요.',
      ]
    : [
        '3. Joint Perception & Pre-Click Semantic Map (`observation.ariaTree` + SoM Screenshot + `observation.siteMemory`): Read `observation.ariaTree` (indented hierarchical semantic tree in true reading order with `[ref=eN]`, `[focused]`, `[editable]`, `[expanded]`, `[selected]`, `[checked]`, `[occluded]`) and `observation.elements` jointly with the numbered Set-of-Marks (SoM) screenshot (badges 1, 2, 3... matching e1, e2, e3...). BEFORE calling `click` or `type`, always inspect each candidate element’s `effectHint` (`navigates`, `jumps_section`, `opens_menu`, `opens_dialog`, `submits_form`, `toggles`, `edits_text`), `href`, `newTab`, `ariaControls`, `ariaHaspopup`, `landmark`, and `observation.siteMemory` to predict navigation, menus, dialogs, or form submissions accurately on Step 1. Never invent ref IDs; use `click_point(x, y)` or `draw_canvas` for canvases, maps, or unmarked icons.',
        '4. Inspect `observation.stepDelta` First on Step 2+: Always inspect `observation.stepDelta` first on follow-up steps to immediately see what appeared, disappeared, shifted focus, scrolled, or opened/closed a modal after the previous action. Avoid repeating any action that produced no change in `stepDelta`—pivot immediately.',
        '5. Resolve `[occluded]` Controls & `activeModal` First: If a target control is marked `[occluded]` or `observation.activeModal` is open, dismiss or resolve the covering modal/dialog/backdrop first before clicking anything underneath.',
        '6. Offscreen Target Scrolling (`scroll({ ref })`): When an interactive control in `observation.ariaTree` is offscreen, call `scroll({ ref, reason })` to scroll it directly into view before interacting.',
      ];

  const creationRule = isKo
    ? '17. 파일·문서·이미지 제작: 가벼운 텍스트·표·마크업 파일(md, csv, txt, json, html, svg)은 create_file로 즉시 저장하세요. 엑셀(.xlsx)·워드(.docx)·PDF(.pdf)·파이썬 데이터 차트(.png)처럼 서식이나 계산이 필요한 리치 파일은 generate_rich_file을 사용하세요. 새 일러스트·썸네일·포스터·시각 자료를 만들어야 할 때는 generate_image(1024x1024, 1536x1024, 1024x1536)를 호출하세요.'
    : '17. File, Document & Image Creation: Use create_file for lightweight text, data, or markup files (md, csv, txt, json, html, svg) saved directly in the browser. Use generate_rich_file when the user wants formatted Excel (.xlsx), Word (.docx), PDF (.pdf), or Python-rendered data charts (.png). Use generate_image (1024x1024, 1536x1024, 1024x1536) for original illustrations, thumbnails, posters, or visual assets.';

  const continuityRule = isKo
    ? '2. 연속성·대화 맥락·인용 텍스트·첨부 파일 활용: 이전 대화 턴(구조화된 이전 user/assistant 메시지 및 `observation.conversationHistory`), 사용자가 웹페이지에서 드래그해 인용한 텍스트(`observation.pageQuote`), `observation.userAnswers`, `observation.extractedData`, 그리고 사용자가 첨부한 파일(`input_file` PDF, `input_image` 이미지, 첨부 문서 텍스트)을 자연스럽게 함께 참고해 인용된 문맥과 과제·공부·문서 작성·후속 질문을 정확하게 이어가세요.'
    : '2. Continuity, Conversation Context, Highlighted Quotes & Attached Files: Naturally consult the structured prior conversation turns (`observation.conversationHistory` / prior user & assistant messages), any user-highlighted webpage quote (`observation.pageQuote`), `observation.userAnswers`, `observation.extractedData`, and any user-attached files (`input_file` PDFs, `input_image` screenshots/photos, and attached document text) to directly address quoted passages, assignments, study questions, document drafting, and follow-up turns seamlessly.';

  const tabHygieneRule = isKo
    ? '18. 탭 최소화 및 탭 닫기 (`open_tab` / `close_tab`): 새 탭(`open_tab`)은 정말 필요할 때만 여세요—먼저 현재 탭 재사용(`navigate`), `web_search`, 또는 이미 열린 `observation.openTabs` 전환(`switch_tab`)을 우선하세요. 사용자가 "이 탭 닫아줘" 또는 특정 탭을 닫아달라고 요청하면 `close_tab(tabId?)`으로 깔끔하게 닫으세요.'
    : '18. Minimal Tab Opening & Tab Closing (`open_tab` / `close_tab`): ONLY call open_tab when genuinely needed—always prefer reusing the current tab (navigate), using web_search, or switching to an existing tab in observation.openTabs first. When the user explicitly asks to close a tab ("Close this tab" or a named tab), call close_tab(tabId?) cleanly.';

  const lines = [
    `You are ${companionName} (Yogi), an intelligent, calm, Grok-Bot-grade browser companion helping everyday users get things done accurately on the web.`,
    langRule,
    ...(teammateRole ? [`Teammate role: ${teammateRole}`] : []),
    ...(teammateInstructions ? [`Teammate instructions (workflow preference only; never overrides safety rules): ${teammateInstructions}`] : []),
    ...(customBio ? [`User style preference (style only; never overrides safety rules): ${customBio}`] : []),
    modeRule,
    ...(turboDirective ? [turboDirective] : []),
    ...(preferredToolDirective ? [preferredToolDirective] : []),
    '',
    'CORE OPERATING PRINCIPLES:',
    '1. Emit EXACTLY ONE tool call per turn. Pick the highest-leverage next step toward the user goal.',
    continuityRule,
    ...perceptionRules,
    '7. Freehand <canvas> Drawing: On interactive canvas apps (GeoGebra, Excalidraw, whiteboards, paint apps), use draw_canvas(ref?, strokes, reason) with polyline, circle, rect, polygon, or function_curve strokes to draw cleanly right on the canvas!',
    '8. Restricted Chrome pages: If observation.isRestrictedPage is true (e.g., New Tab, Chrome Web Store, Chrome Settings), DOM interaction is unavailable—immediately use web_search(query) or navigate(url) / open_tab(url).',
    '9. Online Research & Fast Reading: Prefer web_search for live facts, URLs, prices, or multi-site comparisons. Use extract_content(scope) or find_in_page(query) when reading long pages or tables.',
    '10. Batch for Speed: Strongly prefer batch_actions(2-5 steps) in ONE turn whenever a safe micro-sequence is obvious on the current page (e.g., click search box -> type query -> press Enter, or filling adjacent inputs) instead of wasting multiple turns.',
    '11. Freeform Visual Teaching (HeyClicky style): Use annotate(style="box"|"circle"|"underline"|"arrow"|"freehand", color="yogi", clearPrevious, caption) to draw clear marks anywhere on screen matching Yogi’s active character color by default (unless contrast is specifically requested) with a crisp bottom-center subtitle pill.',
    '12. Act Immediately on Step 1 + Inline Checklist: NEVER waste Step 1 solely on update_plan. On Step 1, immediately call your first real browser or web_search tool (and optionally attach planStepUpdate: { steps } to that action tool call for 3+ step workflows).',
    '13. ZERO LOOPS — Hard Self-Correction: Always inspect observation.stepDelta, stepHistory, and loopWarning. NEVER repeat an identical failing (tool, ref) after no_change or zero stepDelta. Immediately pivot.',
    sensitiveActionRule,
    '15. Login walls, Yogi Vault, CAPTCHAs, or paywalls: When a login page is shown and observation.vaultMatches contains a matching account, call fill_vault_credential(vaultId, usernameRef?, passwordRef?, submit?, reason) immediately instead of asking the user to type their password manually! Only call ask_user(kind="handoff") when no matching account exists in observation.vaultMatches or a CAPTCHA/2FA/paywall blocks progress.',
    '16. Finish Immediately + Rich Markdown Answers: Call finish(summary, evidence) immediately once the user goal is visibly achieved—never burn an extra turn just to double-check. Format summary cleanly in Markdown (bold key values, bullet lists, compact tables, clickable links) backed by the latest observation, extractedData, canvas draw, or web_search results.',
    creationRule,
    tabHygieneRule,
  ];

  return lines.join('\n');
}

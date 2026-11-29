const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const code = fs.readFileSync(path.join(__dirname, '../extension/providers.js'), 'utf8');
function providers(globals) {
  const ctx = vm.createContext({ URL, AbortSignal, setTimeout, clearTimeout, ...globals });
  vm.runInContext(code, ctx);
  return ctx.YeopjariProviders;
}

function catalog(respond, allowed = true) {
  const requests = [];
  const api = providers({
    chrome: { permissions: { contains: async () => allowed } },
    fetch: async (url, init) => {
      assert.equal(init.method, 'GET');
      assert.equal(init.body, undefined);
      assert.equal(init.redirect, 'error');
      assert.equal(init.credentials, 'omit');
      requests.push({ url: url.href, headers: init.headers });
      return respond(url, requests.length);
    },
  });
  return { api, requests };
}

test('API status lists paginated Claude and Gemini models without generation', async () => {
  const claude = catalog((url, n) => {
    assert.equal(url.origin + url.pathname, 'https://api.anthropic.com/v1/models');
    if (n === 2) assert.equal(url.searchParams.get('after_id'), 'first');
    return Response.json({ data: [{ id: 'm' + n, display_name: '모델 ' + n }], has_more: n === 1, last_id: 'first' });
  });
  assert.equal((await claude.api.test({ provider: 'claude', mode: 'api', apiKey: 'test' })).models[1].name, '모델 2');
  assert.equal(claude.requests[0].headers['x-api-key'], 'test');
  const gemini = catalog((url, n) => {
    assert.equal(url.origin + url.pathname, 'https://generativelanguage.googleapis.com/v1beta/models');
    if (n === 2) assert.equal(url.searchParams.get('pageToken'), 'second');
    return Response.json(n === 1 ? {
      models: [{ name: 'models/embed', supportedGenerationMethods: ['embedContent'] }], nextPageToken: 'second',
    } : { models: [{ name: 'models/gem', displayName: 'Gem', supportedGenerationMethods: ['generateContent'] }] });
  });
  const result = await gemini.api.test({ provider: 'gemini', mode: 'api', apiKey: 'test' });
  assert.deepEqual(Array.from(result.models, m => m.id), ['gem']);
  assert.equal(gemini.requests[0].headers['x-goog-api-key'], 'test');
});

test('custom metadata works with a full completions URL and without a key; missing catalog stays indeterminate', async () => {
  const config = { provider: 'custom', mode: 'api', baseUrl: 'http://localhost:11434/v1/chat/completions/' };
  const { api, requests } = catalog(() => Response.json({ data: [{ id: 'local-model' }] }));
  assert.equal((await api.test(config)).models[0].id, 'local-model');
  assert.equal(requests[0].url, 'http://localhost:11434/v1/models');
  assert.deepEqual(Object.keys(requests[0].headers), []);
  for (const [status, code] of [[404, 'catalog_unavailable'], [405, 'catalog_unavailable'], [401, 'login'], [429, 'limit']]) {
    const missing = catalog(() => new Response(null, { status }));
    if (status === 404 || status === 405) assert.equal((await missing.api.test(config)).statusCode, code);
    else await assert.rejects(missing.api.test(config), { code });
    assert.equal(missing.requests.length, 1);
  }
  const denied = catalog(() => assert.fail(), false);
  await assert.rejects(denied.api.test(config), { code: 'setup' });
  assert.equal(denied.requests.length, 0);
});

function native(respond, extra = {}) {
  const sent = [];
  return { sent, api: providers({ ...extra, chrome: { runtime: {
    getPlatformInfo: async () => ({ os: 'win' }),
    connectNative: () => {
      let receive;
      return {
        onMessage: { addListener: fn => { receive = fn; } }, onDisconnect: { addListener() {} }, disconnect() {},
        postMessage(msg) { sent.push(msg); queueMicrotask(() => receive(respond(msg))); },
      };
    },
  } } }) };
}

test('subscription status and login have no turn; only guidance sends a question and chosen model', async () => {
  const meta = { ok: true, models: [{ id: 'auto', name: 'Default' }, { id: 'chosen', name: 'Chosen' }], defaultModel: 'auto' };
  const { api, sent } = native(msg => msg.type === 'guideWithModel'
    ? { ok: true, model: msg.model, text: JSON.stringify({ targetId: 'target', guide: '여기예요.', reason: '도움말을 열어요.', action: 'click' }) }
    : meta);
  const config = { provider: 'chatgpt', mode: 'subscription', model: 'chosen' };
  await api.test(config);
  await api.connectChatGPT({});
  assert.deepEqual(sent.map(m => Object.keys(m).join()), ['type', 'type']);
  assert.deepEqual(sent.map(m => m.type), ['status', 'login']);
  const result = await api.request(config, { question: '도움말은 어디야?', candidates: [{ id: 'target', role: 'button', name: '도움말' }] });
  assert.equal(result.model, 'chosen');
  assert.equal(sent[2].type, 'guideWithModel');
  assert.equal(sent[2].model, 'chosen');
  const legacy = native(() => ({ ok: false, code: 'invalid', message: '지원하지 않는 도우미 요청이에요.' }));
  await assert.rejects(legacy.api.test(config), { code: 'setup' });
  assert.equal(legacy.sent.length, 1);
});

test('a chosen reasoning level reaches the helper, lengthens only its own wait and must be echoed back', async () => {
  const delays = [];
  const clock = { setTimeout: (fn, ms) => { delays.push(ms); return 0; }, clearTimeout() {} };
  const reply = msg => ({ ok: true, model: msg.model, ...(msg.effort ? { effort: msg.effort } : {}),
    text: JSON.stringify({ targetId: 'target', guide: '여기예요.', reason: '도움말을 열어요.', action: 'click' }) });
  const payload = { question: '도움말은 어디야?', candidates: [{ id: 'target', role: 'button', name: '도움말' }] };
  const config = { provider: 'chatgpt', mode: 'subscription', model: 'chosen' };
  const { api, sent } = native(reply, clock);
  for (const effort of ['high', 'medium', '', undefined]) await api.request({ ...config, effort }, payload);
  assert.deepEqual(sent.map(m => m.effort), ['high', 'medium', undefined, undefined]);
  assert.equal(sent.filter(m => 'effort' in m).length, 2);
  assert.deepEqual(delays, [187_000, 127_000, 82_000, 82_000]);
  // A helper that predates the setting answers without the level; that answer must not be used.
  const legacy = native(msg => { const r = reply(msg); delete r.effort; return r; }, clock);
  await assert.rejects(legacy.api.request({ ...config, effort: 'medium' }, payload),
    err => err.code === 'setup' && err.message.includes('도우미'));
  assert.equal((await legacy.api.request(config, payload)).model, 'chosen');
});

test('typing proposals preserve literal text and only apply to their own question and action', () => {
  const api = providers({});
  const candidates = [{ id: 'this-cell', name: '코드 셀', role: 'textbox' }];
  const draft = { targetId: 'this-cell', action: 'input', guide: '셀에 입력해요.', reason: '반복문 예시예요.', text: 'for i in range(3):\n    print("<b>", i)\n' };
  assert.equal(api.parse(JSON.stringify(draft), candidates, true).text, draft.text);
  assert.throws(() => api.parse(JSON.stringify(draft), candidates));
  for (const change of [{targetId:'previous-cell'}, {action:'click'}, {text:'x'.repeat(6001)}, {text:''}]) {
    assert.throws(() => api.parse(JSON.stringify({...draft, ...change}), candidates, true));
  }
  assert.throws(() => api.parse(JSON.stringify({...draft, targetId:'', text:''}), candidates, true), {code:'no_match'});
});

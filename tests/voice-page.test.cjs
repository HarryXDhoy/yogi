const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const vm = require('node:vm');
const source = readFileSync(require.resolve('../extension/voice-page.js'), 'utf8');

async function openPage({hidden = false, ok = true, autoStart = true, permission = 'prompt'} = {}) {
  const elements = new Map();
  const calls = [], settings = [];
  const origin = 'chrome-extension://sample';
  const document = {
    hidden,
    addEventListener() {},
    getElementById(id) {
      if (!elements.has(id)) {
        const listeners = new Map();
        elements.set(id, {
          disabled:id === 'mic',
          hidden:id === 'permissions',
          addEventListener(type, fn) { listeners.set(type, fn); },
          click(isTrusted) { listeners.get('click')?.({isTrusted}); },
        });
      }
      return elements.get(id);
    },
  };
  vm.runInNewContext(source, {
    document,
    location:{origin},
    navigator:{permissions:{query:async () => ({state:permission, addEventListener() {}})}},
    window:{addEventListener() {}},
    YogiVoice:{session:() => ({toggleMic:immediate => calls.push(immediate)})},
    chrome:{tabs:{create:({url}) => settings.push(url)}, runtime:{sendMessage:async ({type}) => {
      assert.equal(type, 'voicePageReady');
      return {ok, value:{site:'example.org', mode:'command', autoStart}, message:'요청이 만료됐어요.'};
    }}},
  });
  await new Promise(resolve => setImmediate(resolve));
  return {calls, settings, permissions:elements.get('permissions'), button:elements.get('mic'), status:elements.get('status')};
}

test('only the first verified foreground permission page starts listening on arrival', async () => {
  assert.deepEqual((await openPage()).calls, [true]);
  assert.deepEqual((await openPage({hidden:true})).calls, []);
  const reopened = await openPage({autoStart:false});
  assert.deepEqual(reopened.calls, []);
  reopened.button.click(false);
  assert.deepEqual(reopened.calls, []);
  reopened.button.click(true);
  assert.deepEqual(reopened.calls, [true]);
});

test('opening a voice page without a matching request leaves its microphone disabled', async () => {
  const {calls, button, status} = await openPage({ok:false});
  button.click(true);
  assert.deepEqual(calls, []);
  assert.equal(button.disabled, true);
  assert.match(status.textContent, /만료/);
});

test('a blocked user can open the permission setting for this installation of Yogi', async () => {
  const granted = await openPage({permission:'granted'});
  assert.equal(granted.permissions.hidden, true);
  const blocked = await openPage({permission:'denied'});
  assert.equal(blocked.permissions.hidden, false);
  blocked.permissions.click(false);
  assert.deepEqual(blocked.settings, []);
  blocked.permissions.click(true);
  assert.equal(new URL(blocked.settings[0]).searchParams.get('site'), 'chrome-extension://sample');
});

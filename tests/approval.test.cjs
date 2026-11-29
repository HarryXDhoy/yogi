const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

function worker(state = {}) {
  const event = { addListener() {} };
  const local = {
    async setAccessLevel() {},
    async get() { return { ...state }; },
    async set(values) { Object.assign(state, values); },
  };
  const context = vm.createContext({
    chrome: {
      runtime: { getURL: name => 'chrome-extension://yogi/' + name, onMessage: event },
      action: { onClicked: event },
      storage: { local, onChanged: event },
    },
    importScripts() {},
    YeopjariProviders: {},
  });
  for (const file of ['config.js', 'background.js']) {
    const source = readFileSync(path.join(__dirname, '../extension', file), 'utf8');
    vm.runInContext(source, context);
  }
  return { config: context.YeopjariConfig, save: context.saveApproval, local };
}

test('a fresh install uses safe automatic actions and an unknown stored setting falls back to confirmation', async () => {
  assert.equal((await worker().config.read()).approvalMode, 'auto');
  assert.equal((await worker({ approvalMode: 'unknown' }).config.read()).approvalMode, 'ask');
});

test('simultaneous panel choices get ordered revisions and the last one survives reopening', async () => {
  const state = {};
  const { save } = worker(state);
  const modes = ['ask', 'guide', 'auto', 'browser'];
  const results = await Promise.all(modes.map(save));
  assert.deepEqual(results.map(result => result.approvalRevision), [1, 2, 3, 4]);
  assert.deepEqual(results.map(result => result.approvalMode), modes);
  assert.equal((await worker(state).config.read()).approvalMode, 'browser');
});

test('an invalid selection or storage failure cannot change approval or block a later successful write', async () => {
  const state = { approvalMode: 'guide', approvalRevision: 4 };
  const { local, save } = worker(state);
  assert.throws(() => save('unknown'));
  const write = local.set;
  local.set = async () => { throw Error('Storage failed'); };
  await assert.rejects(save('browser'), /Storage failed/);
  assert.deepEqual(state, { approvalMode: 'guide', approvalRevision: 4 });
  local.set = write;
  await save('ask');
  assert.deepEqual(state, { approvalMode: 'ask', approvalRevision: 5 });
});

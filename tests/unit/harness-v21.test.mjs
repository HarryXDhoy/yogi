import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildActionFingerprint,
  buildDiagnosticRecoveryHint,
  checkDuplicateBeforeExecute,
  evaluateCircuitBreaker,
  evaluateConcurrencyAllowance,
  isRestrictedUrl,
} from '../../extension/background/anti-loop.js';

test('isRestrictedUrl accurately distinguishes internal Chrome/Web Store/PDF tabs from normal websites', () => {
  assert.equal(isRestrictedUrl('chrome://newtab/'), true);
  assert.equal(isRestrictedUrl('chrome://settings/'), true);
  assert.equal(isRestrictedUrl('chrome://extensions/'), true);
  assert.equal(isRestrictedUrl('about:blank'), true);
  assert.equal(isRestrictedUrl('https://chromewebstore.google.com/detail/yogi/klhgppkgfeldolidgodhgfnchoakdbol'), true);
  assert.equal(isRestrictedUrl('https://chrome.google.com/webstore/category/extensions'), true);
  assert.equal(isRestrictedUrl('https://example.com/manual.pdf'), true);

  assert.equal(isRestrictedUrl('https://www.naver.com/'), false);
  assert.equal(isRestrictedUrl('https://www.youtube.com/watch?v=abc'), false);
  assert.equal(isRestrictedUrl('http://127.0.0.1:8080/app/'), false);
});

test('Anti-Loop Strike 1 diagnostic & Strike 2 local duplicate block with high-detail SoM trigger', () => {
  const url = 'https://shop.example/search';
  const clickE12 = { tool: 'click', args: { ref: 'e12', reason: '검색 결과 클릭' } };
  const fp = buildActionFingerprint(url, clickE12);

  // Before any failure: allowed
  assert.equal(checkDuplicateBeforeExecute([], url, clickE12, 'ko').blocked, false);

  // Strike 1: failed once with no_change -> diagnostic hint produced
  const history1 = [{ step: 1, url, tool: 'click', ref: 'e12', refLabel: '검색 결과', fingerprint: fp, outcome: 'no_change', detail: 'click_no_dom_effect' }];
  const hint = buildDiagnosticRecoveryHint(history1, 'ko');
  assert.ok(hint && hint.includes('변화가 없었어요'));

  // Strike 2: identical (url, tool, ref) attempted again -> blocked locally + high-detail SoM forced!
  const dup = checkDuplicateBeforeExecute(history1, url, clickE12, 'ko');
  assert.equal(dup.blocked, true);
  assert.equal(dup.forceHighDetailSom, true);
  assert.match(dup.loopWarning, /반복 방지 차단/);

  // Different ref on same page is NOT blocked
  const clickE15 = { tool: 'click', args: { ref: 'e15', reason: '다른 버튼' } };
  assert.equal(checkDuplicateBeforeExecute(history1, url, clickE15, 'ko').blocked, false);

  // Same ref after navigating to a different URL is NOT blocked
  assert.equal(checkDuplicateBeforeExecute(history1, 'https://shop.example/page2', clickE12, 'ko').blocked, false);
});

test('Global 3-step no-progress circuit breaker pauses cleanly on same URL', () => {
  const url = 'https://example.com/checkout';
  const hist2 = [
    { url, tool: 'click', outcome: 'no_change' },
    { url, tool: 'update_plan', outcome: 'changed' },
    { url, tool: 'click', outcome: 'error' },
  ];
  assert.equal(evaluateCircuitBreaker(hist2, url, 'ko').circuitOpen, false);

  const hist3 = [
    ...hist2,
    { url, tool: 'click', outcome: 'blocked_loop' },
  ];
  const res = evaluateCircuitBreaker(hist3, url, 'ko');
  assert.equal(res.circuitOpen, true);
  assert.match(res.pauseQuestion, /세 번 연속/);
});

test('Concurrency policy enforces 1 active task on Free and up to 4 parallel tasks on Pro', () => {
  const oneRunning = {
    t1: { taskId: 't1', status: 'running', activeTabId: 101 },
  };
  // Free blocks 2nd task on tab 102, allows replacing on same tab 101
  assert.equal(evaluateConcurrencyAllowance({ tasksById: oneRunning, maxConcurrentTasks: 1, targetTabId: 102 }).allowed, false);
  assert.equal(evaluateConcurrencyAllowance({ tasksById: oneRunning, maxConcurrentTasks: 1, targetTabId: 101 }).allowed, true);

  // Pro allows 2nd, 3rd, 4th parallel tasks across separate tabs
  assert.equal(evaluateConcurrencyAllowance({ tasksById: oneRunning, maxConcurrentTasks: 4, targetTabId: 102 }).allowed, true);

  const fourRunning = {
    t1: { taskId: 't1', status: 'running', activeTabId: 101 },
    t2: { taskId: 't2', status: 'running', activeTabId: 102 },
    t3: { taskId: 't3', status: 'running', activeTabId: 103 },
    t4: { taskId: 't4', status: 'running', activeTabId: 104 },
  };
  assert.equal(evaluateConcurrencyAllowance({ tasksById: fourRunning, maxConcurrentTasks: 4, targetTabId: 105 }).allowed, false);
  // Done tasks do not consume concurrency slots
  const threeRunningOneDone = { ...fourRunning, t4: { taskId: 't4', status: 'done', activeTabId: 104 } };
  assert.equal(evaluateConcurrencyAllowance({ tasksById: threeRunningOneDone, maxConcurrentTasks: 4, targetTabId: 105 }).allowed, true);
});

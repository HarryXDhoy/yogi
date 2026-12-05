import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateActionSafety,
  isConsequentialElement,
  isSafeHttpUrl,
  isSensitiveElement,
} from '../../extension/background/safety.js';

const baseObs = {
  elements: [
    { ref: 'e1', role: 'textbox', label: '검색', inputType: 'search' },
    { ref: 'e2', role: 'textbox', label: '비밀번호', inputType: 'password', sensitive: true },
    { ref: 'e3', role: 'textbox', label: '카드번호', inputType: 'text', autocomplete: 'cc-number' },
    { ref: 'e4', role: 'button', label: '결제하기' },
    { ref: 'e5', role: 'button', label: '이메일 전송' },
    { ref: 'e6', role: 'button', label: '계정 영구 삭제' },
    { ref: 'e7', role: 'button', label: '다음 페이지' },
  ],
};

test('blocks auto-filling password, OTP, and credit card inputs', () => {
  assert.equal(isSensitiveElement(baseObs.elements[1]), true);
  assert.equal(isSensitiveElement(baseObs.elements[2]), true);
  assert.equal(isSensitiveElement(baseObs.elements[0]), false);

  const pwRes = evaluateActionSafety({ tool: 'type', args: { ref: 'e2', text: 'secret' } }, baseObs, 'auto', 'ko');
  assert.equal(pwRes.allowed, false);
  assert.equal(pwRes.kind, 'handoff');
  assert.equal(pwRes.reasonCode, 'sensitive_field');

  const cardRes = evaluateActionSafety({ tool: 'type', args: { ref: 'e3', text: '4111' } }, baseObs, 'auto', 'en');
  assert.equal(cardRes.allowed, false);
  assert.equal(cardRes.kind, 'handoff');
});

test('blocks auto-clicking payment, send, and delete controls and asks for OK', () => {
  assert.equal(isConsequentialElement(baseObs.elements[3]), true);
  assert.equal(isConsequentialElement(baseObs.elements[4]), true);
  assert.equal(isConsequentialElement(baseObs.elements[5]), true);
  assert.equal(isConsequentialElement(baseObs.elements[6]), false);

  for (const ref of ['e4', 'e5', 'e6']) {
    const res = evaluateActionSafety({ tool: 'click', args: { ref, reason: '클릭' } }, baseObs, 'auto', 'ko');
    assert.equal(res.allowed, false);
    assert.equal(res.kind, 'approval');
    assert.equal(res.reasonCode, 'consequential_action');
  }
});

test('allows safe search/navigation in auto mode, pauses in ask mode, and rewrites to highlight in guide mode', () => {
  const autoSafe = evaluateActionSafety({ tool: 'click', args: { ref: 'e7', reason: '다음으로 이동' } }, baseObs, 'auto', 'ko');
  assert.equal(autoSafe.allowed, true);

  const askSafe = evaluateActionSafety({ tool: 'click', args: { ref: 'e7', reason: '다음으로 이동' } }, baseObs, 'ask', 'ko');
  assert.equal(askSafe.allowed, false);
  assert.equal(askSafe.kind, 'approval');
  assert.equal(askSafe.reasonCode, 'ask_mode');

  const guideSafe = evaluateActionSafety({ tool: 'click', args: { ref: 'e7', reason: '여기를 눌러 보세요' } }, baseObs, 'guide', 'ko');
  assert.equal(guideSafe.allowed, true);
  assert.equal(guideSafe.rewrittenAction.tool, 'highlight');
  assert.equal(guideSafe.rewrittenAction.args.ref, 'e7');
});

test('rejects non-http(s) navigation URLs like javascript: or chrome://', () => {
  assert.equal(isSafeHttpUrl('https://example.com'), true);
  assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
  assert.equal(isSafeHttpUrl('chrome://settings'), false);

  const navRes = evaluateActionSafety({ tool: 'navigate', args: { url: 'javascript:alert(1)' } }, baseObs, 'auto', 'en');
  assert.equal(navRes.allowed, false);
  assert.equal(navRes.kind, 'handoff');
});

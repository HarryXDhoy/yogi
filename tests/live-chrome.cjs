// Opt-in end-to-end check. Sends real questions using the signed-in local Codex helper.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright-core');

const extension = path.resolve(__dirname, '../extension');
const id = 'pkdhonmhnimkehmfdklgkgjieaeiiolc';
const hostManifest = 'com.yogi.codex.json';
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(read, why, timeout = 85000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const result = await read();
    if (result) return result;
    await pause(100);
  }
  throw Error(why);
}

async function companion(context, page, invoke = true, host = '[data-yogi]') {
  const browser = await context.browser().newBrowserCDPSession();
  const { targetInfos } = await browser.send('Target.getTargets', { filter: [{ type: 'tab' }] });
  const tab = targetInfos.find((t) => t.url === page.url());
  assert.ok(tab);
  await page.bringToFront();
  if (invoke) await browser.send('Extensions.triggerAction', { id, targetId: tab.targetId });
  await page.locator(host).waitFor({ state: 'attached' });

  // The real companion uses a closed shadow tree. Read its controls through DevTools
  // and operate them with Chrome mouse/keyboard input.
  const cdp = await context.newCDPSession(page);
  async function control(selector) {
    const { root } = await cdp.send('DOM.getDocument');
    const { nodeId } = await cdp.send('DOM.querySelector', {
      nodeId: root.nodeId,
      selector: host,
    });
    const { node } = await cdp.send('DOM.describeNode', { nodeId, depth: 1, pierce: true });
    const shadow = await cdp.send('DOM.resolveNode', {
      backendNodeId: node.shadowRoots[0].backendNodeId,
    });
    try {
      const result = await cdp.send('Runtime.callFunctionOn', {
        objectId: shadow.object.objectId,
        returnByValue: true,
        arguments: [{ value: selector }],
        functionDeclaration: function (s) {
          const el = this.querySelector(s);
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return { x:r.x, y:r.y, width:r.width, height:r.height, text:el.value ?? el.textContent,
            visible:el.checkVisibility({checkOpacity:true, checkVisibilityCSS:true}), inert:el.inert,
            transition:getComputedStyle(el).transitionDuration, focused:this.activeElement === el };
        }.toString(),
      });
      return result.result.value;
    } finally {
      await cdp.send('Runtime.releaseObject', { objectId: shadow.object.objectId });
    }
  }
  async function click(selector) {
    const r = await control(selector);
    assert.ok(r?.width && r.height, selector);
    await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
  }
  async function ask(question) {
    if ((await control('.panel'))?.inert) {
      await click('.yogi-logo');
      await waitFor(async () => (await control('.panel')).width > 300, '요기 펼치기', 3000);
      await pause(240);
    }
    await click('.question');
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.insertText(question);
    await page.keyboard.press('Enter');
  }
  async function pointsAt(locator) {
    await waitFor(async () => {
      const tip = await control('[data-yj-tip]'),
        box = await locator.boundingBox();
      if (!tip || !box || !(await control('[data-yj-bubble]'))?.width) return false;
      const dx = Math.min(Math.abs(tip.x - box.x), Math.abs(tip.x - box.x - box.width));
      const dy = Math.min(Math.abs(tip.y - box.y), Math.abs(tip.y - box.y - box.height));
      return (
        Math.min(dx, dy) <= 1 &&
        tip.x >= box.x - 1 &&
        tip.x <= box.x + box.width + 1 &&
        tip.y >= box.y - 1 &&
        tip.y <= box.y + box.height + 1
      );
    }, 'AI 커서가 예상한 요소의 테두리에 도착하지 않았어요.');
  }
  return { control, click, ask, pointsAt };
}

async function checkFirstUse(context, page, skip) {
  await page.goto('https://www.w3.org/WAI/', {waitUntil:'load'});
  const ui = await companion(context, page);
  await waitFor(async () => (await ui.control('.tourCount'))?.text.includes('1 / 3'), '첫 사용 안내 1단계', 6000);
  assert.ok((await ui.control('.tourControls .accountControls')).visible);
  if (skip) {
    await ui.click('.tourSkip');
    assert.equal((await ui.control('.question')).text, '');
  } else {
    await ui.click('.tourNext');
    await ui.click('.approvalToggle');
    await ui.click('[data-approval-mode="guide"]');
    await waitFor(async () => (await ui.control('.approvalLabel')).text === '안내만', '승인 방식 반영', 4000);
    assert.ok((await ui.control('.settings')).visible);
    await ui.click('.tourBack');
    assert.ok((await ui.control('.tourControls .accountControls')).visible);
    await ui.click('.tourNext');
    await ui.click('.tourNext');
    assert.match((await ui.control('.tourCount')).text, /3 \/ 3/);
    await ui.click('.tourExample');
    assert.match((await ui.control('.question')).text, /검색/);
  }
  assert.equal(await ui.control('.firstUse'), null);
  assert.ok((await ui.control('.question')).focused);
  const other = await context.newPage();
  await other.goto('https://webaim.org/resources/contrastchecker/', {waitUntil:'load'});
  const next = await companion(context, other);
  await waitFor(async () => (await next.control('.approvalToggle[data-ready="true"]')) !== null, '다른 탭의 설정 불러오기', 7000);
  assert.equal(await next.control('.firstUse'), null);
  assert.ok((await next.control('.voiceMic')).visible);
  if (!skip) {
    assert.equal((await next.control('.approvalLabel')).text, '안내만');
    assert.ok((await next.control('.attachFile')).visible);
  }
}

async function checkScrolling(context, page) {
  await page.goto('https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/examples/disclosure-faq/');
  let ui = await companion(context, page);
  async function command(text, feedback) {
    await ui.ask(text);
    await waitFor(async () => (await ui.control('.status'))?.text.includes(feedback), text, 5000);
  }
  const y = () => page.evaluate(() => scrollY);
  await command('한 화면 아래로 스크롤해줘', '아래로 스크롤했어요');
  assert((await y()) > 300);
  await command('페이지 맨 아래로 내려줘', '아래로 스크롤했어요');
  assert(
    await page.evaluate(
      () => Math.abs(document.scrollingElement.scrollHeight - innerHeight - scrollY) <= 2,
    ),
  );
  await command('맨 위로 올려줘', '위로 스크롤했어요');
  assert.equal(await y(), 0);
  const faq = page.getByRole('button', { name: 'Is there free parking on holidays?' });
  assert((await faq.boundingBox()).y >= (await page.evaluate(() => innerHeight)));
  await ui.ask('아래에 있는 “Is there free parking on holidays?” 버튼을 찾아줘');
  await ui.pointsAt(faq);
  assert((await y()) > 0);
  assert.equal(await faq.getAttribute('aria-expanded'), 'false');
  await faq.click();
  assert.equal(await faq.getAttribute('aria-expanded'), 'true');
  await command('맨 위로 올려줘', '위로 스크롤했어요');
  await ui.ask('스크롤해서 공휴일에도 무료 주차가 가능한지 알려주는 질문을 찾아줘');
  await ui.pointsAt(faq);
  assert((await y()) > 0);
  console.log('W3C 페이지 위·아래 이동, 이름·한국어 설명으로 화면 밖 버튼 검색, 직접 클릭 통과');

  await page.setViewportSize({ width: 1400, height: 800 });
  await page.goto('https://www.w3.org/TR/WCAG22/');
  const toc = page.locator('#toc');
  await page.waitForFunction(() => {
    const n = document.querySelector('#toc');
    return n && n.scrollHeight > n.clientHeight + 100;
  });
  ui = await companion(context, page);
  const before = await y();
  await command('목차 안에서 한 화면 내려줘', '아래로 스크롤했어요');
  assert(await toc.evaluate((el) => el.scrollTop > 300));
  assert.equal(await y(), before);
  const references = toc.getByRole('link', { name: /informative references/i }).last();
  const name = (await references.innerText()).trim().replace(/\s+/gu, ' ');
  await ui.ask('목차 안에서 “' + name + '” 링크를 찾아줘');
  await ui.pointsAt(references);
  assert.equal(await y(), before);
  await ui.ask('페이지 전체를 맨 아래로 내려줘');
  await waitFor(async () => (await y()) > before + 4, '휠 중단 전 스크롤이 시작되지 않았어요', 5000);
  await page.mouse.move(1000, 240);
  await page.mouse.wheel(0, -180);
  await waitFor(
    async () => (await ui.control('.status'))?.text.includes('멈췄어요'),
    '휠로 중단되지 않았어요',
    3000,
  );
  const restart = await y();
  await ui.ask('페이지 전체를 맨 아래로 내려줘');
  await waitFor(async () => (await y()) > restart + 4, '페이지가 움직이지 않았어요', 5000);
  await page.keyboard.press('Escape');
  assert((await ui.control('.panel')).inert);
  await waitFor(async () => (await ui.control('.yogi-logo')).visible, '스크롤 중지 후 최소화 로고 표시', 2000);
  await pause(100);
  const stopped = await y();
  await pause(300);
  assert.equal(await y(), stopped);
  assert(await page.evaluate(() => scrollY < document.scrollingElement.scrollHeight - innerHeight - 5));
  console.log('WCAG 목차 이동과 링크 찾기, 휠·Esc로 이동 중단 통과');
}

async function checkEditingKeys(context, page) {
  await page.goto('https://www.desmos.com/calculator?lang=ko');
  const equation = page.locator('[class*="mq-editable-field"]').first();
  await equation.click();
  await page.keyboard.type('x+9');
  const expressions = () => page.evaluate(() => Calc.getExpressions().map(item => item.latex));
  const before = await expressions();
  assert(before.includes('x+9'));
  const ui = await companion(context, page);
  const value = async () => (await ui.control('.question')).text;
  await ui.click('.question');
  await page.keyboard.insertText('요기야');
  await page.keyboard.press('Backspace');
  assert.equal(await value(), '요기', '요기 질문칸에서 마지막 글자가 지워져야 해요.');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Delete');
  assert.equal(await value(), '요');
  await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('Backspace');
  assert.equal(await value(), '');
  // Drive Chrome's IME composition updates, including removing the last jamo
  // before commit. The operating system's choice of IME is outside this test.
  const cdp = await context.newCDPSession(page);
  for (const text of ['ㅇ', '이', 'ㅇ', '']) {
    await cdp.send('Input.imeSetComposition', {text, selectionStart:text.length, selectionEnd:text.length});
    assert.equal(await value(), text);
    assert((await ui.control('.question')).focused);
  }
  assert.deepEqual(await expressions(), before);
  await page.keyboard.insertText('이 질문은 아직 작성 중');
  await page.keyboard.press('Escape');
  await waitFor(async () => (await ui.control('.yogi-logo')).visible, 'Esc로 최소화');
  await page.keyboard.press('Escape');
  assert((await ui.control('.panel')).inert, 'Esc를 다시 눌러도 접힌 로고가 남아야 해요.');
  await page.keyboard.press('Enter');
  await waitFor(async () => (await ui.control('.question')).focused, '로고에서 질문칸으로 복귀');
  assert.equal(await value(), '이 질문은 아직 작성 중');
  await equation.click();
  await page.keyboard.press('End');
  await page.keyboard.press('Backspace');
  assert.notDeepEqual(await expressions(), before);
  console.log('Desmos 질문칸 한글 삭제·선택 삭제·IME 조합, 원래 수식 보존과 수식 편집 복귀 통과');

  await page.goto('https://www.wikipedia.org/');
  const wiki = await companion(context, page);
  await wiki.click('.question');
  await page.keyboard.type('abc');
  await page.keyboard.press('Backspace');
  assert.equal((await wiki.control('.question')).text, 'ab');
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText('한 화면 아래로 스크롤해줘');
  await page.keyboard.press('Enter');
  await waitFor(async () => (await wiki.control('.question')).text === '', '편집한 질문을 Enter로 보내기', 4000);
  assert.equal(await page.locator('#searchInput').inputValue(), '');
  console.log('위키백과 질문칸 Backspace·전체 선택·Enter 전송 통과');
}

async function checkLogo(context, page) {
  await page.goto('https://www.desmos.com/calculator');
  const calculator = await companion(context, page);
  const expanded = await calculator.control('.panel');
  const logo = await calculator.control('.yogi-logo');
  async function moving() {
    const p = await calculator.control('.panel');
    return p.visible && p.width > logo.width + 2 && p.width < expanded.width - 2 && p.x > expanded.x && p.x < logo.x;
  }
  await page.keyboard.press('Escape');
  await waitFor(moving, 'Esc로 접히는 중간 프레임', 1600);
  await waitFor(async () => !(await calculator.control('.panel')).visible, '계산기에서 패널 접기');
  const folded = await calculator.control('.panel');
  for (const edge of ['x','y','width','height']) assert(Math.abs(folded[edge] - logo[edge]) < 1, edge);
  assert((await calculator.control('.yogi-logo')).visible);
  assert(!(await calculator.control('[data-yj-cursor] svg')).visible, '접힌 로고 옆에 대기 중인 요기 커서가 남았어요.');
  await calculator.click('.yogi-logo');
  await waitFor(moving, '로고에서 펼쳐지는 중간 프레임', 1600);
  await waitFor(async () => (await calculator.control('[data-yj-cursor] svg')).visible &&
    !(await calculator.control('.yogi-logo')).visible, '펼친 뒤 요기 복원');
  await page.goto('https://www.wikipedia.org/');
  let ui = await companion(context, page);
  const original = await ui.control('.panel');
  const search = page.locator('#searchInput');
  await ui.click('.question');
  await page.keyboard.insertText('아직 보내지 않은 질문');
  await search.click();
  await page.keyboard.insertText('고래');
  assert.equal(await search.inputValue(), '고래');
  await waitFor(async () => !(await ui.control('.panel')).visible, '본문 클릭 후 패널 접기');
  const small = await ui.control('.yogi-logo');
  assert.equal(small.width, 44);
  assert(small.x > original.x && small.y > original.y && small.visible);
  await ui.click('.yogi-logo');
  await waitFor(async () => Math.abs((await ui.control('.panel')).width - original.width) < 0.3, '원래 크기로 복원');
  assert.equal((await ui.control('.question')).text, '아직 보내지 않은 질문');
  await ui.ask('고래를 검색하려면 검색어를 어느 칸에 입력하면 돼?');
  await page.keyboard.press('Escape');
  assert((await ui.control('.panel')).inert);
  await waitFor(async () => (await ui.control('[data-yj-bubble]')).width > 0, '최소화하는 동안 질문 답변 유지');
  assert((await ui.control('.panel')).inert);
  await ui.click('.yogi-logo');
  await ui.pointsAt(search);
  const guide = (await ui.control('[data-yj-bubble]')).text;
  await search.click();
  assert(!(await ui.control('.panel')).inert, '가리킨 입력칸을 쓸 때는 안내가 이어져야 해요.');
  await page.mouse.click(10, 20);
  await waitFor(async () => !(await ui.control('.panel')).visible, '안내 중 접기');
  assert(!(await ui.control('[data-yj-cursor] svg')).visible);
  assert(!(await ui.control('[data-yj-bubble]')).visible);
  await ui.click('.yogi-logo');
  await ui.pointsAt(search);
  assert((await ui.control('[data-yj-bubble]')).visible);
  assert.equal((await ui.control('[data-yj-bubble]')).text, guide);
  await page.emulateMedia({reducedMotion:'reduce'});
  await ui.click('.minimize');
  assert.equal((await ui.control('.panel')).transition, '0s');
  assert((await ui.control('.yogi-logo')).focused);
  await page.keyboard.press('Enter');
  assert(!(await ui.control('.panel')).inert);
  await ui.click('.approvalToggle');
  await page.keyboard.press('Escape');
  assert((await ui.control('.panel')).inert, '메뉴가 열려 있어도 Esc 한 번에 패널이 접혀야 해요.');
  await ui.click('.yogi-logo');
  await ui.pointsAt(search);
  assert.equal((await ui.control('[data-yj-bubble]')).text, guide);
  await ui.click('.close');
  await page.locator('[data-yogi]').waitFor({state:'detached'});
  console.log('정식 Chrome · 바깥 클릭과 페이지 입력, 미전송 질문과 실제 모델 안내 복원, 동작 줄이기·키보드·Esc 통과');
  await page.reload();
  ui = await companion(context, page, false, '[data-yogi-standby]');
  assert.equal(await page.locator('[data-yogi]').count(), 0);
  await ui.click('.yogi-logo');
  await page.locator('[data-yogi]').waitFor({state:'attached'});
  assert.equal(await page.locator('[data-yogi-standby]').count(), 0);
  console.log('같은 사이트 새로고침 후 툴바 없이 로고 클릭으로 시작 통과');
  await page.goto('https://example.org/');
  await pause(400);
  assert.equal(await page.locator('[data-yogi-standby]').count(), 0);
  console.log('기본 설정에서 허용하지 않은 다른 사이트에 자동 표시하지 않음');
  if (!process.argv.includes('--logo-access')) return;
  const settings = await context.newPage();
  await settings.goto('chrome-extension://' + id + '/settings.html');
  const checkbox = settings.locator('#logo-everywhere');
  assert(!await checkbox.isChecked());
  await checkbox.check();
  console.log('Chrome 테스트 프로필에서 모든 사이트 접근 요청');
  await waitFor(() => settings.evaluate(async () =>
    !!(await chrome.storage.local.get('logoEverywhere')).logoEverywhere &&
    await chrome.permissions.contains({origins:['http://*/*','https://*/*']})), '사이트 접근 승인', 25000);
  await page.bringToFront();
  await page.goto('https://www.python.org/');
  ui = await companion(context, page, false, '[data-yogi-standby]');
  assert.equal(await page.locator('[data-yogi]').count(), 0);
  await ui.click('.yogi-logo');
  await page.locator('[data-yogi]').waitFor({state:'attached'});
  const another = await context.newPage();
  await another.goto('https://example.org/');
  await another.locator('[data-yogi-standby]').waitFor({state:'attached'});
  await settings.bringToFront();
  await checkbox.uncheck();
  await another.locator('[data-yogi-standby]').waitFor({state:'detached'});
  console.log('다른 도메인·새 탭에 자동 로고 표시, 클릭해 열기, 설정 해제 후 정리 통과');
}

async function checkNewTabs(context, page) {
  const permissionURL = 'chrome-extension://' + id + '/handoff-access.html?';
  const permissionOnly = process.argv.includes('--permission-prompt-only');
  const wikiURL = 'https://www.wikipedia.org/';
  const question = '위키백과를 열고 고래를 검색하려면 어느 칸을 눌러야 하는지 알려줘';
  await page.goto('https://example.org/');
  let ui = await companion(context, page);

  // Chrome reports both the helper window and the new tab as pages. A newly
  // created tab may also pass through about:blank before its real navigation.
  async function destination(source, panel, instruction, matches, options = {}) {
    const before = new Set(context.pages()), notified = new Set();
    await panel.ask(instruction);
    let deadline = Date.now() + (options.modelChoice ? 85000 : 20000);
    while (Date.now() < deadline) {
      const pages = context.pages();
      for (const popup of pages.filter(p => p.url().startsWith(permissionURL))) {
        if (notified.has(popup) || !await popup.locator('#allow').isVisible().catch(() => false)) continue;
        const prompt = await popup.locator('#status').innerText({timeout:2000}).catch(() => '');
        if (!prompt) continue;
        notified.add(popup);
        if (options.checkFirstPrompt) {
          assert(prompt.includes('www.wikipedia.org'), prompt);
          for (const target of pages.filter(p => matches(new URL(p.url()))))
            assert.equal(await target.locator('[data-yogi]').count(), 0, '권한을 받기 전에 요기가 목적지에 표시됐어요.');
          console.log('위키백과 접근 권한과 허용 전 대기를 확인했습니다. Chrome 승인과 그 이후 동작은 이번 검사에서 생략합니다.');
          return null;
        }
        deadline = Date.now() + 120000;
        console.log(prompt + ' 테스트 창에서 ‘허용하고 계속’을 누른 뒤 Chrome의 기본 권한 창에서 허용해 주세요. 이 단계의 제한 시간은 2분입니다.');
      }
      const found = pages.find(p => (!before.has(p) || p === options.existing) && matches(new URL(p.url())));
      if (found && await found.evaluate(() => document.visibilityState === 'visible').catch(() => false) &&
          (found.url().startsWith('chrome://') || await found.locator('[data-yogi]').count())) {
        assert(!options.checkFirstPrompt, '새 사이트 접근 권한을 확인하기 전에 작업이 시작됐어요.');
        return found;
      }
      await pause(120);
    }
    const status = await panel.control('.status').catch(() => null);
    throw Error('제한 시간 안에 목적지로 이동하지 못했어요. ' + instruction + (status?.text ? ' · ' + status.text : ''));
  }
  const blank = await destination(page, ui, '새 탭 열어줘', url =>
    ['chrome://newtab/', 'chrome://new-tab-page/'].includes(url.href));
  await blank.close();
  console.log('Chrome 새 탭 열기 통과');

  ui = await companion(context, page);
  assert(!context.pages().some(p => p.url() === wikiURL));
  const isWiki = url => url.href === wikiURL;
  const wiki = await destination(page, ui, question, isWiki, {checkFirstPrompt:permissionOnly});
  if (!wiki) return;
  await wiki.locator('#searchInput').waitFor();
  ui = await companion(context, wiki, false);
  await ui.pointsAt(wiki.locator('#searchInput'));
  assert.equal((await ui.control('.question')).text, '', '탭을 옮겨도 전송한 질문이 입력칸에 다시 표시되지 않아야 해요.');
  console.log('새 위키백과 탭에 자동으로 요기 표시, 실제 모델로 검색칸 안내 통과');

  ui = await companion(context, page);
  const count = context.pages().length;
  assert.equal(await destination(page, ui, '위키백과 열어줘', isWiki, {existing:wiki}), wiki);
  assert.equal(context.pages().length, count);
  ui = await companion(context, wiki, false);
  await waitFor(async () => (await ui.control('.status'))?.text.includes('이동했어요'), '열기 완료', 5000);
  console.log('열려 있는 사이트 재사용, 중복 생성 방지 통과');

  await wiki.reload();
  assert.equal(await wiki.locator('[data-yogi]').count(), 0);
  ui = await companion(context, page);
  assert.equal(await destination(page, ui, question, isWiki, {existing:wiki}), wiki);
  ui = await companion(context, wiki, false);
  await ui.pointsAt(wiki.locator('#searchInput'));
  assert.equal(context.pages().length, count);
  console.log('이미 허용한 사이트에서 새로고침한 뒤 툴바 조작 없이 안내 재개 통과');

  await destination(wiki, ui, 'https://www.python.org/ 열어줘', url => url.hostname === 'www.python.org');
  console.log('목록에 없는 주소로 Python 공식 사이트 열기 통과');

  ui = await companion(context, page);
  const link = page.getByRole('link').first();
  const label = (await link.innerText()).trim();
  const expectedLink = new URL(await link.evaluate(a => a.href));
  const normalizeHost = url => url.hostname.replace(/^www\./, '');
  const followed = context.waitForEvent('request', {
    predicate:r => r.isNavigationRequest() && r.url() === expectedLink.href, timeout:120000,
  });
  await Promise.all([followed, destination(page, ui, label + ' 링크를 새 탭으로 열어줘',
    url => url.protocol === expectedLink.protocol && normalizeHost(url) === normalizeHost(expectedLink))]);
  console.log('현재 화면의 실제 링크를 새 탭에서 열기 통과');

  ui = await companion(context, page);
  await destination(page, ui, '문장을 외국어로 번역할 수 있는 도구를 찾아 열어줘',
    url => url.hostname === 'translate.google.com', {modelChoice:true});
  console.log('실제 모델이 이름 없는 번역 요청에 Google 번역을 선택해 새 탭 열기 통과');
}

// A deterministic provider in an isolated Chrome profile lets us inspect exactly
// which earlier turns the panel shares. It never uses a real account or API key.
async function checkChatHistory(context,page,worker) {
  const previous='지난주에 질문한 페이지 제목은?';
  await worker.evaluate(async previous => {
    const owner='isolated-chat-test', old=crypto.randomUUID();
    const resetsAt=new Date(Date.now()+86400000).toISOString();
    const status=async()=>({state:'free',usage:{used:0,limit:10,resetsAt},defaultModel:'chat-test'});
    globalThis.chatRequests=[];
    globalThis.YogiAccount={...YogiAccount, userId:async()=>owner, accountKey:async()=>'test-session',status,
      model:async payload=>{
        chatRequests.push({goal:payload.goal,conversation:payload.conversation || []});
        const value=payload.observation.find(line=>line.includes('Example Domain')) || payload.observation[0];
        const reply={observationId:payload.observationId,targetId:'',action:'done',
          guide:'페이지 제목은 Example Domain이에요.',reason:'페이지에 표시된 제목이에요.',value};
        return {reply:YogiAgentModel.parse(JSON.stringify(reply),payload),model:'chat-test',usedImage:false};
      }};
    await chrome.storage.local.set({['yogiConversations/'+owner]:[
      {id:old,at:Date.now()-86400000,question:previous,replies:[],outcome:'완료 · 이전 제목은 요기였어요.'}
    ]});
    await YogiMembership.read();
  },previous);
  await page.route('https://example.org/',route=>route.fulfill({contentType:'text/html',body:
    '<!doctype html><html lang="en"><title>Example Domain</title><main><h1>Example Domain</h1><p>This is a page for the conversation test.</p><button aria-expanded="false">Details</button></main></html>'}));
  await page.goto('https://example.org/',{waitUntil:'domcontentloaded'});
  let ui=await companion(context,page);
  await waitFor(async()=>(await ui.control('.recentChats .chatRow span'))?.text.includes(previous),'기존 질문 복원',7000);
  await ui.click('.chatHistory');
  await ui.click('.allChats .chatRow');
  await waitFor(async()=>(await ui.control('.chatLog'))?.text.includes('이전 제목은 요기였어요.'),'이전 대화 읽기',5000);
  assert.equal(await worker.evaluate(()=>chatRequests.length),0);
  await ui.ask('지금 이 페이지의 제목은 뭐야?');
  await waitFor(async()=>(await ui.control('.chatAssistant:last-child'))?.text.includes('Example Domain'),'후속 질문 답변',12000);
  const first=await worker.evaluate(()=>chatRequests[0]);
  assert.equal(first.conversation.length,1);
  assert.equal(first.conversation[0].question,previous);
  assert.match(first.conversation[0].answer,/이전 제목은 요기/);
  await ui.click('.chatNew');
  assert.equal((await ui.control('.chatLog')).text,'');
  await ui.ask('새로운 대화에서 제목 알려줘');
  await waitFor(async()=>(await ui.control('.chatAssistant:last-child'))?.text.includes('Example Domain'),'새 대화 답변',12000);
  assert.deepEqual(await worker.evaluate(()=>chatRequests.at(-1).conversation),[]);
  await page.reload();
  ui=await companion(context,page);
  await waitFor(async()=>(await ui.control('.recentChats .chatRow:nth-child(2) span'))?.text.includes(previous),'페이지 재진입 후 대화 목록',7000);
  await ui.click('.chatHistory');
  await ui.click('.allChats :nth-child(2 of .chatRow)');
  await waitFor(async()=>(await ui.control('.chatLog'))?.text.includes('지금 이 페이지의 제목은 뭐야?'),'저장한 후속 질문',5000);
  assert.equal(await worker.evaluate(()=>chatRequests.length),2);
  console.log('실제 Chrome에서 예전 대화, 후속 질문, 빈 새 대화, 새로고침 복원 통과 (테스트 모델)');
}

async function run() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'yogi-live-'));
  let context;
  try {
    // Windows resolves native hosts via the user registry. Other platforms put a
    // user-level manifest under Chrome's data directory, which this profile isolates.
    if (process.platform !== 'win32') {
      const data =
        process.platform === 'darwin'
          ? path.join(os.homedir(), 'Library/Application Support/Google/Chrome')
          : path.join(
              process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'),
              'google-chrome',
            );
      const registered = path.join(data, 'NativeMessagingHosts', hostManifest);
      if (fs.existsSync(registered)) {
        const dest = path.join(profile, 'NativeMessagingHosts');
        fs.mkdirSync(dest);
        fs.copyFileSync(registered, path.join(dest, hostManifest));
      }
    }
    const onboarding = process.argv.includes('--onboarding') || process.argv.includes('--onboarding-skip');
    const launchOptions = {
      channel: 'chrome',
      headless: onboarding || process.argv.includes('--chat-history'),
      viewport: { width: 1220, height: 850 },
      ignoreDefaultArgs: ['--disable-extensions'],
      args: ['--enable-unsafe-extension-debugging', '--no-first-run', '--no-default-browser-check'],
    };
    context = await chromium.launchPersistentContext(profile, launchOptions);
    const cdp = await context.browser().newBrowserCDPSession();
    console.log((await cdp.send('Browser.getVersion')).product);
    let build = extension;
    if (process.argv.includes('--pregranted-logo')) {
      // Only the test profile gets an install-time grant to exercise Chrome's
      // already-authorized path without a human accepting the native OS popup.
      build = path.join(profile,'granted-test-build');
      fs.cpSync(extension,build,{recursive:true});
      const manifestPath = path.join(build,'manifest.json');
      const manifest = JSON.parse(fs.readFileSync(manifestPath));
      manifest.host_permissions = ['http://*/*','https://*/*'];
      fs.writeFileSync(manifestPath,JSON.stringify(manifest));
    }
    assert.equal((await cdp.send('Extensions.loadUnpacked', { path: build })).id, id);
    const page = context.pages()[0];
    if (onboarding) {
      await checkFirstUse(context,page,process.argv.includes('--onboarding-skip'));
      await context.close();
      context = await chromium.launchPersistentContext(profile, launchOptions);
      const restarted = await context.browser().newBrowserCDPSession();
      await restarted.send('Extensions.loadUnpacked', {path:build});
      const reopened = await context.newPage();
      await reopened.goto('https://www.w3.org/WAI/', {waitUntil:'load'});
      const reopenedPanel = await companion(context,reopened);
      await waitFor(async () => !!await reopenedPanel.control('.approvalToggle[data-ready="true"]'), 'Chrome 재실행 후 설정 불러오기', 7000);
      assert.equal(await reopenedPanel.control('.firstUse'),null);
      console.log('처음 안내, 다른 탭, Chrome 재실행 검증 통과');
      return;
    }
    // These scenarios exercise the regular workspace of a returning user.
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    await worker.evaluate(() => chrome.storage.local.set({firstUseShown:true}));
    if (process.argv.includes('--chat-history')) return await checkChatHistory(context,page,worker);
    if (process.argv.includes('--editing-keys')) return await checkEditingKeys(context, page);
    if (process.argv.includes('--logo')) return await checkLogo(context, page);
    if (process.argv.includes('--new-tabs')) return await checkNewTabs(context, page);
    await checkScrolling(context, page);
    if (process.argv.includes('--scroll')) return;
    await page.setViewportSize({ width: 1220, height: 850 });
    await page.goto('https://www.desmos.com/calculator?lang=ko');
    const equation = page.locator('[class*="mq-editable-field"]').first();
    await equation.waitFor();
    let ui = await companion(context, page);
    assert.equal(await ui.control('.practice'), null);
    await ui.ask('y=ax² 그래프를 그리고 a 슬라이더를 조절해 아래로 열리게 하고 싶어. 어디서 시작해?');
    assert.equal((await ui.control('.question')).text, '', '질문을 보내면 입력칸이 즉시 비워져야 해요.');
    await ui.pointsAt(equation);
    await equation.click();
    await page.keyboard.type('y=ax^2', { delay: 100 });
    const add = page.locator('.dcg-create-sliders button').first();
    await add.waitFor();
    await ui.pointsAt(add);
    await add.click();
    const slider = page.getByRole('slider').first();
    await slider.waitFor();
    await ui.pointsAt(slider);
    await slider.focus();
    for (let i = 0; i < 30 && Number(await slider.getAttribute('aria-valuenow')) >= 0; i++)
      await page.keyboard.press('ArrowLeft');
    assert.ok(Number(await slider.getAttribute('aria-valuenow')) < 0);
    console.log('Desmos 수식칸, 새 버튼, 슬라이더 안내와 음수 조정 통과');

    await page.goto('https://www.wikipedia.org/');
    ui = await companion(context, page);
    await ui.ask('고래를 검색하려면 검색어를 어느 칸에 입력하면 돼?');
    const search = page.locator('#searchInput');
    await ui.pointsAt(search);
    await search.click();
    await page.keyboard.insertText('고래');
    assert.equal(await search.inputValue(), '고래');
    console.log('위키백과 검색칸 안내와 사용자 입력 통과');

    await page.goto('https://colab.research.google.com/notebooks/intro.ipynb');
    const cell = page.locator('.cell.code .editor').first();
    await cell.scrollIntoViewIfNeeded();
    await cell.click({ position: { x: 102, y: 13 } });
    const code = cell.locator('.view-lines');
    await code.waitFor();
    const before = await code.innerText();
    ui = await companion(context, page);
    await ui.ask('이 셀에 1부터 3까지 출력하는 파이썬 for문을 써줘');
    const draft = await waitFor(async () => {
      const box = await ui.control('.draft');
      return box?.width && box.text;
    }, '코드 초안을 받지 못했어요.');
    assert.match(draft, /\bfor\b/);
    assert.match(draft, /\bprint\(/);
    await ui.click('.writeApply');
    await waitFor(async () => {
      const text = await code.innerText();
      return (
        text !== before &&
        text.includes('print(') &&
        (await ui.control('.status'))?.text.includes('입력했어요')
      );
    }, '승인한 초안이 코드 셀에 입력되지 않았어요.');
    console.log('Colab 실제 모델 초안과 승인 후 셀 입력 통과');
  } finally {
    await context?.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
}
run().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});

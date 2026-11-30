(() => {
  const uiText = globalThis.YogiI18n?.message || String.raw;
  if (globalThis.YogiFirstUse) return;

  const steps = [
    ["요기 열고 로그인하기", "사용할 웹페이지에서 Chrome의 확장 프로그램 메뉴(퍼즐 아이콘)를 열고 요기를 선택하세요. 핀으로 고정하면 다음부터 한 번에 열 수 있어요."],
    ["누가 조작할지 정하기", "‘안전한 조작 자동’을 고르면 요기가 작업하고, 내가 다른 탭을 봐도 이어가요. 직접 클릭하고 싶으면 ‘안내만’을 고르세요."],
    ["첫 부탁 적어보기", "보내기를 누르면 요기 서버와 OpenAI가 질문, 화면의 버튼·문구와 최근 작업 내용을 읽고 다음 행동을 정해요. 작업 중에는 멈추기를 누를 수 있어요."],
  ];
  const example = "이 페이지에서 검색하려면 어디를 눌러야 해?";

  function show({panel, question, closeMenus}) {
    const tour = document.createElement('section');
    tour.className = 'firstUse';
    tour.setAttribute('aria-label', uiText`처음 사용 안내`);
    tour.innerHTML = `
      <div class="tourTop"><span class="tourCount"></span><button type="button" class="tourSkip">건너뛰기</button></div>
      <h2 class="tourTitle" tabindex="-1" aria-describedby="yj-tour-count"></h2>
      <p class="tourBody"></p>
      <div class="tourControls"></div>
      <button type="button" class="tourExample" hidden>예문 넣기</button>
      <div class="tourNav"><button type="button" class="tourBack">이전</button><button type="button" class="tourNext">다음</button></div>`;
    globalThis.YogiI18n?.bindMarkup(tour);
    const translate = value => globalThis.YogiI18n?.text(value) ?? value;
    const find = name => tour.querySelector('.tour' + name);
    const title = find('Title'), count = find('Count'), controls = find('Controls');
    count.id = 'yj-tour-count';
    panel.querySelector('header').after(tour);
    panel.classList.add('tourOpen');
    let index = 0;
    const positions = new Map();

    // Keep the same account and approval controls, including pending
    // sign-in handlers and their current settings, throughout the walkthrough.
    function restore() {
      closeMenus();
      for (const [node, position] of positions) position.replaceWith(node);
      positions.clear();
    }
    function render() {
      restore();
      count.textContent = uiText`처음 사용 안내 · ${index + 1} / ${steps.length}`;
      [title.textContent, find('Body').textContent] = steps[index].map(translate);
      const selectors = index === 0 ? ['.accountControls'] :
        index === 1 ? ['.foot', '.approvalMenu', '.approvalNotice'] : [];
      for (const selector of selectors) {
        const node = panel.querySelector(selector);
        const position = document.createComment('요기 설정 위치');
        node.before(position);
        positions.set(node, position);
        controls.append(node);
      }
      find('Back').hidden = index === 0;
      find('Example').hidden = index !== steps.length - 1;
      if (index === steps.length - 1) find('Example').textContent = uiText`예문 넣기 · ${translate(example)}`;
      find('Next').textContent = index === steps.length - 1 ? uiText`시작하기` : uiText`다음`;
      title.focus({preventScroll:true});
    }
    const endLanguageUpdates = globalThis.YogiI18n?.onChange(render);
    function finish(focus = true) {
      if (!tour.isConnected) return;
      restore();
      panel.classList.remove('tourOpen');
      endLanguageUpdates?.();
      tour.remove();
      if (focus) question.focus({preventScroll:true});
    }
    tour.addEventListener('click', e => {
      if (!e.isTrusted) return;
      if (e.target === find('Skip')) finish();
      else if (e.target === find('Back') && index > 0) { index--; render(); }
      else if (e.target === find('Next')) {
        if (index === steps.length - 1) finish();
        else { index++; render(); }
      } else if (e.target === find('Example') && index === steps.length - 1) {
        if (!question.value) question.value = translate(example);
        finish();
      }
    });
    render();
    return {finish};
  }
  globalThis.YogiFirstUse = Object.freeze({show});
})();

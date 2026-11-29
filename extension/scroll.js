// Runs in the active document's isolated world.
(() => {
  if (globalThis.YogiScroll) return;
  const elements = globalThis.YogiElements;
  if (!elements) return;
  const parent = (el) => el.assignedSlot || el.parentElement || el.getRootNode().host;
  const tidy = (text) => text.normalize('NFKC').trim().toLowerCase();
  const compact = (text) => tidy(text).replace(/\s+/gu, '');
  const moveWords =
    /사이드바|줄수있어|꼭대기|내려가|사이트|스스로|스크롤|아래쪽|여기서|오른쪽|올라가|요기야|주세요|주실래|천천히|페이지|편집기|해줄래|가장|까지|내려|내리|맨끝|메뉴|목록|목차|문서|바닥|본문|살짝|상단|시켜|아래|에서|영역|올려|올리|왼쪽|요기|위쪽|으로|이동|전체|정도|제일|조금|주라|줄래|지금|직접|처음|패널|하단|현재|화면|1|2|가|끝|더|두|로|를|만|맨|밑|번|봐|안|요|웹|위|을|의|이|좀|줘|쭉|칸|탭|하|한|해/gu;
  function parse(question) {
    const q = tidy(question)
      .replace(/[.!?。？！]+$/u, '')
      .trim();
    const nav = q.replace(/["'“‘`「][^"'”’`」]+["'”’`」]/gu, ' ');
    const k = compact(nav);
    const stay =
      /스크롤(?:은|을|은아예)?(?:없이|금지|하지|하진|하지는|말고)|(?:내리|올리|움직이)지(?:말|마|않)|(?:지금|현재)?보이는(?:화면|내용|영역)(?:안|에서)?만|현재화면에서만/.test(
        k,
      ) ||
      /\b(?:without scrolling|no scrolling|do not scroll|don['’]t scroll|visible (?:controls|elements) only)\b/i.test(
        nav,
      );
    const top =
      /(?:맨|제일|가장)(?:위|상단|처음)|꼭대기|(?:문서|페이지|목록|화면)(?:의)?(?:처음|상단)|^상단/.test(
        k,
      ) || /\b(?:top|beginning)\b/.test(nav);
    const bottom =
      /(?:맨|제일|가장)(?:밑|아래|하단|끝)|끝까지|바닥|(?:문서|페이지|목록|화면)(?:의)?(?:끝|하단)|^하단/.test(
        k,
      ) || /\b(?:bottom|end|footer)\b/.test(nav);
    const up = top || /올려|올리|올라가|위(?:쪽)?로|위쪽/.test(k) || /\bup\b/.test(nav);
    const down = bottom || /내려|내리|아래|밑으로/.test(k) || /\bdown\b/.test(nav);
    const explicit = /스크롤|올려|올리|올라가|내려|내리/.test(k) || /\bscroll\b/.test(nav);
    const english =
      /^(?:please )?(?:scroll|go|move)(?: (?:the |this )?(?:page|sidebar|list|panel))?(?: (?:a (?:little|bit)|one page|down|up|to|the|top|bottom|end|beginning|please))*$/u.test(
        nav,
      );
    const direct =
      q === nav &&
      (k.replace(moveWords, '') === '' || english) &&
      (explicit || top || bottom || up || down);
    const scope = /(?:목차|table of contents)/i.test(nav)
      ? 'toc'
      : /사이드바|옆\s*메뉴|\bsidebar\b/i.test(nav)
        ? 'sidebar'
        : /(?:목록|패널|편집기|영역)\s*(?:안|에서|만|을|를|맨|위|아래)|\b(?:panel|list)\b/i.test(nav)
          ? 'pane'
          : /(?:페이지|문서|탭|화면)\s*(?:전체|를|을|맨|끝)|\bthe page\b/i.test(nav)
            ? 'page'
            : '';
    const search =
      !direct &&
      (/찾아|찾고|찾을|어디|가리켜|보여\s*줘|\b(?:find|locate|where|show me)\b/iu.test(nav) ||
        (explicit && /버튼|링크|입력칸|button|link|field/iu.test(nav)));
    return {
      stay,
      direct: !stay && direct,
      search: !stay && search,
      scope,
      sign: up && !down ? -1 : 1,
      edge: top || bottom,
      located: up || down || explicit,
      small: /조금|살짝|a little|a bit/.test(q),
      pages: /(?:두|2)(?:화면|페이지|번|칸)/.test(k) ? 2 : 1,
    };
  }

  function scrollable(el) {
    return (
      el.clientHeight > 0 &&
      el.scrollHeight - el.clientHeight > 2 &&
      (el === document.scrollingElement ||
        /^(auto|scroll|overlay)$/.test(getComputedStyle(el).overflowY))
    );
  }
  function nearest(el) {
    for (let node = el; node instanceof Element; node = parent(node))
      if (scrollable(node) && (node === document.scrollingElement || elements.visible(node)))
        return node;
    return null;
  }
  function paneName(el) {
    const area = el.closest('nav,aside,[role=navigation],[role=complementary]');
    return [
      el.id,
      typeof el.className === 'string' && el.className,
      el.getAttribute('aria-label'),
      area?.getAttribute('aria-label'),
      el.querySelector('h1,h2,h3')?.textContent?.slice(0, 80),
    ]
      .filter(Boolean)
      .join(' ');
  }
  function activeModal() {
    return [...document.querySelectorAll('dialog:modal,[aria-modal=true]')]
      .reverse()
      .find(elements.visible);
  }
  function container(cmd, last, host) {
    const root = document.scrollingElement;
    const picked = last?.isConnected ? nearest(last) : null;
    const modal = activeModal();
    if (!modal && !cmd.scope && picked && picked !== root) return picked;
    if (!modal && (!cmd.scope || cmd.scope === 'page') && root && scrollable(root)) return root;
    const panes = [];
    for (const tree of elements.roots(host)) {
      for (const el of tree.querySelectorAll('*')) {
        if (
          el === host ||
          el === root ||
          el.clientHeight < 45 ||
          el.clientWidth < 45 ||
          !scrollable(el) ||
          !elements.visible(el) ||
          (modal && !modal.contains(el))
        )
          continue;
        const name = paneName(el);
        if (
          cmd.scope === 'toc' &&
          !/목차|table of contents|\btoc\b|on this page|in this article/i.test(name)
        )
          continue;
        if (
          cmd.scope === 'sidebar' &&
          !/사이드바|sidebar|side-bar|navigation|목차|\btoc\b|menu/i.test(name) &&
          !el.closest('aside,nav,[role=navigation]') &&
          !el.querySelector('nav')
        )
          continue;
        const r = el.getBoundingClientRect();
        const area =
          Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0)) *
          Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0));
        panes.push({ el, area });
      }
    }
    return (
      panes.find((p) => p.el === picked)?.el ||
      panes.sort((a, b) => b.area - a.area)[0]?.el ||
      (!modal && (!cmd.scope || cmd.scope === 'page') ? root : null)
    );
  }

  // Only use offscreen names locally, and only when the user actually names a control.
  function destination(q, host, within) {
    const query = tidy(q);
    const quoted = [...query.matchAll(/["'“‘`「]([^"'”’`」]{2,84})["'”’`」]/gu)].map((m) =>
      compact(m[1]),
    );
    let best = 0,
      found = null,
      tied = false;
    for (const el of elements.controls(host, within)) {
      if (
        el.matches(':disabled') ||
        el.closest('[inert],[hidden],[aria-hidden=true],[aria-disabled=true]')
      )
        continue;
      const name = elements.label(el),
        key = tidy(name);
      if (key.length < 2) continue;
      const score = quoted.includes(compact(key))
        ? 1000 + key.length
        : !quoted.length && query.includes(key)
          ? key.length
          : 0;
      if (
        !score ||
        score < best ||
        !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
      )
        continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) continue;
      if (score === best) {
        tied = true;
        continue;
      }
      best = score;
      found = { el, name };
      tied = false;
    }
    if (!found || tied) return null;
    if (elements.visible(found.el)) return { ...found, visible: true };
    // A covered control at the same scroll position cannot be revealed by moving the page.
    let clipped = false;
    const r = found.el.getBoundingClientRect();
    let fixed = false;
    for (let node = found.el; node instanceof Element; node = parent(node)) {
      fixed ||= getComputedStyle(node).position === 'fixed';
      if (node === found.el || node === document.scrollingElement) continue;
      const bounds = node.getBoundingClientRect();
      if (r.bottom <= bounds.top || r.top >= bounds.bottom) {
        const overflow = getComputedStyle(node).overflowY;
        if (overflow === 'hidden' || overflow === 'clip') return null;
        if (scrollable(node)) clipped = true;
      }
    }
    if (!clipped && (fixed || (r.bottom > 0 && r.top < innerHeight))) return null;
    const modal = activeModal();
    return modal && !modal.contains(found.el) ? null : found;
  }

  function settled(nodes, start, signal, onStart, canContinue = () => document.visibilityState === 'visible') {
    if (signal.aborted || !canContinue())
      return Promise.reject(new DOMException('', 'AbortError'));
    const position = () => nodes.flatMap((el) => [el.scrollTop, el.scrollLeft]);
    const before = position();
    return new Promise((resolve, reject) => {
      let frame,
        timer,
        still = 0,
        moved = false,
        last = before;
      function finish(cancelled) {
        clearTimeout(timer);
        cancelAnimationFrame(frame);
        document.removeEventListener('visibilitychange',onVisibility);
        signal.removeEventListener('abort', abort);
        const now = position();
        if (cancelled) {
          for (const el of nodes)
            el.scrollTo({ top: el.scrollTop, left: el.scrollLeft, behavior: 'instant' });
          reject(new DOMException('', 'AbortError'));
        } else resolve(now.some((value, i) => Math.abs(value - before[i]) > 1));
      }
      const abort = () => finish(true);
      function onVisibility() {
        if (document.visibilityState === 'visible') return;
        if (signal.aborted || !canContinue()) { abort(); return; }
        // Hidden documents can suspend animation frames indefinitely.
        start('instant');
        finish(false);
      }
      function tick() {
        const now = position();
        const changed = now.some((value, i) => value !== last[i]);
        moved ||= changed;
        still = changed ? 0 : still + 1;
        last = now;
        if (moved && still >= 3) finish(false);
        else frame = requestAnimationFrame(tick);
      }
      signal.addEventListener('abort', abort, { once: true });
      onStart?.();
      if (document.visibilityState !== 'visible') { onVisibility(); return; }
      document.addEventListener('visibilitychange',onVisibility);
      start(matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth');
      timer = setTimeout(() => finish(false), 1800);
      frame = requestAnimationFrame(tick);
    });
  }
  async function move(el, cmd, signal, onStart, canContinue) {
    if (!el) return false;
    const max = Math.max(0, el.scrollHeight - el.clientHeight);
    const amount = el.clientHeight * (cmd.small ? 0.33 : 0.82) * cmd.pages;
    const top = cmd.edge
      ? cmd.sign > 0
        ? max
        : 0
      : Math.max(0, Math.min(max, el.scrollTop + cmd.sign * amount));
    if (Math.abs(top - el.scrollTop) < 1) return false;
    return settled([el], (behavior) => el.scrollTo({ top, behavior }), signal, onStart, canContinue);
  }
  async function reveal(candidate, signal, pane, onStart) {
    if (!candidate.el.isConnected || elements.label(candidate.el) !== candidate.name) return false;
    const nodes = [];
    for (let el = parent(candidate.el); el instanceof Element; el = parent(el)) {
      if (el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth) nodes.push(el);
      if (el === pane) break;
    }
    if (pane) {
      // Keep the document stationary when the user explicitly names a nested panel.
      if (!nodes.includes(pane)) return false;
      for (const el of nodes.filter(scrollable)) {
        if (!candidate.el.isConnected || elements.label(candidate.el) !== candidate.name) return false;
        const item = candidate.el.getBoundingClientRect(),
          bounds = el.getBoundingClientRect();
        const topEdge = bounds.top + el.clientTop;
        if (item.top >= topEdge && item.bottom <= topEdge + el.clientHeight) continue;
        const top = el.scrollTop + item.top + item.height / 2 - topEdge - el.clientHeight / 2;
        await settled([el], (behavior) => el.scrollTo({ top, behavior }), signal, onStart);
      }
    } else {
      if (!nodes.includes(document.scrollingElement)) nodes.push(document.scrollingElement);
      await settled(
        nodes.filter(Boolean),
        (behavior) => candidate.el.scrollIntoView({ block: 'center', inline: 'nearest', behavior }),
        signal,
        onStart,
      );
    }
    return (
      candidate.el.isConnected &&
      elements.label(candidate.el) === candidate.name &&
      elements.visible(candidate.el)
    );
  }
  globalThis.YogiScroll = { parse, container, destination, move, reveal };
})();

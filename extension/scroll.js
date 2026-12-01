// Scroll only the container selected from the current observation.
(() => {
  if (globalThis.YogiScroll) return;

  async function move(el, direction, {signal, pages = 1, canContinue = () => document.visibilityState === 'visible'}) {
    if (!el || !['up','down'].includes(direction)) return false;
    const before = el.scrollTop;
    const delta = el.clientHeight * 0.82 * pages * (direction === 'up' ? -1 : 1);
    const max = Math.max(0, el.scrollHeight - el.clientHeight);
    const top = Math.max(0, Math.min(max, before + delta));
    if (Math.abs(top - before) < 1) return false;
    if (signal.aborted || !canContinue()) throw new DOMException('', 'AbortError');

    return new Promise((resolve, reject) => {
      let frame, timer, last = before, still = 0;
      function cleanUp() {
        clearTimeout(timer);
        cancelAnimationFrame(frame);
        signal.removeEventListener('abort', abort);
        document.removeEventListener('visibilitychange', visibility);
      }
      function finish() {
        cleanUp();
        resolve(Math.abs(el.scrollTop - before) > 1);
      }
      function abort() {
        cleanUp();
        el.scrollTo({top:el.scrollTop, behavior:'instant'});
        reject(new DOMException('', 'AbortError'));
      }
      function visibility() {
        if (document.visibilityState === 'visible') return;
        if (signal.aborted || !canContinue()) { abort(); return; }
        // Chrome can suspend animation frames when the user switches tabs.
        el.scrollTo({top, behavior:'instant'});
        finish();
      }
      function tick() {
        const now = el.scrollTop;
        still = now === last ? still + 1 : 0;
        last = now;
        if (now !== before && still >= 3) finish();
        else frame = requestAnimationFrame(tick);
      }
      signal.addEventListener('abort', abort, {once:true});
      if (document.visibilityState !== 'visible') { visibility(); return; }
      document.addEventListener('visibilitychange', visibility);
      el.scrollTo({top, behavior:matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'});
      timer = setTimeout(finish, 1800);
      frame = requestAnimationFrame(tick);
    });
  }

  globalThis.YogiScroll = {move};
})();

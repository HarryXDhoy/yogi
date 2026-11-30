// Install walkthrough: the CSS bar under the current step is the clock, so pausing the CSS pauses everything.
(() => {
  const box = document.querySelector('.finale');
  const demo = box.querySelector('.idemo');
  const steps = [...box.querySelectorAll('ol li')];
  const control = box.querySelector('.ictl');
  let paused = false, visible = false;

  const sync = () => {
    box.classList.toggle('playing', visible && !paused);
    control.textContent = (globalThis.YogiSiteText || (text => text))(paused ? '▶ 이어서 재생' : '❚❚ 잠시 멈춤');
  };
  function show(step) {
    // Clear the step and force a style pass so that choosing the same step again replays it.
    delete demo.dataset.step;
    steps.forEach((li) => li.classList.remove('on'));
    void demo.offsetWidth;
    demo.dataset.step = step;
    steps[step].classList.add('on');
    steps.forEach((li, i) => li.firstElementChild.setAttribute('aria-current', i === step ? 'step' : 'false'));
  }

  steps.forEach((li, i) => {
    li.firstElementChild.addEventListener('click', () => { paused = false; show(i); sync(); });
    li.addEventListener('animationend', (e) => { if (e.animationName === 'i-clock') show((i + 1) % steps.length); });
  });
  control.addEventListener('click', () => { paused = !paused; sync(); });
  for (const link of document.querySelectorAll('[data-download]'))
    link.addEventListener('click', () => { paused = false; show(0); sync(); });

  show(0);
  if ('IntersectionObserver' in window)
    new IntersectionObserver(([e]) => { visible = e.isIntersecting; sync(); }, { threshold: 0.3 }).observe(demo);
  else visible = true;
  sync();
})();

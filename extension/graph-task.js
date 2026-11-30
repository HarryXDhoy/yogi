// A restricted math grammar and a DOM-only adapter for the public Desmos expression list.
(() => {
  const uiText = globalThis.YogiI18n?.message || String.raw;
  if (globalThis.YogiGraphTask) return;
  const functions = new Set(['sin', 'cos', 'tan', 'sqrt', 'abs', 'ln', 'log']);
  const parameters = /^[abchkmnpr]$/;
  const rowSelector = '.dcg-expressionitem[expr-id]';
  const fieldSelector = '.dcg-mathquill-wrapper .dcg-math-field.dcg-mq-editable-field';
  const blockSelector = ':scope > .dcg-mq-root-block';
  const invalid = () => new Error(uiText`수식을 확인해 주세요. 숫자·변수·사칙연산·거듭제곱·지원 함수로 된 식을 사용할 수 있어요.`);

  function standard(source) {
    return source.replace(/[−–]/gu, '-').replace(/[·⋅×]/gu, '*').replace(/÷/gu, '/')
      .replace(/²/gu, '^2').replace(/³/gu, '^3').replace(/π/gu, 'pi')
      .replace(/≤/gu, '<=').replace(/≥/gu, '>=').trim();
  }
  function parse(raw) {
    if (typeof raw !== 'string' || !raw.trim() || raw.length > 160 || /[\r\n]/u.test(raw)) throw invalid();
    const source = standard(raw);
    const token = /\s+|(?:\d+(?:\.\d*)?|\.\d+)|sqrt|sin|cos|tan|abs|log|ln|pi|[xyabchkmnpre]|<=|>=|[()+\-*/^=<>,]/gy;
    const tokens = [];
    while (token.lastIndex < source.length) {
      const m = token.exec(source);
      if (!m) throw invalid();
      if (m[0].trim()) tokens.push(m[0]);
    }
    let pos = 0;
    const take = () => tokens[pos++];
    function need(symbol) { if (take() !== symbol) throw invalid(); }
    function atom() {
      const t = take();
      if (t === '(') {
        const a = sum();
        if (tokens[pos] === ',') {
          pos++;
          const b = sum();
          need(')');
          return ['point', a, b];
        }
        need(')');
        return a;
      }
      if (functions.has(t)) {
        need('(');
        const a = sum();
        need(')');
        return [t, a];
      }
      if (typeof t === 'string' && /^(?:\d|\.)/.test(t)) {
        if (t.length > 12) throw invalid();
        const [whole, fraction = ''] = t.split('.');
        const decimals = fraction.replace(/0+$/, '');
        return (whole.replace(/^0+/, '') || '0') + (decimals ? '.' + decimals : '');
      }
      if (t && /^(?:[xyabchkmnpre]|pi)$/.test(t)) return t;
      throw invalid();
    }
    function power() {
      const a = atom();
      if (tokens[pos] !== '^') return a;
      pos++;
      return ['^', a, unary()];
    }
    function unary() {
      if (tokens[pos] === '-') { pos++; return ['neg', unary()]; }
      if (tokens[pos] === '+') { pos++; return unary(); }
      return power();
    }
    function product() {
      let a = unary();
      for (;;) {
        const t = tokens[pos];
        if (t === '*' || t === '/') {
          pos++;
          a = [t, a, unary()];
        } else if (t === '(' || functions.has(t) || t && /^(?:[xyabchkmnpre]|pi)$/.test(t)) {
          a = ['*', a, unary()];
        } else return a;
      }
    }
    function sum() {
      let a = product();
      while (tokens[pos] === '+' || tokens[pos] === '-') a = [take(), a, product()];
      return a;
    }
    let tree = sum();
    if (['=', '<', '>', '<=', '>='].includes(tokens[pos])) tree = [take(), tree, sum()];
    if (pos !== tokens.length) throw invalid();
    return tree;
  }
  const rank = {'=':1, '<':1, '>':1, '<=':1, '>=':1, '+':2, '-':2, '*':3, '/':3, neg:4, '^':5};
  function latex(node, outer = 0) {
    if (typeof node === 'string') return node === 'pi' ? '\\pi ' : node;
    const [op, a, b] = node, r = rank[op] || 8;
    let text;
    if (op === 'point') text = '\\left(' + latex(a) + ',' + latex(b) + '\\right)';
    else if (op === 'sqrt') text = '\\sqrt{' + latex(a) + '}';
    else if (functions.has(op)) text = (op === 'abs' ? '\\operatorname{abs}' : '\\' + op) + '\\left(' + latex(a) + '\\right)';
    else if (op === '/') text = '\\frac{' + latex(a) + '}{' + latex(b) + '}';
    else if (op === '^') text = latex(a, r + 1) + '^{' + latex(b) + '}';
    else if (op === 'neg') text = '-' + latex(a, r);
    else text = latex(a, r) + ({'*':'\\cdot ', '<=':'\\le ', '>=':'\\ge '}[op] || op) + latex(b, r + 1);
    return r < outer && op !== '/' ? '\\left(' + text + '\\right)' : text;
  }
  function details(expressions) {
    if (!Array.isArray(expressions) || !expressions.length || expressions.length > 8)
      throw Error(uiText`그래프 하나에는 수식을 1~8개까지 넣을 수 있어요.`);
    const seen = new Set(), defined = new Set();
    let plotted = false;
    const formulas = expressions.map(raw => {
      const tree = parse(raw);
      const key = JSON.stringify(tree);
      if (seen.has(key)) throw Error(uiText`같은 수식이 두 번 들어 있어요.`);
      seen.add(key);
      const leaves = (Array.isArray(tree) ? tree.flat(Infinity) : [tree]);
      const definition = tree[0] === '=' && typeof tree[1] === 'string' && parameters.test(tree[1]) ? tree[1] : null;
      if (definition) {
        if (defined.has(definition) || !/^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(latex(tree[2]))) throw invalid();
        defined.add(definition);
      } else {
        if (!leaves.some(t => t === 'x' || t === 'y' || t === 'point')) throw invalid();
        plotted = true;
      }
      if (leaves.some(t => parameters.test(t) && !defined.has(t))) throw Error(uiText`사용할 매개변수의 수치를 수식 목록 앞에 지정해 주세요.`);
      // A coordinate pair is a standalone point. MathQuill can otherwise parse it as a list/product.
      if (leaves.includes('point') && (tree[0] !== 'point' || leaves.filter(t => t === 'point').length !== 1)) throw invalid();
      return {source:standard(raw), tree, key, latex:latex(tree), definition};
    });
    if (!plotted) throw Error(uiText`그릴 함수, 방정식 또는 좌표점을 한 개 이상 넣어 주세요.`);
    return formulas;
  }
  function validate(expressions) { return details(expressions).map(item => item.source); }

  function isSupported() {
    return location.protocol === 'https:' && ['desmos.com', 'www.desmos.com'].includes(location.hostname) &&
      /^\/calculator(?:\/[a-z\d-]+)?\/?$/i.test(location.pathname);
  }
  const rows = () => [...document.querySelectorAll(rowSelector)];
  const field = row => row?.querySelector(fieldSelector);
  const root = row => field(row)?.querySelector(blockSelector);
  function printed(el) {
    if (el.nodeType === 3) return el.textContent.replace(/[\s\u200b-\u200d\ufeff]/gu, '');
    if (el.nodeType !== 1 || el.matches('.dcg-mq-cursor,.dcg-mq-selectable,svg,.dcg-mq-textarea')) return '';
    const child = sel => el.querySelector(':scope > ' + sel);
    const num = child('.dcg-mq-numerator'), den = child('.dcg-mq-denominator');
    if (num && den) return '((' + printed(num) + ')/(' + printed(den) + '))';
    const sup = child('.dcg-mq-sup');
    if (sup) return '^(' + printed(sup) + ')';
    const sqrt = child('.dcg-mq-sqrt-stem');
    if (sqrt) return 'sqrt(' + printed(sqrt) + ')';
    const bracket = child('.dcg-mq-bracket-middle');
    if (bracket) return '(' + printed(bracket) + ')';
    return [...el.childNodes].map(printed).join('');
  }
  function rowMath(row) {
    const math = root(row);
    if (!math) return null;
    const visible = printed(math);
    if (!visible) return {blank:true, key:null};
    try {
      const tree = parse(visible);
      return {blank:false, key:JSON.stringify(tree), definition:tree[0] === '=' && typeof tree[1] === 'string' && parameters.test(tree[1]) ? tree[1] : null};
    } catch { return {blank:false, key:null}; }
  }
  function hasError(row) {
    return [...row.querySelectorAll('.dcg-error-icon, .dcg-expression-error, [aria-invalid="true"]')]
      .some(el => el.checkVisibility({checkOpacity:true, checkVisibilityCSS:true}));
  }
  function hiddenCurve(row) {
    return [...row.querySelectorAll('[aria-label]')].some(el =>
      /^(?:show(?: graph of)?\s*:?\s*(?:expression|point|curve)|(?:보이기|표시하기)\s*:\s*(?:수식|점|곡선))/iu.test(el.getAttribute('aria-label'))
    );
  }
  function graphEnabled(row) {
    // The expression's own visibility control appears once Desmos recognizes a graph or point.
    // A scalar slider definition is verified from its displayed value instead.
    const names = [...row.querySelectorAll('[aria-label]')].map(el => el.getAttribute('aria-label'));
    return names.some(label =>
      /^(?:hide(?: graph of)?\s*:?\s*(?:expression|point|curve)|숨기기\s*:\s*(?:수식|점|곡선))/iu.test(label)) ||
      !!row.querySelector('.dcg-expression-icon-container [aria-pressed="true"], .dcg-expression-icon-container[aria-pressed="true"]');
  }
  function blankRow() {
    const list = rows();
    // Only use empty slots following the last existing expression, note, table or folder.
    let i = list.length;
    while (i > 0 && rowMath(list[i - 1])?.blank) i--;
    return list[i];
  }
  const newRowSelector = '.dcg-blank-expression';
  function anchor() {
    if (!isSupported()) return null;
    return [field(blankRow()), document.querySelector(newRowSelector), field(rows().at(-1))]
      .find(el => el?.checkVisibility({checkOpacity:true, checkVisibilityCSS:true})) || null;
  }
  const uncertain = new Map();
  let busy = false;
  async function run(expressions, {signal, onProgress} = {}) {
    const items = details(expressions);
    const url = location.href;
    let completed = 0, inserted = 0;
    function guard() {
      if (signal?.aborted || document.hidden || location.href !== url) throw new DOMException(uiText`그래프 작성을 중지했어요.`, 'AbortError');
      if (!isSupported()) throw Error(uiText`공개 Desmos 그래핑 계산기에서 실행해 주세요.`);
    }
    async function waitFor(read, timeout = 1800) {
      const end = performance.now() + timeout;
      do {
        guard();
        const value = read();
        if (value) return value;
        await new Promise(resolve => setTimeout(resolve, 25));
      } while (performance.now() < end);
      guard();
      return null;
    }
    function ready(row, item) {
      return rowMath(row)?.key === item.key && !hasError(row) && (item.definition || graphEnabled(row));
    }
    function matching(item) {
      const candidates = rows().filter(row => rowMath(row)?.key === item.key);
      return candidates.find(row => ready(row, item)) || candidates[0];
    }
    function findById(id) { return rows().find(row => row.getAttribute('expr-id') === id); }
    async function nextPaint() {
      guard();
      await new Promise(resolve => {
        const raf = requestAnimationFrame(wake);
        function wake() {
          cancelAnimationFrame(raf);
          document.removeEventListener('visibilitychange', wake);
          signal?.removeEventListener('abort', wake);
          resolve();
        }
        document.addEventListener('visibilitychange', wake, {once:true});
        signal?.addEventListener('abort', wake, {once:true});
      });
      guard();
    }
    async function verify(id, item) {
      const observed = await waitFor(() => ready(findById(id), item), 3200);
      if (!observed) return null;
      await nextPaint();
      await nextPaint();
      const live = findById(id);
      return ready(live, item) ? live : null;
    }
    async function obtainBlank() {
      const blank = blankRow();
      if (blank) return blank;
      const append = document.querySelector(newRowSelector);
      if (append) {
        append.dispatchEvent(new CustomEvent('dcg-tap', {bubbles:true, cancelable:true}));
      } else {
        const ta = field(rows().at(-1))?.querySelector('textarea');
        if (!ta) throw Error(uiText`빈 수식칸을 추가한 뒤 다시 시도해 주세요.`);
        ta.focus({preventScroll:true});
        if (document.activeElement !== ta) throw Error(uiText`마지막 수식칸에 접근할 수 없어요.`);
        for (const type of ['keydown', 'keyup']) ta.dispatchEvent(new KeyboardEvent(type, {
          key:'Enter', code:'Enter', keyCode:13, which:13, bubbles:true, cancelable:true, composed:true
        }));
      }
      const added = await waitFor(blankRow);
      if (!added) throw Error(uiText`새 빈 수식칸을 확인하지 못했어요.`);
      return added;
    }
    if (busy) throw Error(uiText`지금 작성 중인 그래프 작업이 있어요.`);
    busy = true;
    try {
      guard();
      for (const item of items) {
        guard();
        const prior = matching(item);
        if (prior) {
          if (hiddenCurve(prior)) throw Error(uiText`같은 식이 이미 있지만 그래프에서 숨겨져 있어요. 수식 옆 표시 버튼으로 확인해 주세요.`);
          if (!await verify(prior.getAttribute('expr-id'), item))
            throw Error(uiText`같은 식이 이미 있지만 Desmos의 결과를 확인할 수 없어요. 기존 식을 확인해 주세요.`);
          completed++;
          uncertain.delete(url + '\n' + item.key);
          await onProgress?.({phase:'present', expression:item.source, completed, total:items.length, element:field(prior)});
          continue;
        }
        const uncertainId = uncertain.get(url + '\n' + item.key);
        if (uncertainId && rowMath(findById(uncertainId))?.blank === false)
          throw Error(uiText`이전에 입력을 확인하지 못한 수식칸이 있어요. 내용을 확인한 뒤 다시 시도해 주세요.`);
        if (item.definition && rows().some(row => rowMath(row)?.definition === item.definition))
          throw Error(uiText`기존 매개변수 ${item.definition}의 값이 달라요. 기존 식을 유지했어요.`);
        const target = await obtainBlank(), id = target.getAttribute('expr-id');
        const editor = field(target), ta = editor?.querySelector('textarea');
        if (!ta || !id) throw Error(uiText`Desmos의 수식 입력칸을 확인하지 못했어요.`);
        editor.scrollIntoView({block:'nearest', inline:'nearest', behavior:'instant'});
        await onProgress?.({phase:'writing', expression:item.source, completed, total:items.length, element:editor});
        guard();
        ta.focus({preventScroll:true});
        if (document.activeElement !== ta || findById(id) !== target || !rowMath(target)?.blank) throw Error(uiText`수식칸이 바뀌었어요. 진행을 멈췄어요.`);
        const data = new DataTransfer();
        data.setData('text/plain', item.latex);
        uncertain.set(url + '\n' + item.key, id);
        ta.dispatchEvent(new ClipboardEvent('paste', {clipboardData:data, bubbles:true, cancelable:true, composed:true}));
        const verified = await verify(id, item);
        if (!verified) throw Error(uiText`입력한 수식과 Desmos의 그래프 표시를 확인하지 못했어요.`);
        uncertain.delete(url + '\n' + item.key);
        completed++;
        inserted++;
        await onProgress?.({phase:'verified', expression:item.source, completed, total:items.length, element:field(verified)});
      }
      guard();
      completed = items.filter(item => ready(matching(item), item)).length;
      if (completed !== items.length) throw Error(uiText`작업 중 앞에서 확인한 수식이 변경됐어요.`);
      return {completed, total:items.length, inserted};
    } catch (error) {
      throw Object.assign(error, {completed, total:items.length, inserted});
    } finally { busy = false; }
  }

  globalThis.YogiGraphTask = Object.freeze({isSupported, validate, anchor, run});
})();

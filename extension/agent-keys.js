// Page-local keyboard operations. No browser shortcuts or arbitrary key sequences.
(() => {
  if (globalThis.YogiAgentKeys) return;

  function navigationFor(el, key) {
    if (key !== 'Enter' || !el?.matches('input,textarea')) return null;
    return globalThis.YogiPageAgent?.searchNavigation(el) || null;
  }

  function keysFor(el) {
    if (!el?.isConnected || !globalThis.YogiElements?.visible(el) ||
        el.closest('[inert],[aria-disabled=true],[aria-readonly=true]')) return [];
    if (navigationFor(el,'Enter')) return ['Enter'];
    const role = el.getAttribute('role');
    // Send only navigation keys belonging to this widget. Enter never activates
    // a menu item, code editor, or an arbitrary form through this path.
    const arrows = ['ArrowDown','ArrowUp'];
    if (['menu','listbox','tablist','tree','radiogroup','slider'].includes(role) ||
        el.matches('[role=menuitem],[role=option],[role=treeitem],[role=tab]')) {
      return [...arrows,'ArrowLeft','ArrowRight','Home','End'];
    }
    if (role === 'combobox' && el.tagName !== 'SELECT') {
      const keys = [...arrows];
      if (el.getAttribute('aria-expanded') === 'true') keys.push('Escape');
      return keys;
    }
    return [];
  }

  function press(el,key,guard) {
    if (typeof guard !== 'function' || !guard() || !keysFor(el).includes(key)) return false;
    if (key === 'Enter') {
      const expected = navigationFor(el,key);
      if (!expected || !el.form || !guard()) return false;
      // Invoke the native form algorithm, which runs validation and the site's
      // submit listener; synthetic key events alone do not trigger it in Chrome.
      el.form.requestSubmit();
      return true;
    }
    const active = el.getRootNode()?.activeElement;
    if (active !== el && !el.contains(active)) el.focus({preventScroll:true});
    if (!guard() || !el.isConnected) return false;
    const receiver = el.getRootNode()?.activeElement;
    if (receiver !== el && !el.contains(receiver)) return false;
    const init = {key,code:key,bubbles:true,cancelable:true,composed:true};
    receiver.dispatchEvent(new KeyboardEvent('keydown',init));
    if (receiver.isConnected && guard()) receiver.dispatchEvent(new KeyboardEvent('keyup',init));
    return true;
  }
  globalThis.YogiAgentKeys = Object.freeze({keysFor,navigationFor,press});
})();

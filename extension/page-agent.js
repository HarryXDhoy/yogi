// DOM references, field contents and navigation URLs stay in this isolated world.
(() => {
  const uiText = globalThis.YogiI18n?.message || String.raw;
  if (globalThis.YogiPageAgent) return;
  const E = globalThis.YogiElements, T = globalThis.YogiTyping;
  const headings = 'h1,h2,h3,h4,h5,h6,[role=heading]';
  const outputs = 'output,[role=status],[role=alert],[aria-live=polite],[aria-live=assertive],caption,figcaption,meter,[role=meter]';
  const readings = 'p,li,[role=listitem],tr,[role=row]';
  const documentArea = 'article,main,[role=main],[role=document]';
  const nonReading = 'form,fieldset,input,textarea,select,button,[contenteditable]:not([contenteditable=false]),[role=textbox],pre,code,nav,[role=navigation],footer,[role=menu],[role=listbox],[role=dialog],[role=alertdialog],[role=application],[role=feed],[role=log],[aria-multiline=true],[aria-roledescription*="editor" i],[aria-label*="chat" i],[aria-label*="대화"],[aria-label*="conversation" i]';
  const composer = 'textarea,[contenteditable]:not([contenteditable=false]),[role=textbox],[role=log],[role=feed],[role=application]';
  const regions = 'dialog,[role=dialog],[role=alertdialog],[role=menu],[role=listbox],[role=tabpanel],section,article,main,nav,aside,[role=region],[role=toolbar]';
  const resultItems = 'li,[role=listitem],tr,[role=row],figure,article';
  const privateArea = '[inert],[aria-hidden=true],[hidden],[data-private],[data-sensitive],[role=log]' + (E.commandArea ? ',' + E.commandArea : '');
  const sensitive = /password|passcode|one.time.code|webauthn|(?<![a-z0-9])cc-|cc-(?:num|number|exp|csc|cvc|cvv)(?![a-z])|credit.?card|card.?number|social.?security|api.?key|access.?token|private.?key|비밀번호|인증\s*(?:코드|번호)|신용\s*카드|주민\s*등록|보안\s*코드|계좌\s*번호|시크릿/iu;
  const secretText = /[\w.+-]+@[\w.-]+\.[\w-]+|\b(?:sk-|gh[pousr]_|eyJ)[\w.-]{8,}|\b01[016789][- ]?\d{3,4}[- ]?\d{4}\b|[\w-]{48,}/u;
  const secret = text => globalThis.YogiDestinations.longNumber(text) || secretText.test(text);
  const dangerous = /삭제|제거|탈퇴|해지|송금|전송|이체|출금|결제|구매|주문|제출|게시|공유|승인|동의|인증|로그(?:인|아웃)|실행|배포|저장|계정|구독|권한|보내|\b(?:delete|remove|erase|transfer|pay(?:ment)?|purchase|checkout|order|send|submit|publish|share|authorize|approve|confirm|agree|sign[ -]?(?:in|out|up)|log[ -]?(?:in|out)|logout|subscribe|unsubscribe|deploy|execute|run|save|account|grant|permissions?|disconnect|install|download|upload|reset)\b/iu;
  const structuralTriggers = '[aria-expanded],[popovertarget],[aria-controls][tabindex],label[for],div[onclick],span[onclick],div[tabindex],span[tabindex]';
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  const failure = reason => ({ok:false, changed:false, evidence:[], reason});
  const clean = value => {
    const s = String(value || '').replace(/[\x00-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/gu,' ').replace(/\s+/gu,' ').trim();
    return (s && !secret(s) && !sensitive.test(s)) ? s.slice(0,84) : '';
  };
  function privateElement(el) {
    if (!el || el.matches('input[type=password],input[type=file],input[type=hidden]')) return true;
    if (el.closest(privateArea)) return true;
    // Treat privacy opt-outs and message metadata as exclusions across sites.
    // Metadata never makes an element actionable or supplies text to the model.
    for (let node = el; node; node = node.parentElement || node.getRootNode().host) {
      if (node !== el && node.matches(privateArea)) return true;
      if (E.privateMetadata?.(node)) return true;
    }
    return /(?:^|\s)(?:current-password|new-password|username|email|tel(?:-\S+)?|street-address|address-line\d|postal-code|bday(?:-\S+)?|transaction-\S+)(?:$|\s)/iu.test(el.getAttribute('autocomplete') || '') ||
      sensitive.test(['autocomplete','name','id','aria-label','placeholder','title'].map(k => el.getAttribute(k)).join(' '));
  }
  function visibleText(el) {
    // Structural headings and captions only. A nested editor may contain an entire private document.
    if (!el || privateElement(el) || el.isContentEditable || el.editContext || E.containsPrivateMetadata?.(el) ||
        el.querySelector('input,textarea,[contenteditable]:not([contenteditable=false]),[data-private],[data-sensitive],pre,code,'+privateArea)) return '';
    return clean(el.innerText);
  }
  function headingName(el) {
    if (!el || !E.visible(el) || privateElement(el)) return '';
    return clean(el.getAttribute('aria-label')) || subjectCaption(el);
  }
  // A paragraph can span several screens. Only send text whose own painted
  // lines are on screen, including when the user's language differs from the page.
  function visiblePassages(block, budget, separate = null, clip = null, caption = false) {
    if (!document.createRange || !caption && block.closest(nonReading) || privateElement(block) || !(separate ? painted(block) : E.visible(block))) return [];
    const fragments=[], range=document.createRange(), root=block.getRootNode();
    const left=Math.max(0,clip?.left ?? 0), top=Math.max(0,clip?.top ?? 0);
    const right=Math.min(innerWidth,clip?.right ?? innerWidth), bottom=Math.min(innerHeight,clip?.bottom ?? innerHeight);
    const inViewport=r=>r.width>0 && r.height>0 && r.left>=left && r.top>=top && r.right<=right && r.bottom<=bottom;
    function collect(text,start,end) {
      if (end<=start || budget.ranges<=0) return;
      budget.ranges--;
      range.setStart(text,start); range.setEnd(text,end);
      const box=range.getBoundingClientRect();
      if (box.bottom<=top || box.top>=bottom || box.right<=left || box.left>=right || !box.width || !box.height) {
        fragments.push(null); return;
      }
      if (end-start<=240 && inViewport(box)) {
        const lines=[...range.getClientRects()].filter(r=>r.width>0 && r.height>0);
        const hits=lines.flatMap(r=>[0.05,0.5,0.95].map(f=>
          inViewport(r) && root.elementFromPoint(r.left+r.width*f,r.top+r.height/2)===text.parentElement));
        if (!hits.some(Boolean)) { fragments.push(null); return; }
        if (hits.every(Boolean)) { fragments.push(text.data.slice(start,end)); return; }
      }
      // Stop at whole words near a clipped/covered edge. Long unbroken CJK
      // text can still be divided without including the hidden prefix.
      // A space collapsed at a line break paints nothing; it must not split a sentence.
      // The edge of a narrow letter can belong to its neighbor, so check its center.
      if (end-start<2) {
        const seen=inViewport(box) && root.elementFromPoint(box.left+box.width/2,box.top+box.height/2)===text.parentElement;
        fragments.push(!text.data[start].trim() ? ' ' : seen ? text.data[start] : null); return;
      }
      let middle=start+Math.floor((end-start)/2);
      const breakAt=text.data.slice(middle,Math.min(end-1,middle+20)).search(/\s/u);
      if (breakAt>=0) middle+=breakAt+1;
      collect(text,start,middle);
      collect(text,middle,end);
    }
    function visit(parent) {
      for (const child of parent.childNodes || []) {
        if (!budget.ranges || fragments.length>256) break;
        if (child.nodeType===3) {
          if (!child.data.trim()) { fragments.push(' '); continue; }
          if (secret(child.data) || sensitive.test(child.data)) { fragments.push(null); continue; }
          collect(child,0,child.length);
        } else if (child.nodeType===1) {
          if (child.matches(separate ? nonReading : readings+','+nonReading) || separate?.(child) || privateElement(child) || !child.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))
            fragments.push(null);
          else visit(child);
        }
      }
    }
    visit(block);
    const result=[];
    for (const part of fragments.map(v=>v===null?'\n':v.replace(/\s+/gu,' ')).join('').split('\n')) {
      let line=part.replace(/[\x00-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/gu,' ').replace(/\s+/gu,' ').trim();
      if (secret(line) || sensitive.test(line)) continue;
      while (line && result.length<(separate ? 24 : 8)) {
        let end=Math.min(line.length,240);
        if (end<line.length) {
          const boundary=line.lastIndexOf(' ',end);
          if (boundary>100) end=boundary;
        }
        const snippet=line.slice(0,end).trim();
        if (snippet.length>=(separate ? 1 : 8)) result.push(snippet);
        line=line.slice(end).trim();
      }
    }
    return result;
  }
  function painted(el) {
    return el.isConnected && el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true});
  }
  const inlineBox = el => /^(?:inline|contents)/u.test(getComputedStyle(el).display);
  // Products, posts and weather are often plain boxes, outside paragraphs and lists.
  // Read the painted text of the current screen in page order, one item per line.
  // Forms, code, conversations and pages with a writing area stay excluded.
  function screenText(tree, safe, budget) {
    const root=tree.body || (tree.host ? tree : null), groups=[];
    if (!root || !document.createRange) return [];
    const blocks=new Set();
    let scanned=0;
    for (const el of root.querySelectorAll('*')) {
      if (++scanned>6000 || blocks.size>=160 || !budget.ranges) break;
      if (![...el.childNodes].some(n=>n.nodeType===3 && n.data.trim())) continue;
      const box=el.getBoundingClientRect();
      if (box.bottom<=0 || box.top>=innerHeight || box.right<=0 || box.left>=innerWidth) continue;
      let block=el;
      while (block!==root && block.parentElement && inlineBox(block)) block=block.parentElement;
      if (blocks.has(block)) continue;
      blocks.add(block);
      if (block.closest(nonReading+','+privateArea) || !safe(block.closest(documentArea) || root)) continue;
      const text=visiblePassages(block,budget,child=>!inlineBox(child)).join(' ');
      if (!text || secret(text) || sensitive.test(text)) continue;
      const item=block.closest('li,[role=listitem],tr,[role=row],article,dl,p,'+headings) || block;
      const last=groups.at(-1);
      if (last?.item===item) last.parts.push(text);
      else groups.push({item,parts:[text]});
    }
    const lines=[];
    for (const {parts} of groups) {
      let text=parts.join(' · ');
      // Parts that are harmless alone can form an identifier once joined.
      if (secret(parts.join(' ')) || secret(text) || sensitive.test(text)) continue;
      while (text) {
        const last=lines.at(-1), joined=last && last+' | '+text;
        if (joined && joined.length<=280 && !secret(joined)) { lines[lines.length-1]=joined; break; }
        const boundary=text.length>280 ? text.lastIndexOf(' ',280) : -1, end=boundary>140 ? boundary : 280;
        lines.push(text.slice(0,end).trim());
        text=text.slice(end).trim();
      }
    }
    return lines.slice(0,12);
  }
  function relatedContext(el) {
    const parts = [];
    // "Read more" in each search result or table row needs that item's own
    // title. A heading from a nested result belongs only to the nested result.
    const item=el.closest(resultItems);
    if (item && !item.closest(nonReading) && !privateElement(item)) {
      const title=item.querySelector('th[scope=row],[role=rowheader],figcaption,'+headings);
      if (title && title.closest(resultItems)===item && !title.closest(nonReading)) {
        const text=headingName(title);
        if (text) parts.push(text);
      }
    }
    const legend=el.closest('fieldset')?.querySelector(':scope > legend');
    const groupName=legend && headingName(legend);
    if (groupName) parts.push(groupName);
    // Flat documents often associate controls with a preceding heading rather than a <section>.
    let sibling = el.previousElementSibling;
    for (let i=0;sibling && i<4;i++,sibling=sibling.previousElementSibling) {
      if (sibling.matches(headings)) {
        const text = headingName(sibling);
        if (text && !parts.includes(text)) parts.push(text);
        break;
      }
    }
    let ancestor = el;
    for (let group, i = 0; ancestor && i < 3; i++, ancestor = group.parentElement || group.getRootNode().host) {
      group = ancestor.closest(regions);
      if (!group || privateElement(group)) break;
      const role = group.getAttribute('role') || group.localName;
      const refs = (group.getAttribute('aria-labelledby') || '').split(/\s+/u);
      const named = refs.filter(Boolean).map(id => headingName(group.getRootNode().getElementById(id))).filter(Boolean);
      const title = clean(group.getAttribute('aria-label')) || named.join(' ') || headingName(group.querySelector(headings));
      const context = [role,title].filter(Boolean).join(' · ');
      if (!parts.includes(context)) parts.push(context);
    }
    return parts.join(' / ').slice(0,125);
  }
  function chooseVisibleRows(pool) {
    const limit=64;
    if (pool.length<=limit) return pool.sort((a,b)=>b.relevance-a.relevance);
    // Page order breaks ties on most cross-language goals. Interleave tied
    // controls from visible landmarks so a large nav cannot bury a results
    // list or a newly opened menu. Explicit goal matches retain priority.
    const counts=new Map();
    const landmarks='main,nav,header,footer,aside,dialog,[role=main],[role=navigation],[role=banner],[role=contentinfo],[role=complementary],[role=search],[role=dialog],[role=alertdialog],[role=menu],[role=listbox]';
    for (const row of pool) {
      const landmark=row.element.closest(landmarks);
      const type=landmark?.getAttribute('role') || landmark?.localName || 'page';
      const bucket=row.relevance+' '+type;
      row.regionIndex=counts.get(bucket) || 0;
      counts.set(bucket,row.regionIndex+1);
    }
    return pool.sort((a,b)=>b.relevance-a.relevance || a.regionIndex-b.regionIndex).slice(0,limit);
  }
  function flags(el) {
    const out = {};
    for (const key of ['expanded','selected','checked','pressed']) {
      const value = el.getAttribute('aria-'+key);
      if (['true','false','mixed'].includes(value)) out[key] = value;
    }
    if (el.matches('input[type=checkbox],input[type=radio]')) out.checked = String(el.checked);
    if (el.matches('summary') && el.parentElement?.matches('details')) out.expanded = String(el.parentElement.open);
    if (el.matches('dialog')) out.open = String(el.open);
    return out;
  }
  const stateText = el => Object.entries(flags(el)).map(([key,value]) => key+'='+value).join(', ');
  function visibleOption(option) {
    return option && !option.disabled && !option.hidden && !option.closest('[disabled],[hidden],[aria-hidden=true]') &&
      !['none'].includes(getComputedStyle(option).display) && getComputedStyle(option).visibility !== 'hidden';
  }
  function options(el) {
    return el.tagName === 'SELECT' ? Array.from(el.options).filter(visibleOption)
      .map(o => clean(o.label)).filter(Boolean).slice(0,48) : [];
  }
  function rangeOf(el) {
    if (!el.matches('input[type=range]')) return null;
    const number = (name,fallback) => {
      const raw=el.getAttribute(name);
      return raw?.trim() && Number.isFinite(Number(raw)) ? Number(raw) : fallback;
    };
    const min=number('min',0), max=number('max',100);
    const increment=number('step',1), step=el.getAttribute('step')==='any'?'any':increment>0?increment:1;
    const base=number('min',number('value',0));
    const lo=step==='any'?min:base + Math.ceil((min-base)/step-1e-9)*step;
    const hi=step==='any'?max:base + Math.floor((max-base)/step+1e-9)*step;
    return Number.isFinite(lo) && Number.isFinite(hi) && hi>lo ?
      {min:Number(lo.toPrecision(14)),max:Number(hi.toPrecision(14)),step} : null;
  }
  function writtenContent(el) {
    if (el.editContext) return el.editContext.text;
    if (el.matches('input,textarea')) return el.value || '';
    return el.isContentEditable ? el.innerText || '' : '';
  }
  function textSize(el) {
    return writtenContent(el).length;
  }
  const information = /방법|준비|안내|도움말|설명|용어|가이드|개요|원리|유형|유의사항|자주\s*묻|\b(?:how (?:to|do|does)|about|help|guide|overview|explained|requirements|tutorial|documentation|faq)\b/iu;
  const operation = /(?:전송|결제|구매|삭제|탈퇴|승인|송금|주문|공유|제출|가입|설치)\s*(?:하기|해\s*줘|하세요|완료|확정|진행|버튼)|지금\s*(?:구매|결제|주문|인증)|\b(?:pay now|buy now|place order|confirm payment|delete (?:now|account|forever)|send now|authorize payment)\b/iu;
  function publicURL(raw,informational=false) {
    try {
      const u = new URL(raw,location.href);
      const h = u.hostname.toLowerCase().replace(/\.$/u,'');
      if (!['https:','http:'].includes(u.protocol) || u.username || u.password ||
          !h.includes('.') || h.endsWith('.local') || h.endsWith('.localhost') || h.endsWith('.internal') ||
          /^\d+\.\d+\.\d+\.\d+$/u.test(h) || h.includes(':')) return null;
      const pathname = decodeURIComponent(u.pathname);
      const path = pathname.replace(/[-_/+.]/gu,' ');
      // A help article can mention payment or deletion. Its URL must still be a
      // public document route, with no actionable endpoint or action parameters.
      const article = informational && /(?:^|\/)(?:help|articles?|docs?|guide|support|learn|wiki|manual|faq)(?:\/|$)/iu.test(pathname) &&
        !/(?:^|\/)(?:checkout|logout|pay|delete|remove|confirm|unsubscribe|submit|api)(?:\/|$)/iu.test(pathname);
      if ((!article && dangerous.test(path)) || [...u.searchParams].some(([k,v]) => sensitive.test(k) ||
          /token|auth|session|secret|signature|^key$|credential|password/iu.test(k) ||
          /^(?:action|do|cmd|operation|intent|method)$/iu.test(k) && dangerous.test(v))) return null;
      return u;
    } catch { return null; }
  }
  // A scripted button has no href to vet before clicking. Inspect the actual
  // route before any observations from a newly reached screen are relayed.
  function publicNavigationURL(raw, verifiedSearch='') {
    if (typeof raw!=='string' || !/^https?:\/\//iu.test(raw)) return '';
    const u = publicURL(raw);
    if (!u) return '';
    try {
      let inspected=u;
      if (verifiedSearch) {
        // Chrome committed the verified native form with these exact hidden defaults.
        // Inspect its route, search term and every parameter name. Opaque bookkeeping
        // values can contain long numbers that would be private in a user-entered URL.
        const expected=new URL(verifiedSearch), terms=[...expected.searchParams];
        if (expected.origin!==u.origin || expected.pathname!==u.pathname || expected.hash!==u.hash || terms.length!==1) return '';
        const [[field,value]]=terms;
        if (u.searchParams.getAll(field).length!==1 || u.searchParams.get(field)!==value) return '';
        inspected=new URL(u); inspected.search='';
        for (const [name,entry] of u.searchParams) {
          if (name!==field && (/url|uri|redirect|return|next|continue|destination/iu.test(name) || /(?:https?:|\/\/)/iu.test(entry))) return '';
          inspected.searchParams.append(name,name===field ? value : '');
        }
      }
      const route=decodeURIComponent(inspected.pathname+inspected.search+inspected.hash);
      if (secret(route) || sensitive.test(route) ||
          /(?:^|[/?#&;])(?:oauth2?|sso|auth|session|login|signin|reset-password)(?:$|[/?#&;=])/iu.test(route) ||
          /(?:^|[?#&;])(?:[^=&;]*(?:token|secret|signature|credential|password)|code|key|state|session|sid)=/iu.test(route) ||
          dangerous.test(decodeURIComponent(u.hash).replace(/[-_/+.]/gu,' '))) return '';
      return u.href;
    } catch { return ''; }
  }
  function navTarget(el, form) {
    const raw = (form ? (el.getAttribute('formtarget') ?? form.getAttribute('target')) : el.getAttribute('target')) ??
      el.ownerDocument?.querySelector('base[target]')?.getAttribute('target') ?? '';
    return ['', '_self', '_blank'].includes(raw.toLowerCase()) ? raw.toLowerCase() : null;
  }
  // A heading link describes a reading destination. Never activate the anchor
  // or change the hash: sites can attach unrelated actions to either event.
  const copySection = /(?:링크|주소)\s*(?:를\s*)?복사|\bcopy\b.*\b(?:link|url|permalink)\b/iu;
  function sectionHeading(el,name) {
    if (!el.isConnected || !el.matches('a[href]') || !name || el.closest(headings+',form,fieldset,dialog,[role=dialog],[role=alertdialog],[aria-modal=true]') ||
        el.hasAttribute('download') || el.relList?.contains('payment') || !['','_self'].includes(navTarget(el)) ||
        el.matches('[aria-disabled=true]') || el.hasAttribute('role') && el.getAttribute('role')!=='link' ||
        copySection.test([name,el.getAttribute('aria-label'),el.getAttribute('title')].join(' '))) return null;
    let id;
    try {
      const target=new URL(el.href), currentURL=new URL(location.href);
      if (!target.hash || target.hash.includes(':~:')) return null;
      id=decodeURIComponent(target.hash.slice(1)); target.hash=''; currentURL.hash='';
      if (target.href!==currentURL.href) return null;
    } catch { return null; }
    const heading=el.getRootNode().getElementById(id);
    if (!heading?.isConnected || !heading.matches(headings) || privateElement(heading) ||
        heading.isContentEditable || !heading.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})) return null;
    // A trailing permalink icon or copy button belongs to the heading, but is
    // not part of its title. The source must itself carry the matching caption.
    let title=heading.innerText.trim();
    for (const control of [...heading.querySelectorAll('a[href],button,[role=button]')].reverse()) {
      const caption=control.innerText.trim();
      if (caption && title.endsWith(caption)) title=title.slice(0,-caption.length).trim();
    }
    const normalize=text=>text.replace(/\s+/gu,' ').trim();
    return normalize(title)===name && normalize(el.innerText)===name ? heading : null;
  }
  function navigation(el) {
    if (el.matches('a[href]')) {
      // An SVG <a> exposes href as an SVGAnimatedString, not its URL. Never vet a stand-in string.
      if (typeof el.href !== 'string') return null;
      const u = publicURL(el.href,information.test(E.label(el))), target = navTarget(el);
      return u && target !== null && !el.hasAttribute('download') && !el.relList?.contains('payment')
        ? {url:u.href,newTab:target === '_blank'} : null;
    }
    return el.type==='submit' ? searchNavigation(el) : null;
  }
  function searchNavigation(el, includeDefaults=false) {
    if (!el?.isConnected || !E.visible(el) || privateElement(el) || blocked(el,E.label(el))) return null;
    // Only a GET search with one named search field and no extra successful controls.
    const form = el.form;
    const textbox='input[type=search],input[type=text],input:not([type])';
    // A search widget can use a single-line textarea with an explicit search role.
    const implicit=el.matches(textbox) || el.matches('textarea') && !/[\r\n]/u.test(el.value) &&
      (/^(?:combobox|searchbox)$/u.test(el.getAttribute('role') || '') || form?.getAttribute('role')==='search');
    if (!form || !implicit && (!el.matches('button,input[type=submit]') || el.type!=='submit') ||
        (el.getAttribute('formmethod') || form.method || '').toLowerCase() !== 'get') return null;
    if (implicit && ['formaction','formmethod','formtarget','formenctype'].some(k=>el.hasAttribute(k))) return null;
    // The implicit Enter path may ignore a sibling button's generic search caption ("Submit this Search").
    // Any other consequential caption, form title, credential field or override still disqualifies the form.
    if (implicit && [...form.elements].some(b=>b!==el && (!b.disabled && b.type==='image' || b.type==='submit' &&
        (['formaction','formmethod','formtarget','formenctype'].some(k=>b.hasAttribute(k)) || blocked(b,E.label(b),searchSubmitCaption))))) return null;
    const u = publicURL(el.getAttribute('formaction') || form.action || location.href), target = navTarget(el,form);
    if (!u || u.origin !== location.origin || target === null) return null;
    const fields = [...form.elements].filter(field => field.name && !field.disabled && !field.matches(':disabled') && !field.closest('datalist') &&
      !field.matches('button,input[type=submit],input[type=button],input[type=reset]'));
    const field = implicit ? el : fields[0];
    if (!fields.includes(field) || !implicit && (fields.length!==1 || el.name)) return null;
    // Sites add hidden defaults such as a language. Enter may submit them like the
    // browser does, but not credentials, and never keeps or reports their values.
    const extras=fields.filter(f=>f!==field);
    if (extras.length>30 || extras.some(f=>!f.matches('input[type=hidden]') || f.hasAttribute('dirname') || f.name===field.name ||
        sensitive.test(f.name) || /token|auth|session|secret|signature|^key$|credential|password|^_?[cx]srf/iu.test(f.name))) return null;
    if (!(implicit || field.matches(textbox)) || privateElement(field) ||
        !E.visible(field) || field.hasAttribute('dirname') || !field.value.trim() ||
        sensitive.test(field.value) || secret(field.value)) return null;
    const searchForm = form.getAttribute('role') === 'search' || !!form.parentElement?.closest('search');
    const searchField = field.type === 'search' || field.getAttribute('role') === 'searchbox';
    const label = [E.label(el), E.label(field)].join(' ');
    if (/(?:comment|message|action|e-?mail|address|credential|auth|token|password|session|secret|signature|cmd|operation|intent|method)/iu.test(field.name)) return null;
    // Trust the published search semantics, including unfamiliar field names and
    // localized paths. Action endpoints are ineligible even if styled as search.
    const path = decodeURIComponent(u.pathname).replace(/[-_/+.]/gu,' ');
    if (/\b(?:post|create|write|edit|update|messages?|command|execute|mutate)\b/iu.test(path)) return null;
    const namedQuery = /^(?:q|query|search|term|keyword|search_query)$/iu.test(field.name);
    const labeledSearch = /검색|찾기|\bsearch\b|\bfind\b/iu.test(label);
    if (!searchForm && !searchField && !(namedQuery && labeledSearch)) return null;
    if (extras.length && !namedQuery && !(searchForm && searchField)) return null;
    // The browser encodes a GET submission in the form's charset (e.g. EUC-KR); URLSearchParams always uses UTF-8.
    const charset = String(form.acceptCharset || '').trim().split(/[\s,]+/u)[0] || form.ownerDocument?.characterSet || 'UTF-8';
    if (!/^utf-?8$/iu.test(charset) && /[^\x00-\x7f]/u.test(field.value)) return null;
    if (extras.length) {
      u.search = new URLSearchParams(extras.map(f=>[f.name,f.value])).toString();
      if (!publicURL(u.href)) return null;
    }
    // Only the worker reconstructs Chrome's native GET for navigation attribution.
    // Observations and action checkpoints continue to use the single search term.
    let entries=[[field.name,field.value]];
    if (includeDefaults) {
      const utf8=/^utf-?8$/iu.test(charset);
      if (!utf8 && fields.some(f=>/[^\x00-\x7f]/u.test(f.name+f.value) || f.name==='_charset_')) return null;
      const crlf=text=>text.replace(/\r\n|\r|\n/gu,'\r\n');
      entries=fields.map(f=>[crlf(f.name),f.type==='hidden' && f.name==='_charset_' ? 'UTF-8' : crlf(f.value)]);
    }
    u.search = new URLSearchParams(entries).toString();
    return {url:u.href,newTab:target === '_blank'};
  }
  function controlled(el) {
    if (el.matches('summary') && el.parentElement?.matches('details')) return el.parentElement;
    const id = el.getAttribute('aria-controls') || el.getAttribute('popovertarget');
    return id && !/\s/u.test(id) ? el.getRootNode().getElementById(id) : null;
  }
  function structuralButton(el) {
    if (el.matches('label[for]')) return !!el.control?.matches('input[type=checkbox],input[type=radio]') && !el.control.disabled && !privateElement(el.control);
    if (!el.matches('div,span,a[href]')) return false;
    if (el.matches('a') && el.getAttribute('href')!=='#') return false;
    if (el.hasAttribute('popovertarget') || /^(true|false)$/u.test(el.getAttribute('aria-expanded'))) return true;
    return !!(el.matches('div,span') && (el.hasAttribute('onclick') || controlled(el)) &&
      (el.tabIndex>=0 || getComputedStyle(el).cursor==='pointer'));
  }
  const dialogs='dialog,[role=dialog],[role=alertdialog],[aria-modal=true]';
  const closeLabel=/^(?:(?:close|dismiss)(?: (?:the )?(?:dialog|modal|popup|window))?|(?:(?:대화\s*상자|창|팝업|모달)\s*)?닫기)$/iu;
  function containsCredentialOrPaymentField(scope) {
    if (!scope) return false;
    // A form's controls can live outside its DOM subtree. Inspect their semantics only.
    const fields = scope.elements || scope.querySelectorAll('input[type=password],input[autocomplete],textarea[autocomplete],select[autocomplete]');
    // A form control named "elements" can shadow the native collection.
    if (fields.nodeType || typeof fields[Symbol.iterator] !== 'function') return true;
    for (const field of fields) {
      if (field.type === 'password' || (field.getAttribute('autocomplete') || '').split(/\s+/u)
        .some(token => /^(?:one-time-code|(?:current|new)-password|webauthn|cc-.+|transaction-.+)$/iu.test(token))) return true;
    }
    return false;
  }
  const consequentialDialog=/삭제|제거|탈퇴|해지|폐기|결제|구매|송금|이체|카드\s*번호|주문|변경\s*사항|저장하지|확정|정말|\b(?:delete\w*|delet(?:ing|ion)|remove\w*|eras(?:e|ing)|discard\w*|deactivat\w*|unsubscrib\w*|cancel (?:the )?(?:subscription|order)|close (?:your |this )?account|pay(?:ment)?|checkout|purchase|place order|credit card|buy|transfer|refund|withdraw|publish|send now|upload|unsaved|confirm\w*|are you sure)\b/iu;
  // undefined = ordinary control, null = a close-looking control that cannot safely dismiss this dialog.
  function dismissal(el,name) {
    if (!closeLabel.test(name)) return undefined;
    const dialog=el.closest(dialogs);
    if (!dialog) return undefined;
    if (privateElement(el) || privateElement(dialog) || !E.visible(el) || !E.visible(dialog) ||
        dialog.matches('[role=alertdialog]') || !el.matches('button,div[role=button],span[role=button]') ||
        el.closest('a[href]') || ['form','href','formaction','formmethod','formtarget','formenctype','command','commandfor','popovertarget'].some(k=>el.hasAttribute(k)) ||
        el.matches('button') && (el.hasAttribute('type') && el.type!=='button' || (el.form || el.closest('form')) && el.type!=='button'))
      return null;
    const captions=[el.getAttribute('aria-label'),el.getAttribute('title'),el.innerText].map(v=>v?.trim()).filter(Boolean);
    if (captions.some(v=>!closeLabel.test(v) && !/^[×✕✖x]$/iu.test(v))) return null;
    const headingIds=[dialog.getAttribute('aria-labelledby'),dialog.getAttribute('aria-describedby')].filter(Boolean).join(' ').split(/\s+/u);
    const labels=headingIds.filter(Boolean).map(id=>dialog.getRootNode().getElementById(id)?.textContent);
    if (consequentialDialog.test([dialog.getAttribute('aria-label'),dialog.innerText,...labels].join(' ')) ||
        [...dialog.querySelectorAll('button,[role=button],input[type=submit]')].some(b=>consequentialDialog.test(E.label(b))) ||
        containsCredentialOrPaymentField(dialog)) return null;
    // Closing a dialog with an existing draft can lose the user's input. Inspect only whether a field is occupied.
    const fields=dialog.querySelectorAll('input:not([type]),input[type=text],input[type=email],input[type=password],textarea,[contenteditable=true]');
    if ([...fields].some(field=>field.isContentEditable ? !!field.textContent?.length : !!field.value?.length)) return null;
    return dialog;
  }
  const searchSubmitCaption=/\bsubmit(?:\s+(?:this|the|your|a))?\s+search\b|\bsearch\s+submit\b|검색어?\s*제출/giu;
  function blocked(el,name,neutralCaption) {
    if (el.matches('a[href]') && copySection.test([name,el.getAttribute('title'),el.getAttribute('aria-label')].join(' '))) return true;
    const owner=el.form || el.closest('dialog,[role=dialog],[role=alertdialog],form,fieldset');
    const localTitle=owner?.querySelector('legend,'+headings);
    const consequential=s=>dangerous.test(s.replace(/\b((?:(?:reverse|alphabetical|ascending|descending|sort(?:ing)?|display)\s+)+)order\b/giu,'$1'));
    if (consequential([owner?.getAttribute('aria-label'),localTitle && visibleText(localTitle)].join(' ')) ||
        containsCredentialOrPaymentField(owner)) return true;
    const labels = [name,el.getAttribute('title'),el.getAttribute('aria-label'),el.matches('button,a,[role=button]') ? el.innerText : '']
      .filter(Boolean).map(label=>neutralCaption ? label.replace(neutralCaption,' ') : label);
    if (el.matches('input[type=checkbox],input[type=radio],[role=checkbox],[role=switch],[role=radio]') &&
        /\b(?:consent|terms|privacy policy|subscribe|accept|authorize)\b|약관|수신\s*동의|개인정보|구독/u.test(labels.join(' ').toLowerCase())) return true;
    const passive = !owner && (el.matches('a[href],summary') || controlled(el) &&
      /^(true|false)$/u.test(el.getAttribute('aria-expanded')));
    return labels.some(label => consequential(label) && !(passive && information.test(label) && !operation.test(label)));
  }
  function navigationFor(el) {
    if (!el?.isConnected || !E.visible(el) || privateElement(el) || blocked(el,E.label(el))) return null;
    return structuralButton(el) || sectionHeading(el,E.label(el)) ? null : navigation(el);
  }
  function actionsFor(row) {
    const {element:el,name,editor} = row;
    if (row.scroll) return ['scroll'];
    if (privateElement(el) || blocked(el,name)) return [];
    if (row.unnamed && !(controlled(el) && /^(true|false)$/u.test(el.getAttribute('aria-expanded')) ||
        /^(menu|listbox|dialog)$/u.test(el.getAttribute('aria-haspopup')))) return [];
    if (structuralButton(el) && !el.form && !el.closest('form') && !el.matches('[aria-disabled=true]') &&
        (!el.closest('a[href]') || el.matches('a[href="#"]'))) return ['click'];
    if (el.matches('a[href]') || el.form && el.type === 'submit') return navigation(el) ? ['click'] : [];
    if (rangeOf(el) || (el.matches('select') && !el.multiple && options(el).length)) return ['select'];
    if (el.matches('input[type=checkbox],input[type=radio],[role=checkbox][aria-checked],[role=radio][aria-checked],[role=switch][aria-checked]') &&
        !el.closest('a[href]')) return ['click'];
    if ((editor || el.editContext || el.matches('input,textarea') || el.isContentEditable) && T?.allowed(el)) return ['type'];
    if (E.safeButton(el)) return ['click'];
    // An ordinary local button may reveal content without any ARIA state. Its click
    // still needs a separately observed result before the planner can continue.
    const localButton = el.matches('button,input[type=button]') && (!el.hasAttribute('type') || el.type==='button') ||
      el.matches('[role=button],[role=menuitem],[role=option],[role=tab]') && !el.matches('input,button,a,select') && !el.hasAttribute('href');
    if (localButton && /[\p{L}\d]/u.test(name) && !el.closest('a[href]') && !el.hasAttribute('formaction') &&
        (!el.closest('form') && !el.form || el.type==='button')) return ['click'];
    return [];
  }
  function plainReplace(el) {
    if (!el.matches('textarea,input[type=text],input[type=search],input:not([type])') ||
        globalThis.YogiCodeTask?.isCodeSurface?.(el) || el.hasAttribute('data-language') ||
        /코드\s*(?:셀|편집기)|\b(?:source code|code editor|code cell)\b/iu.test(E.label(el))) return false;
    return !privateElement(el) && !blocked(el,E.label(el)) && T?.allowed(el);
  }
  function dictationField(el) {
    if (!el || sensitive.test(E.label(el) || '')) return false;
    if (!el.isContentEditable) return plainReplace(el);
    return !globalThis.YogiCodeTask?.isCodeSurface?.(el) && !el.closest('pre,code,[data-language]') && !privateElement(el) &&
      !blocked(el,E.label(el)) && T?.allowed(el);
  }
  const declaredLink=(r,actions)=>actions.includes('click') && !!r.issuedNav && r.issuedNav.url!==location.href && r.element.matches('a[href]');
  function supported(r) {
    if (r.section) return {actions:['click'],keys:[]};
    const dialog = !r.scroll ? dismissal(r.element,r.name) : undefined;
    if (dialog !== undefined) return {actions:dialog ? ['click'] : [],keys:[]};
    const actions = actionsFor(r);
    if (r.scroll || privateElement(r.element) || blocked(r.element,r.name)) return {actions,keys:[]};
    // A link the site already opens in a new tab needs no second way to do the same thing:
    // its own click is the one activation, and Chrome attributes the child to this tab.
    if (declaredLink(r,actions) && !r.issuedNav.newTab) actions.push('open_tab');
    const keys=globalThis.YogiAgentKeys?.keysFor(r.element) || [];
    if (keys.length) actions.push('press');
    if (actions.includes('type') && plainReplace(r.element)) actions.push('replace');
    return {actions,keys};
  }
  let nextTargetNumber = 0;
  const tokens = () => [...crypto.getRandomValues(new Uint32Array(3))].map(v => v.toString(36)).join('');
  function keyOf(s) {
    let h = 2166136261;
    for (const ch of s) h = Math.imul(h ^ ch.codePointAt(0),16777619);
    return 'p'+(h>>>0).toString(36);
  }
  function selectionState(el) {
    return [stateText(el),el.tagName==='SELECT'?el.selectedIndex:'',rangeOf(el)?el.value:'',
      el.matches('label[for]')?el.control?.checked:''].join('/');
  }
  // No image data or SVG paths leave the document. Only an isolated, icon-sized
  // SVG inside a known, caption-less control can be sampled by the local worker.
  let checkVisual = () => null;
  let activeClick = () => false;
  let decisionNodes = () => null;
  function glyphBox(row) {
    const el=row.element;
    if (row.editor || row.scroll || privateElement(el) || blocked(el,row.name) || el.isContentEditable ||
        !el.matches('button,[role=button],[role=tab],summary') ||
        // SVG elements (e.g. <svg role=button>) have no innerText; they never hold an inner glyph SVG either.
        typeof el.innerText !== 'string' || el.innerText.trim() ||
        el.closest('form,[contenteditable],pre,code,article [role=document],iframe,object') ||
        el.querySelector('img,image,canvas,iframe,object,embed,input,textarea,video,picture,[contenteditable]')) return null;
    const svgs=el.querySelectorAll('svg');
    if (svgs.length!==1) return null;
    const svg=svgs[0], parts=svg.querySelectorAll('*');
    if (!parts.length || parts.length>12 || [...parts].some(node=>
        !['g','path','line','polygon','polyline','rect','circle','ellipse','title'].includes(node.localName))) return null;
    for (const part of [el,svg,...parts]) {
      if (part.localName==='title') continue;
      const style=getComputedStyle(part);
      if (style.backgroundImage!=='none' || style.maskImage!=='none' || style.filter!=='none' ||
          /url\(/iu.test([style.fill,style.stroke,style.clipPath].join(' '))) return null;
    }
    const box=svg.getBoundingClientRect(), bounds=el.getBoundingClientRect();
    if (box.width<9 || box.height<9 || box.width>48 || box.height>48 ||
        box.left<0 || box.top<0 || box.right>innerWidth || box.bottom>innerHeight ||
        box.left<bounds.left-1 || box.top<bounds.top-1 || box.right>bounds.right+1 || box.bottom>bounds.bottom+1) return null;
    for (const fx of [0.05,0.5,0.95]) for (const fy of [0.05,0.5,0.95]) {
      const x=box.left+fx*box.width, y=box.top+fy*box.height;
      let hit=document.elementFromPoint(x,y);
      while (hit?.shadowRoot) {
        const inner=hit.shadowRoot.elementFromPoint(x,y);
        if (!inner || inner===hit) break;
        hit=inner;
      }
      if (!hit || !(hit===el || hit===svg || svg.contains(hit))) return null;
    }
    return [box.left,box.top,box.width,box.height].map(n=>Math.round(n*10)/10);
  }
  function viewport(items,batch) {
    if (!items.length || typeof innerWidth!=='number' || !document.hasFocus?.() || document.visibilityState!=='visible' ||
        globalThis.visualViewport && (visualViewport.scale!==1 || visualViewport.offsetTop || visualViewport.offsetLeft)) return null;
    return {version:1,batch,width:innerWidth,height:innerHeight,dpr:devicePixelRatio,items};
  }
  function caretUnchanged(mark) {
    if (!mark || !T.current(mark)) return false;
    const field=mark.field || mark.el;
    if (typeof mark.start==='number') {
      const input = mark.context || field;
      return input.selectionStart===mark.start && input.selectionEnd===mark.end;
    }
    if (!mark.range) return true;
    const selection=field.getRootNode().getSelection?.() || globalThis.getSelection?.();
    if (!selection?.rangeCount) return false;
    const actual=selection.getRangeAt(0);
    return actual.startContainer===mark.range.startContainer && actual.endContainer===mark.range.endContainer &&
      actual.startOffset===mark.range.startOffset && actual.endOffset===mark.range.endOffset;
  }
  const subjectControls='button,a[href],summary,input,textarea,select,[role=button],[role=link],[role=tab],[role=menuitem],[role=checkbox],[role=switch],[role=radio],[role=slider],[role=textbox]';
  const subjectText='p,li,th,td,dt,dd,figcaption,caption,output,h1,h2,h3,h4,h5,h6,[role=heading]';
  function subjectCaption(node) {
    if (!node || !E.visible(node) || privateElement(node) || node.isContentEditable) return '';
    if (E.containsPrivateMetadata?.(node) || node.querySelector(privateArea+',input,textarea,select,[contenteditable]:not([contenteditable=false]),pre,code'))
      return clean(visiblePassages(node,{ranges:200},()=>false,null,true).join(' '));
    return visibleText(node);
  }
  function describeSubject(el, clip) {
    if (!el?.isConnected || privateElement(el) || !E.visible(el) ||
        el.closest('[contenteditable]:not([contenteditable=false]),[role=log],pre,code,[data-language],[aria-roledescription*="editor" i]')) return null;
    const control=el.matches(subjectControls);
    let name;
    if (control) {
      if (el.querySelector('input,textarea,[contenteditable]:not([contenteditable=false]),[data-private],[data-sensitive]')) return null;
      const ids=(el.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean);
      const labels=ids.map(id=>subjectCaption(el.getRootNode().getElementById(id))).filter(Boolean);
      const field=el.matches('input,textarea,select,[role=textbox]') || el.isContentEditable || !!el.editContext;
      name=clean(labels.join(' ')) || clean(el.getAttribute('aria-label')) ||
        clean(Array.from(el.labels || [],subjectCaption).filter(Boolean).join(' ')) ||
        (!field && subjectCaption(el)) || clean(el.getAttribute('placeholder')) || clean(el.getAttribute('title')) ||
        (el.matches('input[type=image]') && clean(el.getAttribute('alt')));
    } else {
      const area=el.closest(documentArea) || el.ownerDocument.body;
      if (el.closest(nonReading) || [...area.querySelectorAll(composer)].some(n=>
          !n.matches('textarea[role=combobox],[role=searchbox]') && !n.closest('search,[role=search]') && painted(n))) return null;
      name=visiblePassages(el,{ranges:240},child=>!inlineBox(child),clip).join(' ').slice(0,210);
    }
    if (!name || secret(name) || sensitive.test(name)) return null;
    return {name, role:control ? E.role(el) : 'text', context:relatedContext(el), control};
  }
  function pageEvidence(trees, terms, evidence, retained) {
    const structure = [], content=[], passages=[], screen=[], safeAreas=new Map(), budget={ranges:600};
    // A search box is not a place where private messages are written.
    const safe=area=>{
      if (!safeAreas.has(area)) safeAreas.set(area,![...area.querySelectorAll(composer)].some(el=>
        !el.matches('textarea[role=combobox],[role=searchbox]') && !el.closest('[role=search],search') && painted(el)));
      return safeAreas.get(area);
    };
    const screenBudget={ranges:900};
    for (const tree of trees) {
      if (screen.length<12) screen.push(...screenText(tree,safe,screenBudget).slice(0,12-screen.length));
      for (const node of tree.querySelectorAll(readings)) {
        if (passages.length>=8 || !budget.ranges) break;
        const area=node.closest('main,[role=main]') || node.closest(documentArea);
        const table=node.matches('tr,[role=row]');
        if (!area && !table || node.closest(privateArea+','+nonReading)) continue;
        // Editable documents and conversation threads frequently use ordinary
        // article/list/paragraph markup for private text alongside a composer.
        if (area && !safe(area)) continue;
        for (const text of visiblePassages(node,budget)) {
          if (!area && !terms.some(t=>text.toLowerCase().includes(t))) continue;
          if (!passages.includes(text)) passages.push(text);
          if (passages.length>=8) break;
        }
      }
      if (content.length<8) {
        for (const node of tree.querySelectorAll(outputs)) {
          if (!E.visible(node) || node.closest(nonReading)) continue;
          const text=visibleText(node);
          if (!text || content.includes(text)) continue;
          content.push(text);
          if (content.length>=8) break;
        }
      }
      for (const node of tree.querySelectorAll(headings+',dialog[open],[role=dialog],[role=menu]')) {
        if (structure.length>=12) break;
        if (node.matches(headings) && node.closest(nonReading)) continue;
        const label = node.matches(headings) ? headingName(node) : E.visible(node) && !privateElement(node) &&
          (clean(node.getAttribute('aria-label')) || headingName(node.querySelector(headings)));
        if (label && !structure.includes(label)) structure.push(label);
      }
      if (structure.length>=12) break;
    }
    // These lines were written above in the display language.
    const inputLine=uiText`${''} · 입력 확인 ${''}`, chosen=' · '+uiText`선택 ${''}`, value=uiText`현재 값 ${''}`;
    const edited=evidence.filter(s=>s.includes(inputLine));
    const active=evidence.filter(s=>/checked=true|selected=true/.test(s) || s.includes(chosen) || s.includes(value)).slice(0,5);
    const summary=retained.length>1 ? [uiText`조작 결과 재확인 · ${retained.slice(0,4).join(' / ').slice(0,276)}`] : [];
    const moreText = [...passages,...content,...structure].filter(text=>!screen.some(line=>line.includes(text)));
    const ordered = [...summary, ...retained, ...edited, ...active,
      ...content.slice(0,4), ...screen, ...moreText, ...evidence];
    return [...new Set(ordered)].slice(0,24);
  }

  const lists='table,[role=table],[role=grid],ol,ul,[role=list]';
  const listRows='tr,[role=row],li,[role=listitem]';
  const outsideList=nonReading+',aside,header,footer,[role=complementary],[role=banner]';
  function listLabel(group) {
    const own=clean(group.getAttribute('aria-label'));
    const ids=(group.getAttribute('aria-labelledby') || '').split(/\s+/u).filter(Boolean);
    const labels=ids.map(id=>headingName(group.getRootNode().getElementById(id))).filter(Boolean);
    const previous=group.previousElementSibling;
    return own || clean(labels.join(' ')) || headingName(group.querySelector('caption')) ||
      (previous?.matches(headings) && headingName(previous)) || '';
  }
  function listLimits(group,rows,tree,area,label) {
    const search='input[type=search],[role=searchbox],search input,[role=search] input';
    const filtered=[...area.querySelectorAll(search+',input[type=text],input:not([type])')].some(el=>
      E.visible(el) && !privateElement(el) && (el.matches(search) || /search|filter|검색|필터/iu.test(E.label(el))) &&
      (el.matches('input,textarea') ? !!el.value.trim() : el.isContentEditable && !!el.textContent.trim()));
    if (filtered) return uiText`검색 필터 적용 중`;
    const paging='a[rel~=next],a[rel~=prev],nav[aria-label],[role=navigation][aria-label]';
    const pages=tree.querySelector('link[rel~=next],link[rel~=prev]') || [...area.querySelectorAll(paging)].some(el=>
      painted(el) && (el.matches('a[rel]') || /pagination|page navigation|페이지|쪽 이동/iu.test(el.getAttribute('aria-label'))));
    const region=group.closest('section,article,[role=region]') || area;
    const pageControl=/^(?:(?:go to (?:the )?)?(?:next|prev(?:ious)?)(?: page)?|(?:load|show|view) more(?: (?:rows|results|items|entries))?|다음(?:\s*(?:페이지|쪽))?|이전(?:\s*(?:페이지|쪽))?|(?:결과|항목|목록)?\s*더\s*(?:보기|불러오기))$/iu;
    const anotherPage=pages || [...region.querySelectorAll('button,a[href],[role=button]')].some(el=>{
      if (!painted(el) || el.closest(lists) && !el.closest('tfoot')) return false;
      return el.getAttribute('aria-current')==='page' || pageControl.test(E.label(el));
    });
    if (anotherPage) return uiText`다른 페이지도 확인해야 함`;
    const siblings=[...area.querySelectorAll(lists)].filter(el=>el!==group && !el.closest(outsideList) && !group.contains(el));
    if (siblings.some(el=>!label || label===listLabel(el))) return uiText`같은 문서에 더 확인할 목록이 있음`;
    const dataRows=rows.filter(row=>!row.matches('tr,[role=row]') || row.querySelector('td,[role=cell],[role=gridcell]'));
    if (!dataRows.length || dataRows.every(row=>[...row.querySelectorAll('a[href]')].some(link=>
        row.innerText.trim()===link.innerText.trim()))) return uiText`링크가 가리키는 원문을 확인해야 함`;
    const count=group.getAttribute('aria-rowcount');
    if (count!==null && Number(count)!==rows.length || rows.some(row=>{
      const size=row.getAttribute('aria-setsize');
      return size!==null && Number(size)!==rows.length;
    }) || group.closest('[aria-busy=true]')) return uiText`아직 일부만 읽음`;
    return '';
  }
  function create({host,signal:scopeSignal,backgroundAllowed,subject} = {}) {
    let rows = new Map(), batch = '', url = '', originalQuestion = '', busy = false;
    const attempts = new WeakMap(), marks = new WeakMap(), lastObserved = new WeakMap(), writes = new WeakMap();
    const guidedInputs=new WeakMap();
    const scrollKeys=new WeakMap();
    let nextScrollKey=0;
    // Previously verified controls may be above the viewport when the last
    // subtask finishes. Recheck only those exact nodes in this same document.
    const confirmed=new Map();
    function liveFact(r,edit) {
      const el=r.element;
      if (!el.isConnected || privateElement(el) || el.closest('[hidden],[inert],[aria-hidden=true]') ||
          !el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) || modelName(el)!==r.name) return '';
      let detail;
      if (edit) {
        if (writtenContent(el)!==edit.after) return '';
        const excerpt=clean(edit.value);
        if (!excerpt) return '';
        const lines=edit.value.split(/\r\n|\r|\n/).length;
        detail=uiText`입력 확인 ${lines>1?uiText`${lines}줄 · `:''}${excerpt.slice(0,65)}`;
      } else if (el.tagName==='SELECT') {
        const choice=clean(el.selectedOptions?.[0]?.label);
        if (choice) detail=uiText`선택 ${choice}`;
      } else if (rangeOf(el)) detail=uiText`현재 값 ${el.value}`;
      else detail=stateText(el);
      return detail ? r.name+' · '+detail : '';
    }
    // Read applied values from their owning controls. Menu option text alone is never a receipt.
    function valueEvidence(expected) {
      if(!current())return [];
      const result=new Set();
      for (const r of rows.values()) {
        const el=r.element;
        if (!el?.isConnected || privateElement(el) || modelName(el)!==r.name || relatedContext(el)!==r.context || !el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})) continue;
        const written=writes.get(el);
        let actual;
        if (el.tagName==='SELECT') actual=el.selectedOptions?.[0]?.label;
        else if (el.matches('input[type=range],input[type=number]')) actual=el.value;
        else if (el.matches('[role=slider],[role=spinbutton]')) actual=el.getAttribute('aria-valuetext') || el.getAttribute('aria-valuenow');
        else if (written && writtenContent(el)===written.after) actual=written.after;
        else if (el.matches('[role=combobox]') && !el.matches('input,textarea')) actual=el.getAttribute('aria-valuetext');
        if (actual==null || !r.name || clean(actual)!==clean(expected)) continue;
        result.add(([r.context,r.name].filter(Boolean).join(' · ').slice(0,135)+' · '+uiText`현재 값 `+clean(actual)).slice(0,300));
        if (result.size===20) break;
      }
      return [...result];
    }
    function rememberFact(r,edit) {
      const fact=liveFact(r,edit);
      confirmed.delete(r.element);
      if (!fact) return;
      if (confirmed.size>=12) confirmed.delete(confirmed.keys().next().value);
      confirmed.set(r.element,{r,edit,fact});
    }
    function recentFacts() {
      const facts=[];
      for (const [el,{r,edit,fact}] of confirmed) {
        if (liveFact(r,edit)===fact) facts.push(fact);
        else confirmed.delete(el);
      }
      return facts.reverse();
    }
    function guidedReplacement(id,value) {
      const row=resolve(id);
      if (!row || !supported(row).actions.includes('replace') || !value || writtenContent(row.element)!==value)
        return null;
      const previous=guidedInputs.get(row.element);
      if (previous?.expected!==value && !originalQuestion.includes(value)) return null;
      rememberFact(row,{after:value,value});
      // A native field can defer its change handler until the user leaves it.
      // Only offer Tab for a still-focused field whose exact input we witnessed.
      for (const [focusId,candidate] of rows) {
        const el=candidate.element, edit=guidedInputs.get(el);
        if (edit && el.matches('input,textarea') && el.getRootNode().activeElement===el &&
            writtenContent(el)===edit.after && resolve(focusId)) return {focusId};
      }
      return {};
    }
    function current() {
      return !scopeSignal?.aborted && url === location.href &&
        (document.visibilityState === 'visible' || backgroundAllowed?.() === true);
    }
    function modelName(el,rawName) {
      if (privateElement(el)) return '';
      if (subject) return describeSubject(el)?.name || '';
      const name=rawName || E.label(el);
      if (!name && el.matches('input,textarea') && T?.allowed(el)) {
        return el.type==='search' ? uiText`검색 입력칸` : uiText`텍스트 입력칸`;
      }
      if (!name && glyphBox({element:el,name:''})) return uiText`이름 없는 아이콘`;
      return clean(name) || (el.isContentEditable || el.editContext ? uiText`본문 편집기` : '');
    }
    function modelRole(el, editor=globalThis.YogiCodeTask?.isCodeSurface?.(el)) {
      if (editor) return 'textbox';
      return structuralButton(el) ? 'button' : el.getAttribute('role')==='option' ? 'option' : E.role(el);
    }
    function candidateNavigation(row) {
      if (row.scroll || row.section || structuralButton(row.element) || blocked(row.element,row.name)) return null;
      return navigation(row.element);
    }
    function resolve(id) {
      const row = rows.get(id);
      if (!row || !current() || !row.element.isConnected || privateElement(row.element)) return null;
      if (subject && !subject.read().length) return null;
      const el = row.element;
      if (row.scroll) {
        const modal = document.querySelector('dialog:modal,[aria-modal=true]');
        if (modal && E.visible(modal) && !modal.contains(el)) return null;
        if (el !== document.scrollingElement && !E.visible(el)) return null;
      } else if (E.anchor(el)!==row.anchor || !E.visible(row.anchor) || modelName(el) !== row.name || modelRole(el) !== row.role || relatedContext(el) !== row.context ||
          selectionState(el) !== row.initialState || dismissal(el,row.name) !== row.dismissal ||
          sectionHeading(el,row.name) !== row.section) return null;
      const nav = candidateNavigation(row);
      if (row.issuedNav?.url!==nav?.url || row.issuedNav?.newTab!==nav?.newTab) return null;
      return {...row, existing:!row.scroll && textSize(el)>0, navigation:nav};
    }
    // Remember only rows actually inspected on this document. A later viewport
    // can finish the same list, but a replaced row or a changed value loses credit.
    let lookupURL = '', lookupRows = new WeakMap();
    function inspectLists(term) {
      if (!current() || !term || clean(term)!==term || !document.createRange) return [];
      if (lookupURL!==location.href) { lookupURL=location.href; lookupRows=new WeakMap(); }
      const normalize=text=>String(text || '').normalize('NFC').replace(/\s+/gu,' ').trim();
      const word=char=>char && /[\p{L}\p{M}\p{N}_]/u.test(char);
      const needle=normalize(term).toLowerCase();
      function matchIndex(text) {
        const line=normalize(text).toLowerCase();
        for (let i=line.indexOf(needle); i>=0; i=line.indexOf(needle,i+1)) {
          if (!(word(needle[0]) && word(line[i-1])) && !(word(needle.at(-1)) && word(line[i+needle.length]))) return i;
        }
        return -1;
      }
      const checks=[], budget={ranges:1800};
      for (const tree of E.roots(host)) {
        for (const group of tree.querySelectorAll(lists)) {
          if (checks.length>=12) return checks;
          if (group.closest(outsideList) || privateElement(group) || !E.visible(group)) continue;
          const area=group.closest(documentArea) || (tree.host ? tree : group.ownerDocument.body);
          if (area && [...area.querySelectorAll(composer)].some(el=>!el.matches('[role=searchbox],textarea[role=combobox]') &&
              !el.closest('search,[role=search]') && painted(el))) continue;
          const rows=[...group.querySelectorAll(listRows)].filter(row=>row.closest(lists)===group);
          if (!rows.length) continue;
          const title=clean(document.title), label=listLabel(group);
          const source=[location.hostname,title,label].filter((v,i,all)=>v && all.indexOf(v)===i).join(' · ').slice(0,120);
          let inspected=0, matched=false;
          for (const row of rows) {
            const saved=lookupRows.get(row);
            if (!saved) {
              const box=row.getBoundingClientRect();
              if (box.bottom<=0 || box.top>=innerHeight || box.right<=0 || box.left>=innerWidth) continue;
            }
            if (privateElement(row) || !painted(row) || row.querySelector(privateArea+','+nonReading) || E.containsPrivateMetadata?.(row)) continue;
            if (!E.visible(row)) {
              if (saved?.group===group && saved.term===term && saved.text===normalize(row.innerText)) inspected++;
              continue;
            }
            const fields=row.matches('tr,[role=row]') ? [...row.querySelectorAll('td,th,[role=cell],[role=gridcell],[role=rowheader],[role=columnheader]')]
              .filter(cell=>cell.closest(listRows)===row) : [row];
            let full=fields.length>0;
            for (const field of fields) {
              const rendered=visiblePassages(field,budget,()=>false).join(' ');
              const pos=matchIndex(rendered);
              if (pos>=0) {
                const quote=rendered.slice(Math.max(0,pos-12),pos+term.length+18);
                const line=uiText`원문 ${source} · “${term}” 확인 · ${quote}`;
                const href=location.href;
                const currentMatch=()=>current() && location.href===href && field.closest(lists)===group &&
                  !group.closest(outsideList) && clean(document.title)===title && listLabel(group)===label && !privateElement(field) && E.visible(field) &&
                  visiblePassages(field,{ranges:200},()=>false).join(' ')===rendered;
                checks.push({line,element:field,found:true,currentMatch});
                matched=true;
                break;
              }
              if (!rendered || normalize(rendered)!==normalize(field.innerText)) full=false;
            }
            if (matched) break;
            if (full) {
              inspected++;
              lookupRows.set(row,{group,term,text:normalize(row.innerText)});
            } else lookupRows.delete(row);
          }
          if (matched) continue;
          const limit=inspected===rows.length ? listLimits(group,rows,tree,area || tree,label) : '';
          if (limit && inspected) checks.push({line:uiText`원문 ${source} · ${inspected}개 행 확인 · ${limit}`,partial:true});
          else if (!limit && (title || label) && inspected===rows.length)
            checks.push({line:uiText`원문 ${source} · 이 목록에서 읽은 ${inspected}개 행에 “${term}” 없음`,found:false});
          else if (inspected) checks.push({line:uiText`원문 ${source} · ${inspected}/${rows.length}개 행 확인 · 아직 일부만 읽음`,partial:true});
        }
      }
      return checks;
    }
    function observe(question = '') {
      if (url!==location.href) confirmed.clear();
      rows = new Map(); batch = tokens(); url = location.href;
      originalQuestion = String(question).slice(0,1200);
      const candidates = [], evidence = [], seen = new Set(), pool = [];
      if (!current()) return {candidates,evidence};
      const terms = originalQuestion.toLowerCase().match(/[\p{L}\d]{2,}/gu) || [];
      const live=subject?.read();
      const selectionMoved=subject?.mode==='explain' && !live?.length;
      const selected=selectionMoved ? subject.excerpt?.() : live;
      if (subject && !selected?.length) throw Error(uiText`선택한 부분이 바뀌었어요. 현재 화면에서 다시 선택해 주세요.`);
      const selectedEvidence=selected?.map(row=>{
        const target=uiText`사용자가 선택한 ${row.role}의 표시 문구 ${JSON.stringify(row.name)}`;
        return (row.context ? uiText`${target} | 주변 구역 제목 및 위치 ${JSON.stringify(row.context)}` : target).slice(0,295);
      });
      if (subject?.mode==='explain') return {candidates:[],evidence:selectedEvidence,selectionMoved};
      const trees = [...E.roots(host)];
      const related=selected && subject.mode==='locate' && !selected.some(row=>row.control) ?
        selected.map(row=>row.element.closest('li,section,article,fieldset,[role=region],tr')).filter(Boolean) : [];
      const areas = new Set();
      function findScrollArea(start) {
        for (let p=start; p && p!==document.body && p!==document.documentElement; p=p.parentElement || p.getRootNode().host) {
          if (p===host || areas.has(p)) return;
          if (p.clientHeight<=65 || p.scrollHeight-p.clientHeight<=3) continue;
          if (!/^(auto|scroll|overlay)$/u.test(getComputedStyle(p).overflowY)) continue;
          if (privateElement(p) || p.isContentEditable || p.matches('input,textarea,select,[role=textbox]')) continue;
          if (E.visible(p)) { areas.add(p); return; }
        }
      }
      function* controls() {
        yield* E.controls(host, trees);
        for (const tree of trees) {
          for (const el of tree.querySelectorAll('[role=menuitem],[role=option],'+structuralTriggers))
            if (el.matches('[role=menuitem],[role=option]') || structuralButton(el)) yield el;
        }
      }
      for (const raw of controls()) {
        if (selected && !selected.some(row=>row.element===raw) && !related.some(region=>region.contains(raw))) continue;
        if (privateElement(raw) || raw === host) continue;
        const el = T?.surface(raw) || raw;
        if (seen.has(el) || privateElement(el)) continue;
        seen.add(el);
        const anchor = E.anchor(el);
        if (!anchor || !E.visible(anchor)) continue;
        const editor = globalThis.YogiCodeTask?.isCodeSurface?.(el) === true;
        const name = modelName(el);
        if (!name) continue;
        const role = modelRole(el,editor), context = relatedContext(el);
        const relevance = terms.filter(t => (name+' '+context).toLowerCase().includes(t)).length;
        pool.push({element:el,anchor,name,role,context,editor,relevance,unnamed:name===uiText`이름 없는 아이콘` && !E.label(el)});
        findScrollArea(el.parentElement);
      }
      const occurrences = new Map();
      for (const r of pool) {
        const schema = [r.name,r.role,r.context].join('\n');
        const n = occurrences.get(schema) || 0;
        occurrences.set(schema,n+1); r.key = keyOf(schema+'\n'+n);
      }
      const shown = chooseVisibleRows(pool);
      // A reader or drawer can show only prose, with its first control below the fold.
      // Hit-testing discovers the rendered pane; actions are still issued against the element.
      for (const fx of [0.2,0.5,0.8]) for (const fy of [0.25,0.65]) {
        const x=innerWidth*fx, y=innerHeight*fy;
        let hit=document.elementFromPoint(x,y);
        while (hit && hit!==host && hit.shadowRoot) {
          const child=hit.shadowRoot.elementFromPoint(x,y);
          if (!child || child===hit) break;
          hit=child;
        }
        if (hit && hit!==host && !privateElement(hit)) findScrollArea(hit);
      }
      const root=document.scrollingElement;
      if (root && root.clientHeight && root.scrollHeight-root.clientHeight>3) areas.add(root);
      const modal = document.querySelector('dialog:modal,[aria-modal=true]');
      const scrollAreas = [...areas].filter(el => !modal || !E.visible(modal) || modal.contains(el));
      for (const el of (selected ? [] : scrollAreas.slice(-4))) {
        if (el.scrollHeight-el.clientHeight<3 || !el.clientHeight) continue;
        const context = el===document.scrollingElement ? '' : relatedContext(el);
        const name = el===document.scrollingElement ? uiText`페이지 스크롤` : clean(el.getAttribute('aria-label')) || uiText`영역 스크롤`;
        if (!scrollKeys.has(el)) scrollKeys.set(el,keyOf('scroll '+nextScrollKey++));
        shown.push({element:el,anchor:el,name,context,role:'scrollbar',scroll:true,key:scrollKeys.get(el)});
      }
      const endTargets=[];
      for (const r of shown) {
        const id = String(++nextTargetNumber);
        rows.set(id,r);
        if (!r.scroll) {
          r.dismissal=dismissal(r.element,r.name);
          r.section=sectionHeading(r.element,r.name);
        }
        r.initialState=selectionState(r.element);
        r.issuedNav = candidateNavigation(r);
        const opts = r.element.tagName === 'SELECT' ? options(r.element) : undefined;
        const range = rangeOf(r.element);
        const state = r.scroll ? scrollState(r.element) : stateText(r.element);
        const selected = opts && clean(r.element.selectedOptions?.[0]?.label);
        const {actions,keys} = supported(r);
        if (keys.length) r.keyNavigation=Object.fromEntries(keys.map(key=>[key,globalThis.YogiAgentKeys.navigationFor(r.element,key)]));
        const focused=keys.length && focusedChoice(r.element);
        const details = [state,r.section && uiText`목차 · 이 문서의 해당 제목으로 스크롤`,selected && uiText`선택 ${selected}`,range && uiText`현재 값 ${r.element.value}`,focused && uiText`현재 선택 위치 ${focused}`,r.editor && uiText`코드 편집기`,
          actions.includes('type') && (textSize(r.element)>0 ? uiText`내용 있음` : uiText`비어 있음`)].filter(Boolean).join(', ');
        const linkTarget=!r.section && declaredLink(r,actions) ? uiText`링크 기본 동작 · ${r.issuedNav.newTab ? uiText`새 탭에서 열림` : uiText`현재 탭에서 열림`}` : '';
        const candidateState=[linkTarget,details].filter(Boolean).join(', ').slice(0,200);
        candidates.push({id,name:r.name,role:r.role,context:r.context,state:candidateState,actions,...(keys.length?{keys}:{}),...(opts?{options:opts}:{}),...(range?{range}:{})});
        const written = writes.get(r.element);
        if (written && writtenContent(r.element)===written.after && written.after.includes(written.value))
          evidence.unshift(uiText`${r.name} · 입력 확인 ${clean(written.value).slice(0,65)}`);
        const guided=guidedInputs.get(r.element);
        if (guided && guided.after===writtenContent(r.element))
          evidence.unshift(uiText`${r.name} · 입력 확인 ${clean(guided.expected).slice(0,65)}`);
        if (details && !r.scroll && !r.section && evidence.length<14) evidence.push(r.name+' · '+details);
        if (actions.includes('type')) {
          const mark = T.capture(r.element);
          const editor = r.editor ? globalThis.YogiCodeTask?.capture(mark) : null;
          lastObserved.set(r.element, {batch, mark, editor});
          if (editor?.canAppend && textSize(r.element)>0) {
            endTargets.push({row:r,id:String(++nextTargetNumber),name:r.name,context:r.context,state:candidateState});
          }
        }
      }
      for (const target of endTargets.slice(0,Math.max(0,90-candidates.length))) {
        const {row,id,name,context,state}=target;
        rows.set(id,{...row,key:row.key+'_end',atEnd:true});
        candidates.push({id,name,context,role:'textbox',actions:['type'],
          state:[uiText`입력 위치 · 편집기 맨 끝`,state].filter(Boolean).join(', ').slice(0,200)});
      }
      if (selected) return {candidates,evidence:[...selectedEvidence,...evidence].slice(0,20)};
      return {candidates, evidence:pageEvidence(trees, terms, evidence, recentFacts()), ...visualMaps(candidates)};
    }
    function visualMaps(candidates) {
      const result = {};
      if (typeof innerWidth==='number' && typeof innerHeight==='number' && innerWidth>0 && innerHeight>0) {
        const items=[];
        for (const c of candidates) {
          const r=rows.get(c.id);
          if (r.scroll) continue;
          const box=r.anchor?.getBoundingClientRect?.();
          if (!box) continue;
          const x=Math.max(0,Math.round(box.left)),y=Math.max(0,Math.round(box.top));
          const w=Math.min(innerWidth,Math.round(box.right))-x,h=Math.min(innerHeight,Math.round(box.bottom))-y;
          if (Number.isFinite(w) && Number.isFinite(h) && w>=2 && h>=2) items.push({id:c.id,rect:[x,y,w,h]});
          if (items.length===60) break;
        }
        if (items.length) result.layoutMap={width:innerWidth,height:innerHeight,items};
      }
      const icons=[];
      for (const c of candidates) {
        const r=rows.get(c.id);
        if (!r.unnamed && (!c.actions.includes('click') || !(/^(?:.{1,2}|옵션|더\s*보기|메뉴|도구|확장|토글|버튼|아이콘|open|options|menu|toggle|more|button|tools?)$/iu.test(c.name) ||
            candidates.some(other=>other!==c && other.name===c.name)))) continue;
        const box=glyphBox(r);
        if (box) icons.push({id:c.id,rect:box});
        if (icons.length>=12) break;
      }
      const map=viewport(icons,batch);
      if (map) {
        result.viewportMap=map;
        const observedBatch=batch;
        let monitor=null,timer,dirty=false,request='';
        const stop=()=>{monitor?.disconnect();monitor=null;clearTimeout(timer);};
        checkVisual=(wanted,phase,id)=>{
          if (phase==='finish') { if (request===id) stop(); return null; }
          if (wanted!==batch || observedBatch!==batch || !current()) return null;
          if (phase==='before') {
            stop();request=id;dirty=false;
            monitor=new MutationObserver(()=>{dirty=true;});
            for (const root of new Set([document,...icons.map(i=>rows.get(i.id).element.getRootNode())]))
              monitor.observe(root,{attributes:true,childList:true,characterData:true,subtree:true});
            timer=setTimeout(stop,4000);
          } else if (phase!=='after' || request!==id || !monitor || dirty || monitor.takeRecords().length) return null;
          const live=[];
          for (const i of icons) {
            const r=resolve(i.id),rect=r&&glyphBox(r);
            if (!rect || rect.some((n,j)=>n!==i.rect[j])) return null;
            live.push({id:i.id,rect});
          }
          return viewport(live,batch);
        };
      } else checkVisual=()=>null;
      return result;
    }
    function scrollState(el) {
      return (el.scrollTop>1?uiText`위로 가능`:uiText`맨 위`)+', '+(el.scrollTop+el.clientHeight<el.scrollHeight-1?uiText`아래로 가능`:uiText`맨 아래`);
    }
    function scrollPosition(id) {
      const row=resolve(id);
      if (!row?.scroll) return null;
      const el=row.element;
      return {top:Math.round(el.scrollTop),max:Math.max(0,el.scrollHeight-el.clientHeight)};
    }
    // After a same-document link click the old subject and its candidate IDs are stale.
    // A receipt reads only a visible destination heading and never creates new controls.
    function destinationMarker(href) {
      if (scopeSignal?.aborted || document.visibilityState!=='visible' && !backgroundAllowed?.()) return '';
      const url=new URL(href), sameResource=url.origin===location.origin && url.pathname===location.pathname && url.search===location.search;
      if (sameResource && url.hash) {
        let key;
        try { key=decodeURIComponent(url.hash.slice(1)); } catch { return ''; }
        const section=document.getElementById(key);
        const heading=section?.matches(headings) ? section : section?.querySelector(headings);
        return heading && !heading.closest(nonReading+', [aria-busy="true"]') ? subjectCaption(heading) : '';
      }
      const title=clean(document.title).toLocaleLowerCase();
      if (!title) return '';
      for (const h of document.querySelectorAll('h1,[role=heading][aria-level="1"]')) {
        if (h.closest(nonReading+', [aria-busy="true"]')) continue;
        const caption=subjectCaption(h);
        if (caption && title.includes(caption.toLocaleLowerCase()) &&
          !/^(?:loading|just a moment|please wait|잠시만|불러오는 중|로딩 중)[.!…\s]*$/iu.test(caption)) return caption;
      }
      return '';
    }
    function stepNavigation(id,action,value,manual=false) {
      const r=resolve(id);
      if (!r) return null;
      if (manual && action==='click' && r.section && r.element.href!==location.href)
        return {url:r.element.href,newTab:false,fragment:true};
      if (action==='open_tab') return r.navigation && supported(r).actions.includes('open_tab') ? {...r.navigation,newTab:true} : null;
      if (action==='click') return r.navigation;
      if (action!=='press' || !supported(r).keys.includes(value)) return null;
      const nav=globalThis.YogiAgentKeys.navigationFor(r.element,value);
      const before=r.keyNavigation?.[value];
      return before?.url===nav?.url && before?.newTab===nav?.newTab ? nav : null;
    }
    function canArmClick(id) {
      const r=resolve(id);
      if (!r || r.navigation || r.section || r.dismissal || r.scroll) return false;
      const el=r.element;
      // A wizard can navigate from a non-submitting button inside a form.
      // Submit controls require their separately verified search destination.
      const inForm=el.form || el.closest('form');
      if (inForm && (!el.matches('button[type=button],input[type=button]') || el.hasAttribute('formaction'))) return false;
      return !el.closest('a[href]') && !el.disabled &&
        !el.matches('[aria-disabled=true]') && supported(r).actions.includes('click') &&
        (el.matches('button,input[type=button],[role=button],[role=menuitem],[role=tab]') || structuralButton(el));
    }
    function canType(id,mode) {
      const r=resolve(id), caret=r && lastObserved.get(r.element)?.mark;
      if (!r || !caretUnchanged(caret) || !supported(r).actions.includes('type')) return false;
      if (!['auto','browser','ask'].includes(mode)) return false;
      if (mode==='ask' || mode==='browser') return true;
      if (!r.existing) return !r.editor || !!caret.field;
      return !r.editor && plainReplace(r.element) && typeof caret.start==='number' && caret.start===caret.end;
    }
    function canReplace(id,mode) {
      const r=resolve(id), caret=r && lastObserved.get(r.element)?.mark;
      if (!r || !plainReplace(r.element) || !caretUnchanged(caret) || !r.existing) return false;
      const own=writes.get(r.element);
      const alreadyOwned=!!own?.whole && own.after===r.element.value;
      return mode==='ask' || mode==='browser' || mode==='auto' && alreadyOwned;
    }
    function focusedChoice(el) {
      const tree=el.getRootNode(), ref=el.getAttribute('aria-activedescendant'), active=ref ? tree.getElementById(ref) : tree.activeElement;
      const group=el.closest('[role=listbox],[role=menu],[role=tablist],[role=radiogroup]') || controlled(el);
      if (!active || !group?.contains(active) || !active.matches('[role=option],[role=menuitem],[role=tab],[role=radio]') ||
          privateElement(active) || !E.visible(active)) return '';
      return clean(E.label(active));
    }
    function popupSet(el) {
      if (!el.hasAttribute('aria-haspopup')) return null;
      const selector = '[role=menu],[role=listbox],dialog,[role=dialog],[role=alertdialog]';
      return new Set([...el.getRootNode().querySelectorAll(selector)].filter(node=>E.visible(node) && !privateElement(node)));
    }
    function nearbyResult(el,area) {
      const nodes=new Set();
      const selector=outputs+',table tr,[role=row],'+headings;
      function collect(container) {
        if (!container || privateElement(container)) return;
        if (container.matches(selector)) nodes.add(container);
        for (const item of container.querySelectorAll(selector)) {
          nodes.add(item);
          if (nodes.size>=20) break;
        }
      }
      if (area) collect(area);
      else {
        const parent=el.parentElement;
        if (parent && !parent.matches('html,body,main,article,[role=main]') &&
            parent.querySelectorAll('button,a[href],input').length<=8) collect(parent);
        for (let next=el.nextElementSibling, i=0;next && i<2;i++,next=next.nextElementSibling) {
          if (!next.matches('main,article,section,aside,nav,[role=main]')) collect(next);
        }
      }
      const output=[];
      for (const node of nodes) {
        if (E.visible(node)) {
          const text=visibleText(node);
          if (text && !output.includes(text)) output.push(text);
        }
        if (output.length>=10) break;
      }
      return output;
    }
    function read(r) {
      if (r.section) {
        const rect=r.section.getBoundingClientRect();
        return {top:rect.top,left:rect.left,visible:E.visible(r.section)};
      }
      const el = r.element, area = controlled(el);
      const visible=area?.matches('details') ? area.open : area?.checkVisibility({checkOpacity:true,checkVisibilityCSS:true});
      return {flags:stateText(el),area,visible,
        checked:el.matches('label[for]') ? el.control?.checked : undefined,
        index:el.tagName==='SELECT' ? el.selectedIndex : undefined, range:rangeOf(el) ? el.value : undefined,
        scroll:el.scrollTop,valueSize:textSize(el),focus:focusedChoice(el),popups:popupSet(el),output:nearbyResult(el,area)};
    }
    function snapshot(id) {
      const r = resolve(id);
      if (!r) return null;
      const token = Object.freeze({});
      const dialogRoot=r.dismissal?.getRootNode();
      const openDialogs=dialogRoot && new Set([...dialogRoot.querySelectorAll(dialogs)].filter(node=>E.visible(node)));
      marks.set(token,{batch,url,r,before:read(r),dialogRoot,openDialogs});
      return token;
    }
    async function verify(token,{signal} = {}) {
      const m = marks.get(token);
      if (!m || m.batch!==batch) return failure(uiText`다시 화면을 확인해 주세요.`);
      const {r,before} = m, el = r.element;
      let previous='';
      for (let i=0;i<13;i++) {
        if (signal?.aborted || !current() || m.batch!==batch) return failure(uiText`확인할 화면이 바뀌었어요.`);
        if (r.section) {
          if (sectionHeading(el,r.name)!==r.section) return failure(uiText`목차에 연결된 제목이 바뀌었어요.`);
          const now=read(r);
          const shown=now.visible && (!before.visible || Math.abs(now.top-before.top)>1 || Math.abs(now.left-before.left)>1);
          if (shown && previous==='visible') return {ok:true,changed:true,evidence:[uiText`${r.name} · 해당 제목이 화면에 표시됐어요.`]};
          previous=shown ? 'visible' : '';
          if (i<12) await delay(75);
          continue;
        }
        if (r.dismissal) {
          // A successful dismissal often removes the button itself. Only the observed dialog disappearing counts.
          const gone=!r.dismissal.isConnected || r.dismissal.closest('[hidden],[aria-hidden=true]') ||
            !r.dismissal.checkVisibility({checkOpacity:true,checkVisibilityCSS:true});
          const changed=Boolean(gone && ![...m.dialogRoot.querySelectorAll(dialogs)].some(node=>!m.openDialogs.has(node) && E.visible(node)));
          if (changed && previous==='dismissed') return {ok:true,changed:true,evidence:[uiText`${r.name} · 대화상자가 닫혔어요.`]};
          previous=changed ? 'dismissed' : '';
          if (i<12) await delay(75);
          continue;
        }
        if (!el.isConnected || privateElement(el)) return failure(uiText`확인할 화면이 바뀌었어요.`);
        const now = read(r), facts = [];
        const click=!m.action || m.action==='click' || m.action==='press';
        if (m.action==='press' && now.focus && now.focus!==before.focus) facts.push(uiText`${r.name} · 현재 선택 위치 ${now.focus}`);
        if (click && now.flags && now.flags!==before.flags && (!now.area || !el.hasAttribute('aria-expanded') ||
            (el.getAttribute('aria-expanded')==='true')===now.visible)) facts.push(r.name+' · '+now.flags);
        if (click && now.area===before.area && now.area && now.visible!==before.visible) facts.push(uiText`${r.name}의 연결 영역 ${now.visible?uiText`열림`:uiText`닫힘`}`);
        if (click && now.checked!==before.checked) facts.push(r.name+' · checked='+now.checked);
        if (click && before.popups && now.popups && [...now.popups].some(node=>!before.popups.has(node))) facts.push(uiText`${r.name}에서 메뉴 또는 대화상자가 열렸어요.`);
        if (click) {
          for (const text of now.output.filter(s=>!before.output.includes(s)).slice(0,2)) facts.push(uiText`${r.name} · 주변 결과 ${text}`);
        }
        if ((!m.action || m.action==='select') && now.index!==before.index && now.index>=0 && (!m.option || m.option.selected)) {
          const label = clean(el.selectedOptions?.[0]?.label);
          if (label) facts.push(uiText`${r.name} · 선택 ${label}`);
        }
        if ((!m.action || m.action==='select') && now.range!==before.range && now.range!==undefined &&
            (m.number===undefined || el.valueAsNumber===m.number)) facts.push(uiText`${r.name} · 현재 값 ${now.range}`);
        if (r.scroll && Math.abs(now.scroll-before.scroll)>1) facts.push(r.name+' · '+(now.scroll>before.scroll?uiText`아래로 이동`:uiText`위로 이동`));
        if (m.written && writtenContent(el)===m.written.after && m.written.after.includes(m.written.value) &&
            (now.valueSize!==before.valueSize || m.action==='replace'))
          facts.push(uiText`${r.name} · 입력한 텍스트와 실제 편집 내용이 일치해요.`);
        const next=JSON.stringify(facts);
        if (facts.length && previous===next) return {ok:true,changed:true,evidence:facts};
        previous=next;
        if (i<12) await delay(75);
      }
      return failure(uiText`이 조작과 연결된 화면 변화를 확인하지 못했어요.`);
    }
    // Only an actual user gesture on this issued target may advance guidance.
    // Keep field contents local; only the proposed text can become model evidence.
    function waitForUser(id,move,signal) {
      const r=resolve(id), token=r && snapshot(id);
      if (!token || signal.aborted) return Promise.resolve(failure(uiText`안내 대상을 다시 확인해 주세요.`));
      const m=marks.get(token), el=r.element, root=el.getRootNode(), action=move.action;
      const commitEdit=move.commitEdit===true && action==='press' && move.value==='Tab';
      const editing=action==='type' || action==='replace';
      const original=editing ? writtenContent(el) : null;
      const nav=stepNavigation(id,action,move.value,true);
      m.action=action==='focus' ? undefined : action;
      const events=new AbortController();
      return new Promise(resolveResult=>{
        let busy=false, finished=false, scrollGesture=false;
        const finish=result=>{
          if (finished) return;
          finished=true;
          events.abort();
          clearInterval(poll);
          signal.removeEventListener('abort',cancel);
          resolveResult(result);
        };
        const cancel=()=>finish(failure(uiText`안내가 취소됐어요.`));
        const poll=setInterval(()=>{
          if (!busy && (!current() || !el.isConnected || privateElement(el) || (commitEdit && root.activeElement!==el) ||
              (!r.scroll && (modelName(el)!==r.name || !E.visible(r.anchor)))))
            finish(failure(uiText`안내한 대상이 바뀌어 새 화면에서 다시 찾아요.`));
        },400);
        signal.addEventListener('abort',cancel,{once:true});
        async function onUser(e) {
          if (!e.isTrusted || finished || busy || e.isComposing || e.keyCode===229) return;
          if (!current() || !el.isConnected || privateElement(el)) { finish(failure(uiText`안내 대상이 바뀌었어요.`)); return; }
          const path=e.composedPath();
          if (host && path.includes(host)) return;
          if (!(path.includes(el) || path.includes(r.anchor) ||
              el.labels && [...el.labels].some(label=>path.includes(label)) ||
              r.scroll && el===root.scrollingElement && path.includes(root))) return;
          if (commitEdit) {
            const edit=guidedInputs.get(el);
            if (!edit || e.type!=='keydown' || e.key!=='Tab' || e.ctrlKey || e.metaKey || e.altKey ||
                root.activeElement!==el || writtenContent(el)!==edit.after) return;
            busy=true;
            await delay(90);
            if (finished) return;
            if (!current() || !el.isConnected || privateElement(el) || writtenContent(el)!==edit.after) {
              finish(failure(uiText`입력 상태가 달라져 다시 확인해요.`));
            } else if (root.activeElement!==el) {
              finish({ok:true,changed:true,evidence:[uiText`${r.name} · 입력칸에서 포커스가 이동했어요. 화면의 결과를 다시 확인하세요.`]});
            } else busy=false;
            return;
          }
          if (action==='scroll') {
            if (e.type!=='scroll') {
              if (['wheel','touchstart','pointerdown'].includes(e.type) ||
                  e.type==='keydown' && ['ArrowDown','ArrowUp','PageDown','PageUp','Home','End',' '].includes(e.key)) scrollGesture=true;
              return;
            }
            if (!scrollGesture || (el.scrollTop-m.before.scroll)*(move.value==='down'?1:-1)<=1) return;
          } else if (editing) {
            if (!['input','compositionend','change'].includes(e.type)) return;
            const after=writtenContent(el);
            if (after===original || (action==='replace' ? after!==move.value : !after.includes(move.value) ||
                after.split(move.value).length<=original.split(move.value).length)) return;
            // A controlled editor may reject an input on its next render.
            const confirmed=await verifyInput(after);
            if (!confirmed || finished) return;
            guidedInputs.set(el,{after,expected:move.value});
            rememberFact(r,{after,value:move.value});
            finish({ok:true,changed:true,evidence:[uiText`${r.name} · 안내한 텍스트 입력 확인`]});
            return;
          } else if (action==='press' ? e.type!=='keydown' || e.key!==move.value :
              action==='select' ? !['change','input'].includes(e.type) :
              e.type!=='click' || e.button!==0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
          if (action==='select') {
            if (el.tagName==='SELECT' ? clean(el.selectedOptions?.[0]?.label)!==move.value : el.valueAsNumber!==Number(move.value)) return;
          }
          if (nav) { finish({navigationPending:true}); return; }
          busy=true;
          const result=await verify(token,{signal:events.signal});
          if (result.ok && !finished && !r.scroll) rememberFact(r);
          finish(result);
        }
        async function verifyInput(after) {
          await delay(90);
          return !finished && current() && el.isConnected && !privateElement(el) && writtenContent(el)===after;
        }
        const receive=e=>void onUser(e).catch(()=>finish(failure(uiText`안내한 조작 뒤 화면이 바뀌어 다시 확인해요.`)));
        for (const kind of ['click','keydown','input','change','compositionend','wheel','touchstart','pointerdown','scroll'])
          root.addEventListener(kind,receive,{capture:true,passive:true,signal:events.signal});
      });
    }
    async function execute(step,opts={}) {
      const {id,action,value} = step || {}, r = resolve(id), signal = opts.signal || scopeSignal || new AbortController().signal;
      if (busy || !r || signal.aborted || !supported(r).actions.includes(action)) return failure(uiText`현재 실행할 수 있는 조작인지 다시 확인해 주세요.`);
      const el=r.element, mark=snapshot(id);
      if (!mark) return failure(uiText`화면을 다시 확인해 주세요.`);
      const m=marks.get(mark), receipt = attempts.get(el) || new Map();
      m.action=action;
      const signature=keyOf([action,value || '',step.direction || '',m.before.flags,m.before.index,m.before.range,m.before.checked,r.scroll?Math.round(el.scrollTop):''].join('\n'));
      if (receipt.has(signature)) return failure(uiText`같은 상태에서 이미 시도한 조작이에요.`);
      const remember = () => { receipt.set(signature,true); attempts.set(el,receipt); };
      busy=true;
      try {
        if (action==='click') {
          if (r.navigation && (opts.navigation?.url!==r.navigation.url || opts.navigation?.newTab!==r.navigation.newTab)) return failure(uiText`탐색할 실제 링크를 먼저 확인해 주세요.`);
          if (opts.navigation && !r.navigation) return failure(uiText`탐색할 링크가 바뀌었어요.`);
          if (r.section) {
            remember(); r.section.scrollIntoView({behavior:'instant',block:'center',inline:'nearest'});
          } else {
            const anchor=r.anchor, point=E.hitPoint(anchor);
            if (!point || (anchor!==el && anchor.control!==el)) return failure(uiText`대상의 위치가 바뀌었어요.`);
            remember();
            anchor.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,composed:true,
              view:window,button:0,detail:1,clientX:point.x,clientY:point.y}));
          }
          if (r.navigation) return {ok:true,changed:false,evidence:[],navigationPending:true};
        } else if (action==='press') {
          const keys=globalThis.YogiAgentKeys;
          const guard=()=>!signal.aborted && !!resolve(id) && keys.keysFor(el).includes(value);
          if (!guard()) return failure(uiText`현재 대상에서 허용된 키를 확인해 주세요.`);
          const nav=keys.navigationFor(el,value), issued=r.keyNavigation?.[value];
          if (issued?.url!==nav?.url || issued?.newTab!==nav?.newTab ||
              nav?.url!==opts.navigation?.url || nav?.newTab!==opts.navigation?.newTab) return failure(uiText`키를 누르기 전 이동할 화면을 다시 확인해 주세요.`);
          remember(); if (!await keys.press(el,value,guard)) return failure(uiText`이 대상에서 키 동작을 적용하지 못했어요.`);
          if (nav) return {ok:true,changed:false,evidence:[],navigationPending:true};
        } else if (action==='select') {
          const range=rangeOf(el);
          if (typeof value!=='string') return failure(uiText`선택 값을 확인해 주세요.`);
          if (range) {
            const number=Number(value), offset=(number-range.min)/range.step;
            if (!/^-?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/iu.test(value) || !Number.isFinite(number) ||
                number<range.min || number>range.max || el.valueAsNumber===number ||
                range.step!=='any' && Math.abs(offset-Math.round(offset))>1e-8) return failure(uiText`슬라이더 범위와 간격에 맞는 값을 확인해 주세요.`);
            const probe=el.cloneNode(false);
            probe.valueAsNumber=number;
            if (probe.valueAsNumber!==number || probe.validity.stepMismatch) return failure(uiText`슬라이더에서 허용하는 값을 확인해 주세요.`);
            remember(); el.valueAsNumber=number; m.number=number;
          } else {
            const found = [...el.options].filter(o=>visibleOption(o) && clean(o.label)===value && !dangerous.test(o.label));
            if (!options(el).includes(value) || found.length!==1 || found[0].selected) return failure(uiText`선택할 수 있는 고유한 항목인지 확인해 주세요.`);
            remember(); el.selectedIndex=found[0].index; m.option=found[0];
          }
          el.dispatchEvent(new Event('input',{bubbles:true,composed:true}));
          el.dispatchEvent(new Event('change',{bubbles:true}));
        } else if (action==='type' || action==='replace') {
          const observed=lastObserved.get(el), caret=observed?.mark;
          if (!opts.allowWrite || (r.existing && !opts.allowExisting) || !caret || observed.batch!==batch || !caretUnchanged(caret) ||
              (opts.mode && !canType(id,opts.mode,opts.goal||opts.question) && action==='type') ||
              typeof value!=='string' || !value.trim() || value.length>6000 || value.includes('\0') || secret(value) || sensitive.test(value))
            return failure(uiText`입력할 내용과 편집 권한을 다시 확인해 주세요.`);
          if (action==='replace') {
            if (!canReplace(id,opts.mode,opts.goal||opts.question) || caret.before===value || signal.aborted) return failure(uiText`현재 값을 교체할 권한과 내용을 확인해 주세요.`);
            remember(); await T.insert({...caret,start:0,end:caret.before.length},value,current);
            if (el.value!==value) return failure(uiText`교체 결과가 입력한 텍스트와 다릅니다.`);
            el.dispatchEvent(new Event('change',{bubbles:true}));
          } else if (r.editor) {
            const code=globalThis.YogiCodeTask;
            if (!observed.editor) return failure(uiText`코드 편집기를 다시 확인해 주세요.`);
            const prepared = code.prepare(value, observed.editor, {append:r.atEnd===true});
            if (prepared.requiresConfirmation && !opts.allowExisting) return failure(uiText`기존 코드 입력을 확인해 주세요.`);
            remember(); await code.insert(prepared,value,current);
          } else {
            if (caret.range && !caret.range.collapsed || typeof caret.start==='number' && caret.start!==caret.end)
              return failure(uiText`선택된 내용을 보존하려면 선택을 해제해 주세요.`);
            remember(); await T.insert(caret,value,current);
          }
          const after=writtenContent(el);
          if (!after.includes(value)) return failure(uiText`작성한 텍스트가 실제 편집 내용과 일치하는지 확인하지 못했어요.`);
          m.written={value,after,whole:r.existing ? action==='replace' || writes.get(el)?.whole && writes.get(el)?.after===caret.before : true};
        } else if (action==='scroll') {
          if (!['up','down'].includes(step.direction)) return failure(uiText`스크롤 방향을 확인해 주세요.`);
          remember();
          await globalThis.YogiScroll.move(el, step.direction, {signal, pages:step.pages ?? 1, canContinue:current});
        }
        const result=await verify(mark,{signal});
        if (result.ok && m.written) writes.set(el,m.written);
        if (result.ok && !r.scroll) rememberFact(r,m.written);
        return result;
      } catch {
        return failure(uiText`페이지에서 조작 결과를 확인하지 못했어요.`);
      } finally {busy=false;}
    }
    let boundNodes;
    function bindDecisionTargets(observationId, candidates) {
      const issuedBatch = batch;
      const ids = new Set(candidates.map(row => row.id));
      boundNodes = (request, wanted) => {
        if (request !== observationId || issuedBatch !== batch || !current()) return null;
        return wanted.map(id => ids.has(id) ? resolve(id)?.element || null : null);
      };
      decisionNodes = boundNodes;
    }
    activeClick=canArmClick;
    scopeSignal?.addEventListener('abort',()=>{
      if (activeClick===canArmClick) activeClick=()=>false;
      if (decisionNodes===boundNodes) decisionNodes=()=>null;
    },{once:true});
    return {valueEvidence,inspectLists,observe,resolve,bindDecisionTargets,scrollPosition,verify,destinationMarker,waitForUser,guidedReplacement,execute,canType,canReplace,canArmClick,navigation:stepNavigation,key:id=>resolve(id)?.key || ''};
  }
  globalThis.YogiPageAgent=Object.freeze({create,decisionNodes:(...args)=>decisionNodes(...args),visualControlAllowed:el=>el.isConnected && !privateElement(el) && !blocked(el,E.label(el)),dictationField,navigationFor,searchNavigation,publicNavigationURL,subjectControls,subjectText,describeSubject,canArmClick:id=>activeClick(id),visualMap:(...args)=>checkVisual(...args)});
})();

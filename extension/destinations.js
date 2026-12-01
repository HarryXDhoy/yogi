// Navigation choices are derived locally. The model receives a label and a one-use ID.
globalThis.YogiDestinations = (() => {
  const uiText = globalThis.YogiI18n?.message || String.raw;
  const searchHome = 'https://www.google.com/';
  const sites = [
    ['https://www.wikipedia.org/', /위키백과|위키피디아|wikipedia/i, /백과사전/],
    ['https://www.desmos.com/calculator', /데스모스|desmos/i, /그래핑\s*계산기|그래프\s*(?:계산기|그릴\s*도구)|(?:함수|포물선).{0,12}(?:그리|그려|그래프)/],
    ['https://colab.research.google.com/notebooks/intro.ipynb', /코랩|콜랩|colab/i, /(?:파이썬|python)\s*(?:노트북|실습\s*환경)/i],
    ['https://github.com/', /깃허브|깃헙|github/i],
    ['https://www.youtube.com/', /유튜브|youtube/i],
    ['https://translate.google.com/', /구글\s*번역|google\s*translate/i],
    ['https://www.naver.com/', /네이버|naver/i],
    ['https://www.google.com/maps', /구글\s*(?:지도|맵)|google\s*maps/i],
    ['https://www.google.com/', /구글\s*검색|google\s*search/i],
  ];
  const openVerb = /열어|열고|열자|열어서|띄워|띄우|방문|접속|들어가|이동|가\s*줘|가주세요|새\s*탭|\b(?:open|visit|navigate|go to|new tab)\b/i;
  const urlPattern = /(?:https?:\/\/[^\s"'“”‘’<>]+|(?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d+)?(?:\/[^\s"'“”‘’<>]*)?)/gi;
  function webURL(value) {
    try {
      const u = new URL(value);
      return /^https?:$/.test(u.protocol) && !u.username && !u.password ? u.href : '';
    } catch { return ''; }
  }
  // Korean particles attach to an address without a space. Hangul right after an
  // ASCII top-level domain is never part of that host name. In a path, only a
  // known particle that follows an ASCII character is removed.
  const hostEnd = /^(?:https?:\/\/)?(?:[^\s\/?#()가-힣]*\.[a-z]{2,}|localhost|\d+(?:\.\d+){3})(?::\d+)?(?=[가-힣(])(?![가-힣]+[.@])/iu;
  const particle = /(?<=[\x21-\x7e])(?:에서는|에서|으로|로|에|의|을|를|은|는|이랑|랑|이|가|과|와|하고|도|만|부터|까지)$/u;
  function withoutParticle(address) {
    return hostEnd.exec(address)?.[0] ?? address.replace(particle, '').replace(/(?:에서|으로|를|을)$/u, '');
  }
  // Without a scheme, "report.md" and "main.py" also look like hosts. Accept only
  // common domains that the sentence itself asks to open or to work in.
  const bareDomain = /(?<![\w@.\/:-])(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+(?:com|net|org|kr|io|ai|app|dev|edu|gov)(?![\w.@-])(?::\d+)?(?:\/[^\s<>"'“”‘’`]*)?/giu;
  const opensNext = /^(?:에서|\s*(?:을|를|에|로|으로)?\s*(?:열어|열고|띄워|접속|방문|이동|들어가))/u;
  function explicitURLs(goal) {
    if (typeof goal !== 'string') return [];
    // Addresses inside text/code to type are data. A URL inside quotes is
    // accepted as a destination only when the instruction explicitly opens it.
    let text = goal.replace(/```[\s\S]*?(?:```|$)|`[^`]*(?:`|$)/gu, ' ');
    const asksToWrite = /입력|붙여\s*넣|타이핑|(?:써|적어|작성해|넣어)\s*(?:줘|주)|\b(?:type|write|paste|insert)\b/iu.test(text);
    if (asksToWrite || !openVerb.test(text)) text = text.replace(/“[^”]*(?:”|$)|‘[^’]*(?:’|$)|"[^"]*(?:"|$)|'[^']*(?:'|$)/gu, ' ');
    if (/(?:열|띄우|이동하|접속하)지\s*(?:말|마|않)|\b(?:do not|don['’]t) (?:open|visit|navigate)\b/iu.test(text)) return [];
    const matches = [...text.matchAll(/(?:https?:\/\/|\bwww\.)[^\s<>"'“”‘’`]+/giu)];
    const bare = asksToWrite ? [] : [...text.matchAll(bareDomain)].filter(match => {
      const inside = matches.some(m => match.index >= m.index && match.index < m.index + m[0].length);
      return !inside && (opensNext.test(text.slice(match.index + withoutParticle(match[0]).length)) ||
        /\b(?:open|visit|go to|navigate to)\s*$/iu.test(text.slice(0,match.index)));
    });
    matches.push(...bare);
    matches.sort((a,b) => a.index - b.index);
    return [...new Set(matches.flatMap(match => {
      let token = withoutParticle(match[0].replace(/[.,!?;:，。]+$/u, ''));
      if (token.endsWith(')') && !token.includes('(')) token = token.slice(0, -1);
      const url = webURL(/^https?:\/\//i.test(token) ? token : 'https://' + token);
      if (!url) return [];
      const before = text.slice(0,match.index), after = text.slice(match.index + token.length);
      // An unquoted literal "input https://…" is also not a navigation request.
      if (asksToWrite && !/(?:에서|으로)\s*$/u.test(match[0]) && !/^\s*(?:에서|에\s*접속|사이트에서)/u.test(after) &&
          !/\b(?:open|go to|visit|navigate to)\s*$/iu.test(before) &&
          !/^\s*(?:를|을|에)?\s*(?:열|방문|접속|띄워)/u.test(after) &&
          !/^(?:으로|로)\s*(?:이동|접속|들어가)/u.test(after)) return [];
      return [url];
    }))];
  }
  // Thirteen or more digits usually identify a card, account or resident. A row of
  // years, ISO dates or short numbers without leading zeros is ordinary table content.
  function longNumber(text) {
    return [...text.matchAll(/(?:\d[ -]?){13,}/gu)].some(([run]) => {
      const parts = run.trim().split(' ');
      return parts.every(part => part.length === 1) ||
        !parts.every(part => /^(?:(?:19|20)\d{2}(?:-\d{1,2}-\d{1,2})?|0|[1-9]\d{0,2})$/u.test(part));
    });
  }
  // Only short, non-sensitive on-screen excerpts may follow a task to another tab.
  function shareableObservation(line) {
    const clean=line.replace(/[\x00-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2066-\u2069\s]+/gu,' ').trim();
    if (longNumber(clean) || /[\w.+-]+@[\w.-]+\.[\w-]+|\b(?:sk-|gh[pousr]_|eyJ)[\w.-]{8,}|\b01[016789][- ]?\d{3,4}[- ]?\d{4}\b|[\w-]{48,}|password|passcode|private.?key|api.?key|비밀번호|인증\s*(?:코드|번호)/iu.test(clean)) return '';
    return clean;
  }
  // Browser destinations are selected by observation ID. Their addresses stay
  // local: user-specified URLs and a fixed, query-free search start page.
  function tabDestinations(goal, currentURL) {
    const urls = explicitURLs(goal);
    const current = webURL(currentURL);
    if (!current) return [];
    const destinations = urls.slice(0,8).map((url,index) => ({
      url, name:uiText`요청한 주소 ${index+1} · ${new URL(url).hostname}`,
    })).filter(site => site.url !== current);
    if (!urls.length && new URL(current).origin !== new URL(searchHome).origin)
      destinations.push({url:searchHome,name:uiText`새 탭에서 웹 검색 시작`,searchHome:true});
    return destinations;
  }
  function namedStartURL(question) {
    // Text inside a draft or quoted code must not become a navigation instruction.
    const outsideQuotes = question.replace(/“[^”]*”|‘[^’]*’|"[^"]*"|'[^']*'|`[^`]*`/gu, ' ');
    if (/입력|붙여\s*넣|타이핑|(?:써|적어|작성해|넣어)\s*(?:줘|주)|\b(?:type|write|paste|insert)\b/i.test(outsideQuotes))
      question = outsideQuotes;
    if (/(?:라고|이라는?\s*(?:글|문구|텍스트)).{0,16}(?:쓰|써|작성|입력|적)/i.test(question)) return '';
    if (/(?:열|띄우|접속하|이동하)지\s*(?:말|마|않)|\b(?:do not|don['’]t) (?:open|visit)\b/i.test(question)) return '';
    const q = question.replace(/["“”‘’`]/g, ' ');
    const opens = openVerb.test(q);
    const urls = [...q.matchAll(urlPattern)];
    if (urls.length && (opens || urls.some(m => /에서\s*$/.test(m[0]) ||
        /^\s*에서/.test(q.slice(m.index + m[0].length)) || /\b(?:on|at|in)\s*$/i.test(q.slice(0,m.index))))) {
      return '';
    }
    const names = sites.filter(([, alias]) => alias.test(q));
    if (names.length === 1) {
      const [url, alias] = names[0];
      const match = q.match(alias);
      const tail = q.slice(match.index + match[0].length);
      if (opens || /^\s*(?:에서|에\s*가|으로\s*가|사이트에서|탭에서)/.test(tail) || /\b(?:on|in|using)\s+$/i.test(q.slice(0,match.index)))
        return url;
    }
    const inferred = sites.filter(([, , task]) => task?.test(q));
    return inferred.length === 1 ? inferred[0][0] : '';
  }
  // Choosing the first page is local. An unspecified destination opens a
  // search homepage without putting any part of the private goal in its URL.
  function startURL(goal) {
    if (typeof goal !== 'string' || !goal.trim() || goal.length > 1000) return '';
    const text = goal.trim();
    if (/(?:\b(?!https?:)[a-z][a-z\d+.-]*:\/\/|\b(?:file|chrome|javascript|data|about|ftp|blob):|https?:\/\/[^\s/]*@)/iu.test(text)) return '';
    const explicit = explicitURLs(text)[0];
    const bare = !explicit && [...text.matchAll(bareDomain)].find(match => match[0] === text);
    const target = explicit || (bare && webURL('https://' + text)) || namedStartURL(text) || searchHome;
    const {hostname, pathname} = new URL(target);
    return hostname === 'chromewebstore.google.com' || (hostname === 'chrome.google.com' && pathname.startsWith('/webstore'))
      ? '' : target;
  }
  return {webURL,longNumber,explicitURLs,searchHome,tabDestinations,shareableObservation,startURL};
})();

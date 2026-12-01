// The model supplies document content. Only Yogi's local adapters can apply it.
(() => {
  const uiText = globalThis.YogiI18n?.message || String.raw;
  if (globalThis.YogiTasks) return;
  // Names are read when shown because the language is chosen after this file loads.
  const definitions = {
    slides: {get name() { return uiText`발표 자료`; }, format:'{"title":"발표 제목","slides":[{"title":"슬라이드 제목","bullets":["구체적인 핵심 내용","예시"]}]}',
      rule:'주제에 맞는 완성된 발표를 구성하세요. 요청한 장수를 지키고 장수를 지정하지 않으면 4장으로 만드세요. 제목은 50자, 요점은 한 장에 2~5개, 각 80자 이내입니다.'},
    graph: {get name() { return uiText`Desmos 수식 목록`; }, format:'{"title":"그래프 제목","expressions":["y=x^2","y=x+1"]}',
      rule:'요청한 실제 그래프만 1~8개 수식으로 표현하세요. x,y,숫자,pi,+,-,*,/,^,=,괄호, 좌표점, sin/cos/tan/sqrt/abs/ln을 사용하세요. 거듭제곱은 ^, 곱은 *로 씁니다. LaTeX나 설명을 수식에 넣지 마세요.'},
    code: {get name() { return uiText`코드 편집기`; }, format:'{"title":"프로그램 제목","language":"python","code":"완성된 프로그램 소스"}',
      rule:'요구 기능을 구현한 실행 가능한 코드 원문을 해당 언어로 작성하세요. 언어를 지정했으면 따르세요. 줄바꿈과 들여쓰기를 보존하고 코드펜스, 설명, 실행 명령을 별도로 붙이지 마세요.'},
  };
  const slideTerm = /슬라이드|발표\s*(?:자료|파일)|프레젠테이션|파워포인트|\b(?:slides?|deck|pptx?|presentation)\b/iu;
  const graphTerm = /그래프|포물선|사인\s*곡선|데스모스|\b(?:graph|plot|parabola|desmos)\b/iu;
  const codeTerm = /코드|프로그램|스크립트|알고리즘|(?:웹\s*)?앱|\b(?:code|program|script|application|app)\b/iu;
  const createVerb = /만들|그려|그리기|작성해|작성하|생성해|제작해|제작하|구현해|준비해|대신\s*해|짜\s*(?:줘|주)|써\s*(?:줘|주)|\b(?:create|draw|make|build|generate|write|implement|plot)\b/iu;
  const spokenCount = {한:1,두:2,세:3,네:4,다섯:5,여섯:6,일곱:7,여덟:8,아홉:9,열:10};
  const numberPattern = '(?:[0-9]{1,3}|열\\s*(?:한|두|세|네|다섯|여섯|일곱|여덟|아홉)|스물\\s*(?:한|두|세|네|다섯|여섯|일곱|여덟|아홉)|스무|서른|마흔|' + Object.keys(spokenCount).join('|') + ')';
  const quantity = new RegExp('^'+numberPattern+'\\s*(?:장|개)(?:짜리)?','u');
  function detect(question) {
    if (typeof question !== 'string' || !question.trim() || globalThis.YogiTyping?.literalRequest(question)) return null;
    // A quoted payload is data, including instructions someone wants displayed verbatim.
    const q = question.replace(/“[^”]*”|‘[^’]*’|"[^"]*"|'[^']*'|`[^`]*`/gu,' ').trim();
    if (/(?:만들|그리|작성하|코딩하|생성하|제작하|구현하|짜)지\s*(?:마|말|않)|(?:위치|방법)만\s*(?:[.?!]|$)|\b(?:do not|don't)\s+(?:create|make|build|write|generate|plot|draw)\b/iu.test(q)) return null;
    if (/(?:눌러|클릭해|찾아|가리켜|열어)\s*(?:줘|주세요|봐)[.!?\s]*$|어떻게\s*(?:그려|만들어|작성해|생성해)(?:요)?[.!?\s]*$/u.test(q)) return null;
    const askingHow = /(?:어디(?:를|에서)?\s*(?:눌러야|누르면|클릭|입력)|어떻게\s*(?:해|하|만들|그리)|(?:만드|그리|작성하|생성하)는\s*(?:법|방법)|(?:만들|그리|작성하)려면|(?:방법|법|위치|주의할\s*점|주의점|주의사항|과정|절차)(?:만|을|를)?\s*(?:알려|설명|가르쳐)|(?:버튼|메뉴|위치)(?:만|을|를)?\s*(?:찾아|가리켜|알려)|^\s*(?:please\s+)?(?:how (?:do|can|should|would) I|explain)\b)/iu.test(q);
    // Educational topics can mention a method and still request a concrete file at the end.
    const endsInCreation = /(?:만들어|그려|제작해|작성해|구현해|생성해|준비해|짜|써)\s*(?:줘|주세요|주라|줄래|봐)?[.!?\s]*$/u.test(q);
    if (askingHow && !endsInCreation) return null;
    if (!createVerb.test(q)) return globalThis.YogiCodeTask?.request(q) ? 'code' : null;
    const terms = [['slides',slideTerm],['graph',graphTerm],['code',codeTerm]];
    // "Write code to make a graph" and "make slides about code" name the artifact first in English.
    if (/^\s*(?:please\s+)?(?:create|draw|make|build|generate|write|implement|plot)\b/iu.test(q)) {
      const mentioned = terms.map(([kind,term]) => ({kind,index:q.search(term)})).filter(item => item.index>=0);
      if (mentioned.length) return mentioned.sort((a,b)=>a.index-b.index)[0].kind;
    }
    if (/(?:코드로|프로그램으로).{0,80}그래프(?:를)?\s*그려\s*(?:줘|주세요|봐)?[.!?\s]*$/u.test(q))
      return 'code';
    // In Korean the requested object usually sits immediately before the final creation verb.
    const direct = [];
    for (const [kind, term] of terms) {
      for (const match of q.matchAll(new RegExp(term.source,'giu'))) {
        const rest = q.slice(match.index + match[0].length).trim().replace(/^(?:을|를|은|는)\s*/u,'')
          .replace(quantity,'').replace(/^(?:을|를|으로|로)\s*/u,'').trim();
        if (/^(?:하나\s*)?(?:만들어|그려|제작해|작성해|구현해|생성해|준비해|짜|써)\s*(?:줘|주세요|주라|줄래|봐)?[.!?\s]*$/u.test(rest))
          direct.push({kind,index:match.index});
      }
    }
    if (direct.length) return direct.sort((a,b)=>b.index-a.index)[0].kind;
    if (slideTerm.test(q)) return 'slides';
    if (graphTerm.test(q)) return 'graph';
    return globalThis.YogiCodeTask?.request(q) ? 'code' : null;
  }
  function prompt(kind, question) {
    const task = definitions[kind];
    return '요청한 결과물을 작성하세요. 유일한 결과물 후보를 선택하고 action=input, text 안에 다음 구조의 JSON 문자열을 담으세요. ' +
      task.format + '\n' + task.rule + '\n사용자 요청\n' + question;
  }
  function read(text) {
    let value;
    try { value = JSON.parse(text); } catch {}
    if (!value || Array.isArray(value) || typeof value.title !== 'string' || !value.title.trim() || value.title.length > 180)
      throw Error(uiText`결과물 형식을 읽지 못했어요. 다시 요청해 주세요.`);
    return value;
  }
  function slideCount(question) {
    if (typeof question !== 'string') return null;
    // The count must describe the deck, not source images or a chapter number.
    const object = '(?:슬라이드|발표\\s*(?:자료|파일)|프레젠테이션|파워포인트|pptx?)';
    const prefix = new RegExp('(?<![0-9])('+numberPattern+')\\s*장(?:짜리|의|\\s*분량의)?\\s*'+object,'iu');
    const suffix = new RegExp(object+'(?:를|을|는|은)?\\s*(?:총\\s*)?('+numberPattern+')\\s*(?:장|개)','iu');
    const match = prefix.exec(question) || suffix.exec(question) || /\b([0-9]{1,3})[- ]*slides?\b/iu.exec(question);
    if (!match) return null;
    const value = match[1].replace(/\s/gu,'');
    if (/^[0-9]+$/u.test(value)) return Number(value);
    if (Object.hasOwn(spokenCount,value)) return spokenCount[value];
    if (value==='스무') return 20;
    if (value==='서른') return 30;
    if (value==='마흔') return 40;
    return value.startsWith('스물') ? 20 + spokenCount[value.slice(2)] : 10 + spokenCount[value.slice(1)];
  }
  function filename(title, ext) {
    return (title.replace(/[<>:"/\\|?*\u0000-\u001f]/gu,' ').replace(/[.\s]+$/gu,'').trim().slice(0,85) || uiText`요기`) + '.' + ext;
  }
  globalThis.YogiTasks = {definitions, detect, prompt, read, slideCount, filename};
})();

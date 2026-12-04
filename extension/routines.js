// Shared by the composer and the worker. A saved routine contains a goal and
// a local wall-clock schedule. Page observations and element IDs never recur.
globalThis.YogiRoutines = (() => {
  const weekdays = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
  const koreanDays = '일월화수목금토';
  const numberWords = ['열두','한','두','세','네','다섯','여섯','일곱','여덟','아홉','열','열한'];
  const scheduleHint = () => (globalThis.YogiI18n?.text || String)('반복할 일과 시간을 함께 적어 주세요. 예를 들어 “평일 오전 9시에 새 공지를 확인해 줘”라고 할 수 있어요.');
  const dayPattern = /(?:매월|매달)\s*(?<koMonth>\d{1,2})일|(?:every\s+month|monthly)\s+on\s+(?:the\s+)?(?<enMonth>\d{1,2})(?:st|nd|rd|th)?\b|매\s*주\s*(?<koDays>[일월화수목금토](?:요일)?(?:\s*(?:[·,]|과|와|및|하고)\s*[일월화수목금토](?:요일)?)*)|(?<koDay>[일월화수목금토])요일마다|매일|날마다|(?:매\s*)?평일(?:마다)?|(?:매\s*)?주말(?:마다)?|every\s+(?<enDay>day|weekday|weekend|sunday|monday|tuesday|wednesday|thursday|friday|saturday)s?\b|\bdaily\b|\bweekdays\b/iu;
  const intervalPattern = /(?:(?<koN>\d+)\s*(?<koUnit>분|시간)\s*마다|매시간|every\s+(?:(?<enN>\d+)\s+)?(?<enUnit>minutes?|hours?)\b)/iu;
  const timePattern = /(?:오전|오후|아침|저녁|밤|새벽)\s*(?:\d{1,2}\s*:\s*\d{2}|(?:\d{1,2}|열두|열한|아홉|여덟|일곱|여섯|다섯|열|네|세|두|한)\s*시(?:\s*(?:반|\d{1,2}\s*분))?)|(?:\d{1,2}|열두|열한|아홉|여덟|일곱|여섯|다섯|열|네|세|두|한)\s*시(?:\s*(?:반|\d{1,2}\s*분))?|\d{1,2}:\d{2}(?:\s*[ap]\.?m\.?)?|\d{1,2}\s*[ap]\.?m\.?\b/iu;

  function parse(text) {
    if (typeof text !== 'string' || !text.trim() || text.length > 1000) return null;
    const input = text.trim();
    const project = /^(?:프로젝트\s*[:：]|(?:새\s*)?프로젝트(?:로|를)\s*(?:시작|저장)(?:해\s*줘|하기)?\s*[:：-]|(?:start\s+(?:a\s+)?)?project\s*[:：])\s*(.+)$/iu.exec(input);
    if (project) return {kind:'project',goal:project[1].trim()};
    // Do not interpret quoted instructions or a request to type text as a schedule.
    if (/^(?:write|type|translate|explain)\b/iu.test(input)) return null;
    const day = dayPattern.exec(input);
    if (!day) {
      const interval = intervalPattern.exec(input);
      if (!interval) return null;
      const before = input.slice(0,interval.index).trim();
      const after = input.slice(interval.index + interval[0].length).replace(/^[,\s]+/u,'').trim();
      if (before && after || /["“‘`]/u.test(before) || /[?？]$/u.test(input)) return null;
      const {koN,enN,koUnit,enUnit} = interval.groups;
      const minutes = Number(koN || enN || 1) * (/시간|hour/iu.test(koUnit || enUnit || interval[0]) ? 60 : 1);
      if (!Number.isSafeInteger(minutes) || minutes < 1 || !Number.isFinite(new Date(Date.now()+minutes*60000).getTime()) || !(before || after)) return {error:scheduleHint()};
      return {kind:'routine',goal:before || after,schedule:{intervalMinutes:minutes}};
    }
    if (/["“‘`]/u.test(input.slice(0,day.index)) || /[?？]$/u.test(input)) return null;
    const after = input.slice(day.index + day[0].length);
    const bridge = /^(?:\s|,|，|\bat\b)*/iu.exec(after)[0];
    const clock = timePattern.exec(after.slice(bridge.length));
    if (!clock || clock.index !== 0) {
      // A publication or product name can begin with 매일 or 평일.
      if (/^[가-힣]/u.test(after)) return null;
      return day.index === 0 ? {error:scheduleHint()} : null;
    }
    const before = input.slice(0,day.index).trim();
    const rest = after.slice(bridge.length + clock[0].length).replace(/^\s*(?:에\s*|[,，:]\s*)?/u,'').trim();
    // A time inside an ordinary question ("what opens every day at 9?") is not a booking.
    if (before && (rest && !/^(?:해\s*줘|해\s*주세요|부탁해|실행해\s*줘|반복해\s*줘)[.!]?$/u.test(rest) ||
        /[?？]$/u.test(input) || /^(?:what|when|which|is|does|how)\b/iu.test(before))) return null;
    const goal = (before || rest).replace(/\s*(?:을|를)?\s*루틴으로\s*(?:저장|등록)(?:해\s*줘|해\s*주세요)?[.!]?$/u,'').trim();
    const hourToken = /\d+|열두|열한|아홉|여덟|일곱|여섯|다섯|열|네|세|두|한/u.exec(clock[0])[0];
    let hour = /^\d/u.test(hourToken) ? Number(hourToken) : numberWords.indexOf(hourToken) || 12;
    const minutes = /:\s*(\d{2})|시\s*(\d{1,2})\s*분/u.exec(clock[0]);
    const minute = minutes ? Number(minutes[1] ?? minutes[2]) : clock[0].includes('반') ? 30 : 0;
    const morning = /오전|아침|새벽|a\.?m/iu.test(clock[0]);
    const evening = /오후|저녁|밤|p\.?m/iu.test(clock[0]);
    if (!goal || hour > 23 || minute > 59 || (morning || evening) && (hour < 1 || hour > 12)) return {error:scheduleHint()};
    if (morning || evening) hour = hour % 12 + (evening ? 12 : 0);
    const {koMonth,enMonth,koDays,koDay,enDay} = day.groups;
    if (koMonth || enMonth) {
      const monthDay = Number(koMonth || enMonth);
      if (monthDay < 1 || monthDay > 31) return {error:scheduleHint()};
      return {kind:'routine',goal,schedule:{monthDay,hour,minute}};
    }
    const selected = (koDays || koDay || '').replaceAll('요일','').match(/[일월화수목금토]/gu);
    const englishDay = weekdays.indexOf((enDay || '').toLowerCase());
    const days = selected ? [...new Set(selected.map(d=>koreanDays.indexOf(d)))].sort() : englishDay >= 0 ? [englishDay] :
      /평일|weekday/iu.test(day[0]) ? [1,2,3,4,5] : /주말|weekend/iu.test(day[0]) ? [0,6] : [0,1,2,3,4,5,6];
    return {kind:'routine',goal,schedule:{days,hour,minute}};
  }

  function nextDue(schedule, now, anchor=now) {
    if (schedule.intervalMinutes) {
      const interval = schedule.intervalMinutes * 60000;
      return anchor + (Math.floor((now-anchor)/interval)+1)*interval;
    }
    const current = new Date(now);
    if (schedule.monthDay) {
      // Skip months that do not contain the requested calendar day.
      for (let i=0;i<3;i++) {
        const date=new Date(current.getFullYear(),current.getMonth()+i,schedule.monthDay,schedule.hour,schedule.minute);
        if (date.getDate()===schedule.monthDay && date.getTime()>now) return date.getTime();
      }
    }
    // Construct the desired calendar day in local time, including daylight-saving transitions.
    for (let offset = 0; offset <= 7; offset++) {
      const date = new Date(current.getFullYear(),current.getMonth(),current.getDate()+offset,schedule.hour,schedule.minute);
      if (date.getTime() > now && schedule.days.includes(date.getDay())) return date.getTime();
    }
    throw Error('반복 시간을 확인해 주세요.');
  }
  return {parse,nextDue};
})();

(() => {
  if (globalThis.YogiFollowups) return;
  const ignore = /삭제|결제|구매|로그인|로그아웃|회원가입|해지|제출|보내기|장바구니|비밀번호|이메일|\b(?:checkout|buy|delete|remove|unsubscribe|sign\s*(?:in|out|up)|submit|password)\b/iu;
  function choose(candidates, previous) {
    if (!previous?.context) return [];
    const choices = [];
    const seen = new Set();
    for (const row of candidates) {
      if (!['button','link','tab','heading'].includes(row.role) || !row.name || row.name.length<2 ||
          row.name.length>44 || seen.has(row.name) || row.name===previous.name || row.context!==previous.context ||
          (ignore.test(row.name) && !/안내|서류|자격|정책|requirements?|guide|policy/iu.test(row.name)) ||
          /\d{5,}|@|:\/\//u.test(row.name)) continue;
      seen.add(row.name);
      choices.push(row);
    }
    return choices;
  }
  globalThis.YogiFollowups = {choose};
})();

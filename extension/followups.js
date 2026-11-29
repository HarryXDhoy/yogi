(() => {
  if (globalThis.YogiFollowups) return;
  const generic = new Set(['설명','내용','위치','버튼','알려줘','찾아줘','항목','현재','화면','보기','다음','페이지','main','section','article','menu','nav','navigation','button','link','page','what','find','show','with','this','that','the']);
  const ignore = /삭제|결제|구매|로그인|로그아웃|회원가입|해지|제출|보내기|장바구니|비밀번호|이메일|\b(?:checkout|buy|delete|remove|unsubscribe|sign\s*(?:in|out|up)|submit|password)\b/iu;
  function terms(s) {
    return new Set((String(s || '').toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || [])
      .map(term => term.replace(/([가-힣]{2,}?)(?:에서|으로|에게|에는|은|는|이|가|을|를|의|에)$/u,'$1'))
      .filter(term => !generic.has(term)));
  }
  function choose(candidates, goal, evidence, previous) {
    const relevant = terms([goal,evidence,previous?.name].filter(Boolean).join(' '));
    const section = terms(previous?.context);
    const choices = [];
    const seen = new Set();
    for (const row of candidates) {
      if (!['button','link','tab','heading'].includes(row.role) || !row.name || row.name.length<2 ||
          row.name.length>44 || seen.has(row.name) || row.name===previous?.name ||
          (ignore.test(row.name) && !/안내|서류|자격|정책|requirements?|guide|policy/iu.test(row.name)) ||
          /\d{5,}|@|:\/\//u.test(row.name) || !terms(row.name).size) continue;
      const words = terms(row.name);
      const group = terms(row.context);
      let score = 0;
      for (const word of relevant) {
        if (words.has(word)) score += 3;
        if (group.has(word)) score++;
      }
      if (previous?.context && row.context === previous.context && section.size) score += 3;
      if (!score) continue;
      seen.add(row.name);
      choices.push({row,score});
    }
    return choices.sort((a,b) => b.score-a.score).map(item => item.row);
  }
  globalThis.YogiFollowups = {choose};
})();

const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const context = vm.createContext({});
vm.runInContext(readFileSync(path.join(__dirname,'../extension/followups.js'),'utf8'),context);
const row = (name,group) => ({name,role:'link',context:group});

test('follow-ups use the actual related section and skip unrelated navigation, repeats and sensitive actions', () => {
  const previous = row('모집 마감일','article · 동아리 신입 모집');
  const candidates = [row('다른 프로그램','nav'),previous,row('회원가입',previous.context),
    row('지원 자격',previous.context), row('지원 자격',previous.context), row('제출 서류 안내',previous.context),
    row('모집 일정','article · 캠퍼스 소식')];
  const chosen = context.YogiFollowups.choose(candidates,'모집 마감일을 찾아줘','모집 마감일은 금요일',previous);
  assert.deepEqual(Array.from(chosen,item=>item.name),['지원 자격','제출 서류 안내','모집 일정']);
  assert.equal(context.YogiFollowups.choose(candidates,'물의 끓는점','백 도',null).length,0);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const context = vm.createContext({ YeopjariElements: {} });
vm.runInContext(fs.readFileSync(path.resolve(__dirname, '../extension/scroll.js'), 'utf8'), context);
const { parse } = context.YeopjariScroll;

test('separates a movement request from the label of a control or text to insert', () => {
  assert.equal(parse('화면을 조금 내려줘').direct, true);
  assert.equal(parse('페이지 맨 위로 올려줘').sign, -1);
  assert.equal(parse('페이지 맨 위로 올려줘').edge, true);
  assert.equal(parse('목차 안에서 한 화면 내려줘').scope, 'toc');
  assert.equal(parse('목록을 두 화면 아래로 스크롤해줘').pages, 2);
  assert.equal(parse('Please scroll to the bottom').edge, true);
  const target = parse('“맨 아래로 내려줘” 버튼을 찾아줘');
  assert.equal(target.direct, false);
  assert.equal(target.search, true);
  assert.equal(target.located, false);
  assert.equal(parse('검색창에 “아래로 스크롤해줘”라고 써줘').direct, false);
});

test('respects a request to keep the viewport still', () => {
  for (const q of [
    '스크롤하지 말고 문의 버튼 찾아줘',
    '현재 화면에서만 문의 링크 찾아줘',
    'Find the FAQ without scrolling',
    'Do not scroll down',
  ]) {
    assert.equal(parse(q).search, false, q);
    assert.equal(parse(q).direct, false, q);
  }
});

const assert = require('node:assert/strict');
const { test } = require('node:test');
require('../extension/slides-task.js');

const {create} = globalThis.YogiSlidesTask;
const title = '광합성의 원리';
const slide = {title:'빛과 엽록체', bullets:['빛에너지를 흡수한다.', '산소 & 탄소 <생태계> "관계"']};

async function readPackage(plan) {
  const file = create(plan);
  assert.equal(file.type, 'application/vnd.openxmlformats-officedocument.presentationml.presentation');
  const bytes = Buffer.from(await file.arrayBuffer());
  const end = bytes.length - 22;
  assert.equal(bytes.readUInt32LE(end), 0x06054b50);
  const files = new Map();
  let pos = bytes.readUInt32LE(end + 16);
  const entries = bytes.readUInt16LE(end + 10);
  for (let i=0; i<entries; i++) {
    assert.equal(bytes.readUInt32LE(pos), 0x02014b50);
    const size = bytes.readUInt32LE(pos + 24);
    const nameSize = bytes.readUInt16LE(pos + 28);
    const name = bytes.toString('utf8', pos+46, pos+46+nameSize);
    const local = bytes.readUInt32LE(pos + 42);
    assert.equal(bytes.readUInt32LE(local), 0x04034b50);
    assert.equal(bytes.readUInt16LE(local+8), 0, 'uncompressed entries');
    assert.equal(bytes.toString('utf8', local+30, local+30+nameSize), name);
    const start = local + 30 + nameSize + bytes.readUInt16LE(local+28);
    files.set(name, bytes.toString('utf8', start, start+size));
    pos += 46 + nameSize + bytes.readUInt16LE(pos+30) + bytes.readUInt16LE(pos+32);
  }
  assert.equal(pos, end);
  assert.equal(files.size, entries);
  return files;
}

test('exports exactly the planned slides as editable widescreen Korean text', async () => {
  const files = await readPackage({title, slides:[slide,{title:'탄소 순환',bullets:['이산화탄소를 고정한다.']}]});
  const presentation = files.get('ppt/presentation.xml');
  assert.equal((presentation.match(/<p:sldId /gu) || []).length, 2);
  assert.match(presentation, /<p:sldSz cx="12192000" cy="6858000"/u);
  assert.match(files.get('ppt/_rels/presentation.xml.rels'), /Id="rId2".*?Target="slides\/slide1.xml"/u);
  const first = files.get('ppt/slides/slide1.xml');
  assert.match(first, /<p:ph type="title".*?<a:t>빛과 엽록체<\/a:t>/u);
  assert.match(first, /<a:t>광합성의 원리<\/a:t>/u);
  assert.match(first, /<a:t>산소 &amp; 탄소 &lt;생태계&gt; &quot;관계&quot;<\/a:t>/u);
  assert.equal(first.split('<a:buChar char="•"/>').length-1, 2);
  assert.match(first, /<a:ea typeface="Malgun Gothic"/u);
  assert(!files.has('ppt/slides/slide3.xml'));
  assert([...files.values()].every(part => !part.includes('TargetMode="External"')));
});

test('a title-only slide stays one slide and XML in the title remains literal text', async () => {
  const prompt = '<a:hlinkClick r:id="rId2"/>';
  const files = await readPackage({title:prompt, slides:[{title:prompt,bullets:[]}]});
  const first = files.get('ppt/slides/slide1.xml');
  assert(!first.includes('<a:hlinkClick'));
  assert.equal(first.split('&lt;a:hlinkClick').length-1, 1);
  assert(!first.includes('name="본문"'));
});

test('rejects malformed or unrenderably dense plans without dropping slides or bullets', () => {
  for (const plan of [
    null,
    {title,slides:[]},
    {title,slides:new Array(41).fill(slide)},
    {title,slides:[{title:'',bullets:[]}]},
    {title,slides:[{title:'발표',bullets:[{text:'예상하지 않은 형식'}]}]},
    {title,slides:[{title:'발표',bullets:['텍스트'+String.fromCharCode(1)]}]},
    {title,slides:[{title:'발표',bullets:new Array(10).fill('가'.repeat(280))}]},
  ]) assert.throws(() => create(plan));
});

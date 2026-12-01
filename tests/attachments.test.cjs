const assert = require('node:assert/strict');
const test = require('node:test');
const vm = require('node:vm');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const script = readFileSync(join(__dirname,'../extension/attachments.js'),'utf8');

function moduleWith(apis = {}) {
  const scope = vm.createContext({TextDecoder,btoa,...apis});
  vm.runInContext(script,scope);
  return scope.YogiAttachments;
}
function file(name, data, type = '') {
  const blob = new Blob([data],{type});
  blob.name = name;
  return blob;
}
function controls() {
  const doc = {createElement() { return {ownerDocument:doc,children:[],replaceChildren(...x) { this.children=x; },
    append(...x) { this.children.push(...x); },addEventListener(name,cb) { this[name]=cb; },
    focus() {},setAttribute(key,value) { this[key]=value; }}; }};
  const button = doc.createElement(), input = doc.createElement(), list = doc.createElement(), note = doc.createElement();
  const ui = moduleWith().bind({button,input,list,note});
  return {button,input,list,note,ui, select(files,trusted=true) { input.files=files; return input.change({isTrusted:trusted}); }};
}

test('UTF text is read as data, including source markup, byte order marks and sanitized basenames',async () => {
  const {readFile} = moduleWith();
  const text = '<script>untrusted contents</script>\n홍길동';
  const f = file('C:\\fakepath\\\u202etest.html',text);
  assert.deepEqual({...await readFile(f)},{kind:'text',name:'test.html',text});
  const csv = file('측정값.csv',Buffer.concat([Buffer.from([0xff,0xfe]),Buffer.from('제목,금액','utf16le')]));
  assert.equal((await readFile(csv)).text,'제목,금액');
  await assert.rejects(readFile(file('bad.txt',Buffer.from([0xc2,0x21]))),/UTF-8/);
  await assert.rejects(readFile(file('binary.txt',Buffer.from([0,1]))),/텍스트로/);
  await assert.rejects(readFile(file('long.txt','가'.repeat(24001))),/24,000/);
  await assert.rejects(readFile(file('notes.pdf','%PDF')),/화면 캡처/);
  await assert.rejects(readFile(file('image.svg','<svg></svg>')),/선택/);
});

test('a text file that can be attached is also accepted when it is sent',async () => {
  const scope = vm.createContext({TextEncoder,atob,URL});
  vm.runInContext(readFileSync(join(__dirname,'../extension/agent-model.js'),'utf8'),scope);
  const {readFile} = moduleWith();
  // Page breaks from RFCs and PDF exports, and soft line breaks from Word and PowerPoint.
  const sent = scope.YogiAgentModel.checked({observationId:'11111111-1111-4111-8111-111111111111',goal:'요약해 줘',
    observation:[],history:[],candidates:[],attachments:[await readFile(file('rfc.txt','1쪽\f2쪽\v끝'))]});
  assert.equal(sent.attachments[0].text,'1쪽\n2쪽\n끝');
});

test('trusted native selection, cancel, remove and async clear never expose an unselected file',async () => {
  const {button,input,list,note,ui,select} = controls();
  let opened = 0;
  input.click = () => { opened++; };
  button.click({isTrusted:false});
  button.click({isTrusted:true});
  assert.equal(opened,1);
  await select([file('hello.txt','hello')],false);
  assert.equal(ui.files().length,0);
  await select([file('hello.txt','hello')]);
  await select([]);
  const copy = ui.files();
  copy[0].text = 'changed';
  assert.equal(ui.files()[0].text,'hello');
  await select([file('valid.txt','word'),file('bad.txt','')]);
  assert.match(note.textContent,/비어/);
  assert.equal(ui.files().length,1);
  const remove = list.children[0].children[1];
  assert.equal(remove['aria-label'],'hello.txt 첨부 해제');
  ui.lock(true);
  remove.click({isTrusted:true});
  assert.equal(ui.files().length,1);
  ui.lock(false);
  remove.click({isTrusted:true});
  assert.equal(ui.files().length,0);
  let complete;
  const reading = select([{name:'later.txt',size:5,arrayBuffer:() => new Promise(resolve=>{ complete=resolve; })}]);
  assert.equal(ui.busy(),true);
  ui.clear();
  complete(new TextEncoder().encode('later').buffer); await reading;
  assert.equal(ui.files().length,0);
  assert.equal(ui.busy(),false);
});

test('file and text totals are validated as a batch with previous selections retained',async () => {
  const {ui,select,note} = controls();
  await select([file('a.txt','a'.repeat(14000))]);
  await select([file('b.txt','b'.repeat(11000))]);
  assert.equal(ui.files().length,1);
  assert.match(note.textContent,/합계/);
  await select([file('c.txt','c'),file('d.txt','d'),file('e.txt','e')]);
  assert.equal(ui.files().length,1);
  assert.match(note.textContent,/3개/);
});

function pngHeader(width,height) {
  const b = Buffer.alloc(33);
  Buffer.from('89504e470d0a1a0a0000000d49484452','hex').copy(b);
  b.writeUInt32BE(width,16); b.writeUInt32BE(height,20);
  return b;
}
test('large image dimensions and disguised formats are rejected before decoding',async () => {
  let decodes = 0;
  const {readFile} = moduleWith({createImageBitmap() { decodes++; }});
  await assert.rejects(readFile(file('huge.png',pngHeader(32000,32000))),/너무 커/);
  await assert.rejects(readFile(file('not-really.jpg','<html>')),/이미지/);
  assert.equal(decodes,0);
});
test('a fresh raster is resized to both limits; input metadata cannot reach the outbound payload',async () => {
  const drawn=[];
  let closed=false;
  const bitmap = {width:2400,height:1600, close() { closed=true; }};
  const {readFile} = moduleWith({
    createImageBitmap:async () => bitmap,
    OffscreenCanvas:class {
      getContext() { return {drawImage:(_b,_x,_y,w,h) => drawn.push([w,h])}; }
      async convertToBlob({type}) {
        assert.equal(type,'image/png');
        if (drawn.length===1) return new Blob([new Uint8Array(400000)],{type});
        return new Blob([pngHeader(this.width,this.height),Buffer.alloc(40)],{type});
      }
    }
  });
  const image=await readFile(file('카메라.png',Buffer.concat([pngHeader(2400,1600),Buffer.from('EXIF-GPS-metadata')])));
  assert.equal(image.kind,'image');
  assert.equal(closed,true);
  assert.equal(drawn[0][0],1024);
  assert.equal(drawn.length,2);
  const encoded=Buffer.from(image.dataUrl.replace('data:image/png;base64,',''),'base64');
  assert.equal(encoded.includes('EXIF-GPS'),false);
  assert.ok(encoded.length<240*1024 && encoded.readUInt32BE(16)<1024);
});

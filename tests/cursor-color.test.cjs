const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const context = vm.createContext({});
vm.runInContext(readFileSync(join(__dirname, '../extension/cursor.js'), 'utf8'), context);
const mint = '#54DAB8';
const violet = '#8062E8';
const blue = '#538AE3';

function fixture() {
  const writes = [], rendered = [], errors = [];
  const selection = context.YeopjariCursor.colorSelection({
    render: value => rendered.push(value),
    save: value => new Promise((resolve,reject) => writes.push({value,resolve,reject})),
    onError: error => errors.push(error),
  });
  return {selection,writes,rendered,errors};
}

test('a stale panel never paints an uncommitted swatch and preserves a confirmed remote change on failure', async () => {
  const {selection,writes,rendered,errors} = fixture();
  selection.receive(mint,true);
  const pending = selection.select(violet);
  assert.deepEqual(rendered,[mint]);
  selection.receive(blue);
  writes[0].reject(Error('Extension context invalidated.'));
  await pending;
  assert.deepEqual(rendered,[mint,blue]);
  assert.equal(errors.length,1);
  selection.receive(mint,true);
  assert.equal(rendered.at(-1),blue);
});

test('quick successive swatches serialize writes and display the latest successful choice', async () => {
  const {selection,writes,rendered,errors} = fixture();
  selection.receive(mint,true);
  const pending = selection.select(violet);
  void selection.select(mint);
  void selection.select(blue);
  assert.deepEqual(writes.map(w=>w.value),[violet]);
  selection.receive(violet); // echoed storage event for the first write
  writes[0].resolve();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(writes.map(w=>w.value),[violet,blue]);
  assert.deepEqual(rendered,[mint]);
  writes[1].resolve();
  await pending;
  assert.deepEqual(rendered,[mint,blue]);
  assert.equal(errors.length,0);
});

test('initial preferences arriving during a save do not override its acknowledgement', async () => {
  const {selection,writes,rendered} = fixture();
  const pending = selection.select(blue);
  selection.receive(mint,true);
  writes[0].resolve();
  await pending;
  assert.equal(rendered.at(-1),blue);
});

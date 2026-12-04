const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {resolve} = require('node:path');

const read = path => readFileSync(resolve(__dirname, '..', path), 'utf8');

test('the task engine has no fixed destination or dependency on the blind evaluation examples', () => {
  const pool = read('evaluation/pool.tsv').trim().split('\n').slice(1);
  const examples = new Set();
  for (const line of pool) {
    const [, pages, goal] = line.split('\t');
    examples.add(goal);
    for (const address of pages.match(/https?:\/\/[^\s;]+/g) || []) {
      examples.add(new URL(address).hostname.replace(/^www\./u, ''));
    }
  }
  const modules = ['destinations','elements','typing','code-task','page-agent','computer-page',
    'agent-keys','agent-session','agent-runner','agent-model','tab-routing'];
  const paths = [...modules.map(name => 'extension/' + name + '.js'), 'supabase/functions/_shared/agent-model.js'];
  for (const path of paths) {
    // A fresh account has one query-free discovery homepage. No page operation
    // may branch on that provider or ship other per-site destinations.
    const src = path === 'extension/destinations.js'
      ? read(path).replace("const defaultSearchHome = 'https://www.google.com/';", '')
      : read(path);
    // Account and billing clients have service endpoints. Page operation modules
    // use addresses supplied by the user or discovered in the current document.
    assert.doesNotMatch(src, /https?:\/\/[a-z0-9-]+\.[a-z0-9.-]+/iu, path);
    assert.doesNotMatch(src, /mq-editable-field|\.(?:cm-editor|cm-content|CodeMirror|monaco-editor)|data-testid\s*[\^$*]?=/iu, path);
    for (const example of examples) assert.ok(!src.includes(example), path + ' contains ' + example);
  }
});

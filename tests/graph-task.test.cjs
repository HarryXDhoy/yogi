const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = readFileSync(join(__dirname, '../extension/graph-task.js'), 'utf8');
function graphAt(url) {
  const context = vm.createContext({location: new URL(url)});
  vm.runInContext(source, context);
  return context.YeopjariGraphTask;
}
const graph = graphAt('https://www.desmos.com/calculator?lang=ko');

test('accepts a finite set of equations, equality curves, coordinate points and defined sliders', () => {
  const formulas = ['a=1', 'y=a(x-1)²+2', 'x²+y²=9', '(0,2)', 'y=sin(x)+sqrt(x+1)', 'y<=abs(x)'];
  assert.deepEqual([...graph.validate(formulas)], ['a=1','y=a(x-1)^2+2','x^2+y^2=9','(0,2)','y=sin(x)+sqrt(x+1)','y<=abs(x)']);
  assert.deepEqual([...graph.validate(['y=π×x−1'])], ['y=pi*x-1']);
});

test('refuses incomplete expressions, undeclared coefficients, duplicate curves and non-math strings', () => {
  for (const invalid of [
    ['y=x+'], ['y=(x+2'], ['y=unknown(x)'], ['y=x;1'], ['y=x\ny=2'],
    ['y=foo.bar'], ['y=\\text{anything}'], ['a=1'], ['y=a*x'], ['b=1','b=2','y=b*x'],
    ['y=2x','y=2*x'], ['y=(x,1)'], ['y=sin()'], ['y=1.2.3'], [], Array(9).fill('y=x'),
    ['x'.repeat(161)], [null]
  ]) assert.throws(() => graph.validate(invalid), 'unsupported math must stop before editing');
});

test('limits direct execution to a public calculator', () => {
  assert.equal(graph.isSupported(), true);
  assert.equal(graphAt('https://www.desmos.com/calculator/abc123').isSupported(), true);
  for (const url of ['http://www.desmos.com/calculator','https://teacher.desmos.com/calculator',
    'https://www.desmos.com/calculator/saved-graph/report', 'https://www.desmos.com/geometry',
    'https://desmos.com.example.test/calculator'])
    assert.equal(graphAt(url).isSupported(), false);
});

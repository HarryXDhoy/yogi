'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const path = require('node:path');
const script = path.resolve(__dirname, '../scripts/verify_vercel_deployment.py');
function run(body) {
  const setup = `import importlib.util\ns=importlib.util.spec_from_file_location('receipt', ${JSON.stringify(script)})\nm=importlib.util.module_from_spec(s)\ns.loader.exec_module(m)\n`;
  assert.equal(execFileSync('python3', ['-c', setup + body + '\nprint("ok")'], {encoding:'utf8'}).trim(), 'ok');
}

test('Vercel receipts support flat/nested CLI data without treating receipt as completion proof', () => run(`
url='https://yogi-ab123-harryjaewon-8494s-projects.vercel.app'
assert m.deployment_locator({'deployment':{'id':'dpl_abc123','url':url}})=='dpl_abc123'
assert m.deployment_locator({'url':url})=='yogi-ab123-harryjaewon-8494s-projects.vercel.app'
assert m.deployment_locator({'result':{'deploymentId':'dpl_abc123'}})=='dpl_abc123'
`));

test('Vercel receipts reject missing, ambiguous, foreign and credential-bearing locations', () => run(`
bad=[{}, {'url':'https://evil.example/'}, {'url':'https://user:password@yogi-ab123-harryjaewon-8494s-projects.vercel.app'}, {'ids':['dpl_one','dpl_two']}, {'id':'../../private'}]
for value in bad:
    try:
        m.deployment_locator(value)
        raise AssertionError('Accepted unsafe receipt')
    except ValueError:
        pass
`));

test('API readback must match exact production project, status and commit', () => run(`
sha='a'*40
row={'projectId':m.PROJECT,'target':'production','readyState':'READY','meta':{'githubCommitSha':sha},'url':'yogi-ab123-harryjaewon-8494s-projects.vercel.app','id':'dpl_abc123'}
assert m.verify_deployment(row,sha)['commit']==sha
for key,value in [('projectId','other'),('target','preview'),('readyState','BUILDING'),('meta',{'githubCommitSha':'b'*40}),('url','evil.example'),('id','bad')]:
    bad={**row,key:value}
    try:
        m.verify_deployment(bad,sha)
        raise AssertionError('Accepted mismatched deployment')
    except ValueError:
        pass
`));

'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname,'../landing/analytics.js'),'utf8');
function fixture(overrides={}) {
  const scripts=[];
  const context=vm.createContext({URL,window:{},navigator:overrides.navigator||{},
    location:{protocol:overrides.protocol||'https:',origin:'https://yogi-yogi.vercel.app'},
    document:{querySelector:()=>scripts[0]||null,createElement:()=>({dataset:{}}),head:{appendChild:s=>scripts.push(s)}}});
  const run=()=>vm.runInContext(source,context);
  run();return {context,scripts,run};
}

test('website analytics loads once from the same origin and sanitizes page URLs',()=>{
  const f=fixture();f.run();assert.equal(f.scripts.length,1);
  assert.equal(f.scripts[0].src,'/_vercel/insights/script.js');
  assert.equal(f.scripts[0].defer,true);
  const [name,filter]=f.context.window.vaq[0];assert.equal(name,'beforeSend');
  assert.equal(filter({type:'pageview',url:'https://yogi-yogi.vercel.app/?token=private#private'}).url,'https://yogi-yogi.vercel.app/');
});

test('website analytics rejects custom events, malformed and cross-origin page URLs',()=>{
  const filter=fixture().context.window.vaq[0][1];
  for(const event of [null,{type:'event',url:'https://yogi-yogi.vercel.app/'},{type:'pageview',url:'https://other.example/'},{type:'pageview',url:'bad'}]) assert.equal(filter(event),null);
});

test('website analytics respects DNT/GPC and does not load on insecure local development',()=>{
  for(const options of [{navigator:{doNotTrack:'1'}},{navigator:{globalPrivacyControl:true}},{protocol:'http:'}]) {
    const f=fixture(options);assert.equal(f.scripts.length,0);assert.equal(f.context.window.va,undefined);
  }
});

test('analytics loader and privacy link are part of the public landing page only',()=>{
  const html=fs.readFileSync(path.join(__dirname,'../landing/index.html'),'utf8');
  assert.equal((html.match(/src="analytics\.js"/g)||[]).length,1);
  assert.match(html,/github\.com\/HarryXDhoy\/yogi\/blob\/main\/PRIVACY\.md/);
  const manifest=fs.readFileSync(path.join(__dirname,'../extension/manifest.json'),'utf8');
  const worker=fs.readFileSync(path.join(__dirname,'../extension/background.js'),'utf8');
  assert.doesNotMatch(manifest+worker,/(?:landing\/analytics|_vercel\/insights)/);
});

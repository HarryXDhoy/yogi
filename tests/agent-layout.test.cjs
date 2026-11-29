const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const vm = require('node:vm');
const source = readFileSync(join(__dirname,'../extension/agent-layout.js'),'utf8');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9WHM5hQAAAAASUVORK5CYII=','base64');

function setup(fail) {
  const canvases = [];
  class Canvas {
    constructor(width,height) {this.width=width;this.height=height;this.text=[];this.rects=[];this.lines=[];canvases.push(this);}
    getContext(type) {
      assert.equal(type,'2d');
      if (fail==='context') return null;
      const output=this;
      return {
        fillText(value,x,y){output.text.push({value,x,y});},
        fillRect(x,y,w,h){output.rects.push({x,y,w,h,color:this.fillStyle});},
        strokeRect(){},beginPath(){},moveTo(){},lineTo(x,y){output.lines.push([x,y]);},stroke(){},
        // A raster or remote-content read would make the success cases fail.
        drawImage(){throw Error('unexpected external image');},
        getImageData(){throw Error('unexpected source pixels');},
      };
    }
    async convertToBlob(opts) {
      assert.equal(opts.type,'image/png');
      if(fail==='encoder')throw Error('encoder failure');
      return new Blob([fail==='size' ? new Uint8Array(195*1024) : png],{type:fail==='mime' ? 'text/html' : 'image/png'});
    }
  }
  const scope = vm.createContext({OffscreenCanvas:fail==='canvas' ? undefined : Canvas,Uint8Array,btoa});
  vm.runInContext(source,scope);
  return {render:scope.YogiAgentLayout.render,canvases};
}
function scene(count = 6) {
  const candidates=Array.from({length:count},(_,i)=>({id:'id'+i,role:i===0?'textbox':'button',name:'unrendered field '+i}));
  return {candidates,map:{width:900,height:600,items:candidates.map((c,i)=>({id:c.id,rect:[20+i*15,20+i*8,40,24]}))}};
}

test('renders PNG from validated bounds, labeled by the original candidate order even when map order differs', async()=>{
  const {render,canvases}=setup(),{map,candidates}=scene();
  map.items=map.items.slice(1).reverse();
  map.items.push({id:'not-issued',rect:[0,0,10,10]});
  const output=await render(map,candidates);
  assert.equal(output,'data:image/png;base64,'+png.toString('base64'));
  assert.deepEqual(canvases[0].text.map(t=>t.value),['2','3','4','5','6']);
  assert(canvases[0].width<=624);assert(canvases[0].height<=434);
});

test('never draws page text, source URLs, colors, ID strings or remote pixels',async()=>{
  const {render,canvases}=setup(),{map,candidates}=scene();
  const secret='https://private.example/path?token=secret';
  candidates.forEach((c,i)=>Object.assign(c,{id:secret+i,role:secret,name:secret,label:secret,color:secret}));
  map.items.forEach((r,i)=>Object.assign(r,{id:secret+i,color:secret,bitmap:secret,rect:r.rect}));
  const output=await render(map,candidates);
  assert.ok(output);assert(canvases[0].text.every(t=>/^\d{1,3}$/.test(t.value)));
  assert(!JSON.stringify(canvases).includes(secret));
  assert(canvases[0].rects.every(r=>/^#[0-9A-F]{6}$/.test(r.color)));
});

test('discards unknown, duplicated, nonfinite, invisible and offscreen rectangles before the three-control threshold',async()=>{
  const {render,canvases}=setup(),{map,candidates}=scene(8);
  map.items[0].rect[0]=NaN;
  map.items[1].rect[1]=-1;
  map.items[2].rect[2]=0;
  map.items[3].rect=[899,599,12,2];
  map.items.push({...map.items[4]});
  candidates[6].id=candidates[5].id;
  assert.equal(await render(map,candidates),null);assert.equal(canvases.length,0);
  for(const bad of [0,Infinity,16001,'500']) {
    const s=scene();s.map.width=bad;
    assert.equal(await render(s.map,s.candidates),null);
  }
});

test('labels remain separated for dense controls, with bounded images and a finite number of ordinals',async()=>{
  const {render,canvases}=setup(),{map,candidates}=scene(100);
  for(const item of map.items)item.rect=[1,1,2,2];
  map.width=16000;map.height=16;
  assert.ok(await render(map,candidates));
  const {text,lines,width,height}=canvases[0];
  assert.equal(text.length,48);assert(lines.length>0);
  for(const [i,a] of text.entries()){
    assert(a.x-13>=0 && a.x+13<=width && a.y-8>=0 && a.y+8<=height);
    for(const b of text.slice(0,i)) assert(Math.abs(a.x-b.x)>=26 || Math.abs(a.y-b.y)>=16);
  }
});

test('unavailable or failed canvas/encoding produces no image and excess inputs are refused',async()=>{
  const {map,candidates}=scene();
  for(const failure of ['canvas','context','encoder','size','mime'])
    assert.equal(await setup(failure).render(map,candidates),null,failure);
  assert.equal(await setup().render({...map,items:Array(101).fill(map.items[0])},candidates),null);
  assert.equal(await setup().render(map,Array(101).fill(candidates[0])),null);
});

// Draw only the geometry of this observation's candidates. The worker never
// imports page pixels, site colors, labels or URLs into this canvas.
(() => {
  if (globalThis.YogiAgentLayout) return;
  const fields = new Set(['textbox','searchbox','combobox','spinbutton','listbox']);
  const selectors = new Set(['checkbox','radio','switch','tab','slider']);
  const maxDrawn = 48;
  const padding = 12;
  const cellWidth = 29, cellHeight = 21;

  function collect(map, candidates) {
    if (!map || ![map.width,map.height].every(n => Number.isFinite(n) && n >= 16 && n <= 16000) ||
        !Array.isArray(candidates) || candidates.length > 100 || !Array.isArray(map.items) || map.items.length > 100) return [];
    const rects = new Map();
    for (const item of map.items) {
      if (typeof item?.id !== 'string' || !Array.isArray(item.rect) || item.rect.length !== 4 ||
          !item.rect.every(Number.isFinite)) continue;
      const [x,y,w,h] = item.rect;
      if (x < 0 || y < 0 || w < 2 || h < 2 || x+w > map.width || y+h > map.height) continue;
      // An ID must identify one rectangle. Omit ambiguous map entries.
      rects.set(item.id, rects.has(item.id) ? null : item.rect);
    }
    const counts = new Map();
    for (const c of candidates) if (typeof c?.id === 'string') counts.set(c.id,(counts.get(c.id) || 0)+1);
    const rows = [];
    for (const [index,c] of candidates.entries()) {
      const rect = rects.get(c?.id);
      if (!rect || counts.get(c.id) !== 1) continue;
      rows.push({number:index+1,rect,role:c.role});
      if (rows.length === maxDrawn) break;
    }
    return rows;
  }

  function paint(map, rows) {
    const scale = Math.min(600/map.width,410/map.height);
    const w = map.width*scale, h = map.height*scale;
    const width = Math.max(248,Math.ceil(w)+2*padding), height = Math.max(180,Math.ceil(h)+2*padding);
    const canvas = new OffscreenCanvas(width,height);
    const ctx = canvas.getContext('2d',{alpha:false});
    if (!ctx) return null;
    const left = (width-w)/2, top = (height-h)/2;
    ctx.fillStyle = '#EDF0F3'; ctx.fillRect(0,0,width,height);
    ctx.fillStyle = '#FFFFFF'; ctx.fillRect(left,top,w,h);
    ctx.strokeStyle = '#C4CBD3'; ctx.lineWidth = 1; ctx.strokeRect(left,top,w,h);

    const boxes = rows.map(({number,rect:[x,y,rw,rh],role}) => ({
      number,role,x:left+x*scale,y:top+y*scale,w:rw*scale,h:rh*scale,
    }));
    // Paint large enclosing controls first so nested controls stay visible.
    for (const box of [...boxes].sort((a,b)=>b.w*b.h-a.w*a.h)) {
      const field = fields.has(box.role), selector = selectors.has(box.role);
      ctx.fillStyle = field ? '#EEF3F7' : selector ? '#E6EBEF' : '#F6F7F8';
      ctx.strokeStyle = field ? '#73899A' : selector ? '#8795A0' : '#99A2AA';
      ctx.fillRect(box.x,box.y,box.w,box.h);
      ctx.strokeRect(box.x,box.y,box.w,box.h);
    }

    // Pick the nearest unused label slot to each control center. On dense
    // screens leaders connect displaced labels without obscuring their digits.
    const slots = [];
    for (let y=cellHeight/2+2; y<=height-cellHeight/2-2; y+=cellHeight)
      for (let x=cellWidth/2+2; x<=width-cellWidth/2-2; x+=cellWidth) slots.push({x,y});
    for (const box of boxes) {
      const cx = box.x+box.w/2, cy = box.y+box.h/2;
      let closest = 0, distance = Infinity;
      for (const [index,s] of slots.entries()) {
        const d = (s.x-cx)**2+(s.y-cy)**2;
        if (d < distance) { closest=index; distance=d; }
      }
      const [label] = slots.splice(closest,1);
      box.label = label;
      if (label.x < box.x || label.x > box.x+box.w || label.y < box.y || label.y > box.y+box.h) {
        ctx.beginPath(); ctx.moveTo(label.x,label.y); ctx.lineTo(cx,cy);
        ctx.strokeStyle='#697887'; ctx.stroke();
      }
    }
    ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const {number,label:{x,y}} of boxes) {
      ctx.fillStyle='#273946'; ctx.fillRect(x-13,y-8,26,16);
      ctx.fillStyle='#FFFFFF'; ctx.fillText(String(number),x,y,24);
    }
    return canvas;
  }

  async function render(map,candidates) {
    if (typeof OffscreenCanvas !== 'function') return null;
    try {
      const rows = collect(map,candidates);
      if (rows.length < 3) return null;
      const canvas = paint(map,rows);
      if (!canvas) return null;
      const png = await canvas.convertToBlob({type:'image/png'});
      if (png.type !== 'image/png' || !png.size || png.size > 192*1024) return null;
      const bytes = new Uint8Array(await png.arrayBuffer());
      let binary = '';
      for (let i=0;i<bytes.length;i+=8192) binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
      return 'data:image/png;base64,'+btoa(binary);
    } catch { return null; }
  }
  globalThis.YogiAgentLayout = Object.freeze({render});
})();

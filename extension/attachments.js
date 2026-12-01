// Attachment bytes are read only from the user's file picker. The page never receives a file input event.
(() => {
  const uiText = globalThis.YogiI18n?.message || String.raw;
  if (globalThis.YogiAttachments) return;
  const maxFiles = 3, maxText = 24000, maxPixels = 32 * 1024 * 1024;
  const maxImageBytes = 12 * 1024 * 1024, maxOutputBytes = 240 * 1024;
  const textExtensions = new Set('txt md markdown csv tsv json jsonl yaml yml toml xml html htm css scss js mjs cjs jsx ts tsx py rb java c cc cpp h hpp cs go rs sh bash zsh sql log ini conf properties diff patch tex r ipynb'.split(' '));
  const imageExtensions = new Set(['png','jpg','jpeg','webp']);
  const accept = [...textExtensions, ...imageExtensions].map(ext => '.' + ext).join(',');
  const help = () => uiText`텍스트·코드·표 또는 PNG·JPG·WebP 이미지를 선택해 주세요.`;
  function displayName(raw) {
    const last = String(raw || '').split(/[/\\]/u).pop();
    const clean = last.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/gu,'').trim();
    return clean.slice(0,120).replace(/[\ud800-\udbff]$/u,'') || uiText`첨부 파일`;
  }
  function textContents(bytes, name) {
    const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' :
      bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
    let text;
    try { text = new TextDecoder(encoding,{fatal:true}).decode(bytes); }
    catch { throw Error(uiText`${name} 파일을 읽을 수 없어요. UTF-8 또는 UTF-16 텍스트로 저장해 주세요.`); }
    if (!text.trim()) throw Error(uiText`${name} 파일이 비어 있어요.`);
    if (/[\u0000-\u0008\u000e-\u001f\u007f]/u.test(text)) throw Error(uiText`${name} 파일에 텍스트로 읽을 수 없는 내용이 있어요.`);
    if (text.length > maxText) throw Error(uiText`텍스트는 24,000자까지 첨부할 수 있어요. 필요한 부분을 나눠 주세요.`);
    // Page and soft line breaks, which a model request cannot carry.
    return text.replace(/[\u000b\u000c]/gu,'\n');
  }

  // Check dimensions before allocating a decoded canvas, including highly compressed images.
  function imageSize(bytes) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (bytes.length >= 24 && dv.getUint32(0) === 0x89504e47 && dv.getUint32(4) === 0x0d0a1a0a &&
        dv.getUint32(12) === 0x49484452) return [dv.getUint32(16),dv.getUint32(20)];
    if (bytes.length >= 30 && dv.getUint32(0) === 0x52494646 && dv.getUint32(8) === 0x57454250) {
      const chunk = dv.getUint32(12);
      if (chunk === 0x56503858) {
        const size = i => 1 + bytes[i] + (bytes[i+1]<<8) + (bytes[i+2]<<16);
        return [size(24),size(27)];
      }
      if (chunk === 0x5650384c && bytes[20] === 0x2f) {
        const bits = dv.getUint32(21,true);
        return [(bits & 0x3fff)+1,((bits>>>14) & 0x3fff)+1];
      }
      if (chunk === 0x56503820 && bytes[23] === 0x9d && bytes[24] === 1 && bytes[25] === 0x2a)
        return [dv.getUint16(26,true) & 0x3fff,dv.getUint16(28,true) & 0x3fff];
    }
    if (bytes[0] === 0xff && bytes[1] === 0xd8) {
      let i = 2;
      while (i+3 < bytes.length && bytes[i] === 0xff) {
        while (bytes[i] === 0xff) i++;
        const marker = bytes[i++];
        if (marker === 0xda || marker === 0xd9 || i+2 > bytes.length) break;
        const length = dv.getUint16(i);
        if (length < 2 || i+length > bytes.length) break;
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4,0xc8,0xcc].includes(marker) && length >= 8)
          return [dv.getUint16(i+5),dv.getUint16(i+3)];
        i += length;
      }
    }
    throw Error(uiText`PNG·JPG·WebP 이미지 파일을 다시 선택해 주세요.`);
  }
  async function imageContents(file, bytes) {
    const [width,height] = imageSize(bytes);
    if (!width || !height || width*height > maxPixels || Math.max(width,height) > 32768)
      throw Error(uiText`이미지가 너무 커요. 크기를 줄여서 다시 선택해 주세요.`);
    let bitmap;
    try {
      bitmap = await createImageBitmap(file);
      const canvas = new OffscreenCanvas(1,1);
      const ctx = canvas.getContext('2d');
      let side = Math.min(1024,Math.max(bitmap.width,bitmap.height));
      while (side >= 1) {
        const scale = side / Math.max(bitmap.width,bitmap.height);
        canvas.width = Math.max(1,Math.round(bitmap.width*scale));
        canvas.height = Math.max(1,Math.round(bitmap.height*scale));
        ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
        const png = await canvas.convertToBlob({type:'image/png'});
        if (png.size <= maxOutputBytes) {
          const encoded = new Uint8Array(await png.arrayBuffer());
          let binary = '';
          for (let i=0; i<encoded.length; i+=8192) binary += String.fromCharCode(...encoded.subarray(i,i+8192));
          return 'data:image/png;base64,'+btoa(binary);
        }
        side = Math.floor(side * Math.min(0.8,Math.sqrt(maxOutputBytes/png.size)*0.95));
      }
    } catch { throw Error(uiText`이미지를 읽지 못했어요. PNG 또는 JPG로 다시 저장해 주세요.`); }
    finally { bitmap?.close(); }
    throw Error(uiText`이미지 크기를 줄인 뒤 다시 선택해 주세요.`);
  }

  async function readFile(file) {
    const name = displayName(file.name);
    const ext = /\.([a-z\d]+)$/i.exec(file.name)?.[1]?.toLowerCase();
    const textFile = textExtensions.has(ext) || (!ext && file.type === 'text/plain');
    if (!textFile && !imageExtensions.has(ext)) {
      if (['pdf','doc','docx','hwp','hwpx','ppt','pptx','xls','xlsx'].includes(ext))
        throw Error(uiText`${name}의 필요한 부분을 텍스트나 화면 캡처로 저장해 첨부해 주세요.`);
      throw Error(help());
    }
    if (file.size > (textFile ? 4*maxText+3 : maxImageBytes))
      throw Error(textFile ? uiText`텍스트는 24,000자까지 첨부할 수 있어요. 필요한 부분을 나눠 주세요.` : uiText`이미지 한 장은 12MB까지 선택할 수 있어요.`);
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (textFile) return {kind:'text',name,text:textContents(bytes,name)};
    return {kind:'image',name,dataUrl:await imageContents(file,bytes)};
  }

  function bind({button,input,list,note,onChange = () => {}}) {
    const doc = input.ownerDocument;
    let items = [], removeButtons = [], version = 0, reading = false, locked = false;
    input.accept = accept;
    input.multiple = true;
    function controls() {
      button.disabled = locked || reading || items.length >= maxFiles;
      input.disabled = locked || reading;
      for (const remove of removeButtons) remove.disabled = locked;
    }
    function render(message = '') {
      removeButtons = [];
      list.replaceChildren(...items.map(item => {
        const chip = doc.createElement('span');
        chip.className = 'yogi-file-chip';
        const label = doc.createElement('span');
        label.className = 'yogi-file-name';
        label.textContent = item.name;
        label.title = item.name;
        const remove = doc.createElement('button');
        remove.type = 'button';
        remove.className = 'yogi-file-remove';
        remove.setAttribute('aria-label',uiText`${item.name} 첨부 해제`);
        remove.textContent = '×';
        remove.addEventListener('click',event => {
          if (!event.isTrusted || locked) return;
          items = items.filter(entry => entry !== item);
          render();
          if (!button.disabled) button.focus();
        });
        removeButtons.push(remove);
        chip.append(label,remove);
        return chip;
      }));
      note.textContent = message || (items.length ? uiText`보내면 첨부 내용이 요기 AI에 전달돼요.` : '');
      controls();
      onChange();
    }
    button.addEventListener('click',event => {
      if (event.isTrusted && !button.disabled) input.click();
    });
    input.addEventListener('change',async event => {
      if (!event.isTrusted || locked || reading) return;
      const selected = Array.from(input.files || []);
      input.value = '';
      if (!selected.length) return;
      if (selected.length + items.length > maxFiles) { render(uiText`한 번에 파일을 3개까지 첨부할 수 있어요.`); return; }
      const ticket = ++version;
      reading = true;
      render(uiText`첨부 파일을 읽고 있어요…`);
      let error = '';
      try {
        const added = [];
        for (const file of selected) {
          added.push(await readFile(file));
          if (ticket !== version) return;
        }
        if ([...items,...added].reduce((sum,item) => sum + (item.text?.length || 0),0) > maxText)
          throw Error(uiText`텍스트 파일은 합계 24,000자까지 첨부할 수 있어요. 필요한 부분을 나눠 주세요.`);
        items = [...items,...added];
      } catch (e) {
        error = e instanceof Error && e.name === 'Error' ? e.message : uiText`파일을 읽지 못했어요. 다시 선택해 주세요.`;
      } finally {
        if (ticket === version) { reading = false; render(error); }
      }
    });
    function replace(files = []) {
      version++;
      reading = false;
      input.value = '';
      items = files.map(item => ({...item}));
      render();
    }
    controls();
    return {files:() => items.map(item => ({...item})),busy:() => reading,clear:() => replace(),replace,
      lock(value) { locked = Boolean(value); controls(); }};
  }
  globalThis.YogiAttachments = Object.freeze({accept,bind,readFile});
})();

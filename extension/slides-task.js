(() => {
  const uiText = globalThis.YogiI18n?.message || String.raw;
  if (globalThis.YogiSlidesTask) return;
  const mime = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
  const drawing = 'http://schemas.openxmlformats.org/drawingml/2006/main';
  const presentation = 'http://schemas.openxmlformats.org/presentationml/2006/main';
  const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const pkg = 'http://schemas.openxmlformats.org/package/2006/relationships';
  const ns = `xmlns:p="${presentation}" xmlns:a="${drawing}" xmlns:r="${office}"`;
  const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const emu = pixels => Math.round(pixels * 9525);
  const escape = value => value.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;').replace(/'/g,'&apos;');

  function phrase(value, max, field) {
    if (typeof value !== 'string' || value.length > max || !value.trim()) throw Error(uiText`${field}을 확인해 주세요.`);
    const text = value.trim().replace(/\s+/gu, ' ');
    for (const ch of text) {
      const cp = ch.codePointAt(0);
      if (cp < 32 || (cp >= 0xd800 && cp <= 0xdfff) || cp === 0xfffe || cp === 0xffff)
        throw Error(uiText`${field}에 지원하지 않는 문자가 있어요.`);
    }
    return text;
  }
  function lines(text, width, pt) {
    // Reserve word-wrap space. East Asian full-width glyphs need more room than Latin letters.
    let units = 0;
    for (const ch of text) units += ch === ' ' ? .35 : ch.codePointAt(0) < 256 ? .65 : 1;
    return Math.max(1, Math.ceil(units * pt * 96 / 72 / (width * .88)));
  }
  function layout(title, bullets) {
    let titlePt = bullets.length ? 40 : 50;
    while (titlePt > 22 && lines(title, 1128, titlePt) > (bullets.length ? 2 : 3)) titlePt -= 2;
    const titleHeight = Math.ceil(lines(title, 1128, titlePt) * titlePt * 1.75) + 10;
    const bodyY = 112 + titleHeight + 24, bodyHeight = 650 - bodyY;
    for (let pt = 25; pt >= 14; pt--) {
      const gap = Math.round(pt * .50);
      const height = bullets.reduce((n, s) => n + lines(s, 1080, pt) * pt * 1.73 + gap * 96 / 72, 0);
      if (!bullets.length || height <= bodyHeight) return {titlePt, titleHeight, bodyY, bodyHeight, pt, gap};
    }
    throw Error(uiText`한 슬라이드에 담을 내용이 너무 많아요. 문장을 줄이거나 슬라이드를 나눠 주세요.`);
  }
  const group = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
    '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';
  const fonts = '<a:latin typeface="Aptos"/><a:ea typeface="Malgun Gothic"/><a:cs typeface="Arial"/>';
  const fill = color => '<a:solidFill><a:srgbClr val="' + color + '"/></a:solidFill>';
  function paragraph(text, pointSize, color, {bold = false, bullet = false, gap = 0, align = 'l'} = {}) {
    const bulletStyle = bullet ? '<a:spcAft><a:spcPts val="' + gap * 100 +
      '"/></a:spcAft><a:buChar char="•"/>' : '<a:buNone/>';
    return '<a:p><a:pPr algn="' + align + '"' + (bullet ? ' marL="304800" indent="-254000"' : '') + '>' +
      bulletStyle + '</a:pPr><a:r><a:rPr lang="ko-KR" altLang="en-US" sz="' + pointSize * 100 +
      '" b="' + (bold ? 1 : 0) + '">' + fill(color) + fonts + '</a:rPr><a:t>' + escape(text) + '</a:t></a:r></a:p>';
  }
  function shape(id, name, box, paragraphs, title = false) {
    const [x,y,w,h] = box;
    return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${escape(name)}"/><p:cNvSpPr txBox="1"/><p:nvPr>${title ? '<p:ph type="title"/>' : ''}</p:nvPr></p:nvSpPr>` +
      `<p:spPr><a:xfrm><a:off x="${emu(x)}" y="${emu(y)}"/><a:ext cx="${emu(w)}" cy="${emu(h)}"/></a:xfrm>` +
      '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></p:spPr>' +
      '<p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0"><a:normAutofit/></a:bodyPr>' +
      '<a:lstStyle/>' + paragraphs + '</p:txBody></p:sp>';
  }
  const inheritColors = '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>';
  function slide(deck, item, index, count) {
    const first = index === 0, bg = first ? '242334' : 'FBFAF8', ink = first ? 'FFFFFF' : '252335';
    const secondary = first ? 'CEC3F5' : '665784', body = first ? 'F1EEF8' : '343242';
    const {titlePt, titleHeight, bodyY, bodyHeight, pt, gap} = layout(item.title, item.bullets);
    let shapes = group;
    if (deck !== item.title) {
      let labelPt = 15;
      while (labelPt > 10 && lines(deck,1000,labelPt) > 1) labelPt--;
      shapes += shape(2, uiText`발표 제목`, [76,35,1000,65], paragraph(deck, labelPt, secondary));
    }
    shapes += shape(3,uiText`슬라이드 제목`,[76,item.bullets.length ? 112 : (720-titleHeight)/2,1128,titleHeight],
      paragraph(item.title,titlePt,ink,{bold:true}), true);
    if (item.bullets.length) shapes += shape(4,uiText`본문`,[79,bodyY,1122,bodyHeight],
      item.bullets.map(s => paragraph(s,pt,body,{bullet:true,gap})).join(''));
    shapes += shape(5,uiText`페이지 번호`,[1070,660,134,32],paragraph((index+1)+' / '+count,12,secondary,{align:'r'}));
    return xml + `<p:sld ${ns}><p:cSld><p:bg><p:bgPr>` + fill(bg) +
      '<a:effectLst/></p:bgPr></p:bg><p:spTree>'+shapes+'</p:spTree></p:cSld>'+inheritColors+'</p:sld>';
  }
  function rels(entries) {
    return xml + '<Relationships xmlns="' + pkg + '">' + entries.map(([id,type,target]) =>
      `<Relationship Id="rId${id}" Type="${office}/${type}" Target="${target}"/>`).join('') + '</Relationships>';
  }
  function theme() {
    const colors = {dk1:'252335',lt1:'FFFFFF',dk2:'343242',lt2:'FBFAF8',accent1:'665784',accent2:'527A77',
      accent3:'B77955',accent4:'567596',accent5:'9C6680',accent6:'777F57',hlink:'375C95',folHlink:'784F85'};
    const scheme = Object.entries(colors).map(([k,v])=>`<a:${k}><a:srgbClr val="${v}"/></a:${k}>`).join('');
    const base = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
    const themeFonts = fonts + '<a:font script="Hang" typeface="Malgun Gothic"/>';
    return xml + `<a:theme xmlns:a="${drawing}" name="요기"><a:themeElements><a:clrScheme name="요기">${scheme}</a:clrScheme>` +
      `<a:fontScheme name="한국어"><a:majorFont>${themeFonts}</a:majorFont><a:minorFont>${themeFonts}</a:minorFont></a:fontScheme>` +
      '<a:fmtScheme name="요기"><a:fillStyleLst>'+base.repeat(3)+'</a:fillStyleLst><a:lnStyleLst>'+
      [9525,19050,28575].map(w=>`<a:ln w="${w}">${base}<a:prstDash val="solid"/></a:ln>`).join('')+
      '</a:lnStyleLst><a:effectStyleLst>'+'<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3)+
      '</a:effectStyleLst><a:bgFillStyleLst>'+base.repeat(3)+'</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>';
  }
  function parts(title, slides) {
    const files = new Map(), overrides = [];
    function add(name, type, data) {
      files.set(name,data);
      overrides.push(`<Override PartName="/${name}" ContentType="application/vnd.openxmlformats-officedocument.${type}+xml"/>`);
    }
    files.set('_rels/.rels',rels([[1,'officeDocument','ppt/presentation.xml']]));
    add('ppt/presentation.xml','presentationml.presentation.main',xml+`<p:presentation ${ns}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>`+
      slides.map((_,i)=>`<p:sldId id="${256+i}" r:id="rId${2+i}"/>`).join('')+
      '</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>');
    files.set('ppt/_rels/presentation.xml.rels',rels([[1,'slideMaster','slideMasters/slideMaster1.xml'],
      ...slides.map((_,i)=>[i+2,'slide','slides/slide'+(i+1)+'.xml'])]));
    add('ppt/slideMasters/slideMaster1.xml','presentationml.slideMaster',xml+`<p:sldMaster ${ns}><p:cSld><p:spTree>${group}</p:spTree></p:cSld>`+
      '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>'+
      '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>');
    files.set('ppt/slideMasters/_rels/slideMaster1.xml.rels',rels([[1,'slideLayout','../slideLayouts/slideLayout1.xml'],[2,'theme','../theme/theme1.xml']]));
    add('ppt/slideLayouts/slideLayout1.xml','presentationml.slideLayout',xml+`<p:sldLayout ${ns} type="blank" preserve="1"><p:cSld name="빈 화면"><p:spTree>${group}</p:spTree></p:cSld>${inheritColors}</p:sldLayout>`);
    files.set('ppt/slideLayouts/_rels/slideLayout1.xml.rels',rels([[1,'slideMaster','../slideMasters/slideMaster1.xml']]));
    add('ppt/theme/theme1.xml','theme',theme());
    slides.forEach((s,i)=>{
      add(`ppt/slides/slide${i+1}.xml`,'presentationml.slide',slide(title,s,i,slides.length));
      files.set(`ppt/slides/_rels/slide${i+1}.xml.rels`,rels([[1,'slideLayout','../slideLayouts/slideLayout1.xml']]));
    });
    files.set('[Content_Types].xml',xml+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'+
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'+
      overrides.join('')+'</Types>');
    return files;
  }

  // These bounded XML-only decks use ZIP's uncompressed method. All offsets
  // and lengths are UTF-8 byte lengths, and each central record identifies its local entry.
  const crcTable = Uint32Array.from({length:256}, (_,i) => {
    for (let bit=0; bit<8; bit++) i = (i>>>1) ^ ((i&1) ? 0xEDB88320 : 0);
    return i;
  });
  function zip(files) {
    const textEncoder = new TextEncoder();
    const records=[], directory=[];
    let offset=0, directorySize=0;
    for (const [filename, text] of files) {
      const name=textEncoder.encode(filename), bytes=textEncoder.encode(text);
      let crc=0xffffffff;
      for (const byte of bytes) crc=(crc>>>8)^crcTable[(crc^byte)&255];
      crc=(crc^0xffffffff)>>>0;
      const local=new DataView(new ArrayBuffer(30)), central=new DataView(new ArrayBuffer(46));
      local.setUint32(0,0x04034b50,true);local.setUint16(4,20,true);
      central.setUint32(0,0x02014b50,true);central.setUint16(4,20,true);central.setUint16(6,20,true);
      for (const [header,shift] of [[local,0],[central,2]]) {
        header.setUint16(6+shift,0x0800,true);header.setUint16(12+shift,33,true);
        header.setUint32(14+shift,crc,true);header.setUint32(18+shift,bytes.length,true);
        header.setUint32(22+shift,bytes.length,true);header.setUint16(26+shift,name.length,true);
      }
      central.setUint32(42,offset,true);
      records.push(local.buffer,name,bytes);directory.push(central.buffer,name);
      offset+=30+name.length+bytes.length;directorySize+=46+name.length;
    }
    const end=new DataView(new ArrayBuffer(22));
    end.setUint32(0,0x06054b50,true);end.setUint16(8,files.size,true);end.setUint16(10,files.size,true);
    end.setUint32(12,directorySize,true);end.setUint32(16,offset,true);
    return new Blob([...records,...directory,end.buffer],{type:mime});
  }
  function create(plan) {
    const title=phrase(plan?.title,180,uiText`발표 제목`);
    if (!Array.isArray(plan.slides) || !plan.slides.length || plan.slides.length>40) throw Error(uiText`슬라이드는 1~40장으로 구성해 주세요.`);
    const slides=Array.from(plan.slides,item=>{
      if (!Array.isArray(item?.bullets) || item.bullets.length>10) throw Error(uiText`한 슬라이드에는 요점 10개까지 넣을 수 있어요.`);
      return {title:phrase(item.title,150,uiText`슬라이드 제목`),bullets:Array.from(item.bullets,s=>phrase(s,300,uiText`본문 문장`))};
    });
    return zip(parts(title,slides));
  }
  globalThis.YogiSlidesTask=Object.freeze({create});
})();

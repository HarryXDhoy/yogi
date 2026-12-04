// Only trusted extension settings can list or read these user-selected sources.
globalThis.YogiResources = (() => {
  const apps = Object.freeze({
    gmail:{origin:'https://gmail.googleapis.com',scope:'gmail.readonly'},
    docs:{origin:'https://www.googleapis.com',scope:'drive.readonly'},
    calendar:{origin:'https://www.googleapis.com',scope:'calendar.events.readonly'},
  });
  const label = (ko,en) => globalThis.YogiI18n?.locale()==='en-US' ? en : ko;
  const large = () => Error(label('자료가 너무 커서 첨부할 수 없어요.','This resource is too large to attach.'));
  const invalid = () => Error(label('자료를 읽을 수 없어요. 연결 권한과 자료 형식을 확인해 주세요.','Could not read this resource. Check the connection and its format.'));
  const limited = (s,n) => typeof s==='string' && s.length>0 && s.length<=n;
  async function request(url,options={}) {
    const response=await fetch(url,{...options,credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',
      cache:'no-store',signal:AbortSignal.timeout(20000)});
    if (!response.ok) {
      if ([401,403].includes(response.status)) throw Error(label('연결 권한이 만료되었거나 부족해요. 앱을 다시 연결해 주세요.','Access expired or was denied. Reconnect this app.'));
      throw invalid();
    }
    return response;
  }
  async function read(response, rpcId) {
    if (!response.body || Number(response.headers.get('content-length'))>2*1024*1024) throw large();
    const reader=response.body.getReader(), decoder=new TextDecoder();
    const streaming = rpcId && response.headers.get('content-type')?.startsWith('text/event-stream');
    let bytes=0, buffer='';
    try {
      for (;;) {
        const {done,value}=await reader.read();
        if (!done && (bytes+=value.byteLength)>2*1024*1024) throw large();
        buffer+=done ? decoder.decode() : decoder.decode(value,{stream:true});
        if (streaming) {
          let boundary;
          while ((boundary=/\r?\n\r?\n/.exec(buffer))) {
            const frame=buffer.slice(0,boundary.index); buffer=buffer.slice(boundary.index+boundary[0].length);
            const data=frame.split(/\r?\n/).filter(x=>x.startsWith('data:')).map(x=>x.slice(5).replace(/^ /,'')).join('\n');
            if (!data) continue;
            const msg=JSON.parse(data);
            if (msg.id===rpcId) return msg;
          }
        }
        if (done) break;
      }
      if (streaming) throw invalid();
      return rpcId ? JSON.parse(buffer) : buffer;
    } finally { await reader.cancel().catch(()=>{}); }
  }
  function mcpHeaders(token,transport) {
    const headers={'Content-Type':'application/json',Accept:'application/json, text/event-stream'};
    if (token) headers.Authorization='Bearer '+token;
    if (transport?.version) headers['MCP-Protocol-Version']=transport.version;
    if (transport?.session) headers['Mcp-Session-Id']=transport.session;
    return headers;
  }
  async function closeSession(endpoint,token,transport) {
    if (!transport?.session) return;
    await request(endpoint,{method:'DELETE',headers:mcpHeaders(token,transport)}).then(r=>r.body?.cancel()).catch(()=>{});
  }
  async function mcp(endpoint,token,method,params,context) {
    let transport=context?.transport;
    async function send(method,params,notification=false) {
      const id=notification ? undefined : crypto.randomUUID();
      const response=await request(endpoint,{method:'POST',headers:mcpHeaders(token,transport),body:JSON.stringify({jsonrpc:'2.0',method,params,id})});
      if (notification) {await response.body?.cancel();return;}
      const msg=await read(response,id);
      if (msg?.jsonrpc!=='2.0' || msg.id!==id || !msg.result || msg.error) throw invalid();
      return {result:msg.result,session:response.headers.get('mcp-session-id')};
    }
    try {
      if (!transport) {
        const versions=['2025-11-25','2025-06-18','2025-03-26'];
        const init=await send('initialize',{protocolVersion:versions[0],capabilities:{},clientInfo:{name:'Yogi',version:'1'}});
        transport={version:init.result.protocolVersion,session:init.session};
        if (!versions.includes(transport.version) || !init.result.capabilities?.resources) throw invalid();
        await send('notifications/initialized',{},true);
      }
      if (context) context.transport=transport;
      return (await send(method,params)).result;
    } finally {
      if (!context?.transport) await closeSession(endpoint,token,transport);
    }
  }
  function google(id,token) {
    return async (path,params={},plain=false) => {
      const url=new URL(path,apps[id].origin);
      url.search=new URLSearchParams(params);
      const body=await read(await request(url,{headers:{Authorization:'Bearer '+token}}));
      return plain ? body : JSON.parse(body);
    };
  }
  function listed(id,name) {
    if (!limited(id,4096)) throw invalid();
    return {id,name:String(name || id).slice(0,180)};
  }
  function subject(message) {
    return message.payload?.headers?.find(h=>h.name?.toLowerCase()==='subject')?.value || message.snippet || message.id;
  }
  async function list(source,token,query='',cursor='',context) {
    if (query.length>400 || cursor.length>4096) throw invalid();
    if (source.url) {
      const result=await mcp(source.url,token,'resources/list',cursor ? {cursor} : {},context);
      if (!Array.isArray(result.resources) || (result.nextCursor!=null && !limited(result.nextCursor,4096))) throw invalid();
      return {items:result.resources.map(r=>listed(r.uri,r.title || r.name)),next:result.nextCursor || ''};
    }
    const get=google(source.id,token), page=cursor ? {pageToken:cursor} : {};
    if (source.id==='gmail') {
      const r=await get('/gmail/v1/users/me/messages',{q:query,maxResults:10,...page});
      const items=await Promise.all((r.messages || []).map(async m=>{
        const message=await get('/gmail/v1/users/me/messages/'+encodeURIComponent(m.id),{format:'metadata',metadataHeaders:'Subject'});
        return listed(m.id,subject(message));
      }));
      return {items,next:r.nextPageToken || ''};
    }
    if (source.id==='docs') {
      const escaped=query.replaceAll('\\','\\\\').replaceAll("'","\\'");
      const q="trashed=false and mimeType='application/vnd.google-apps.document'"+(query ? " and name contains '"+escaped+"'" : '');
      const r=await get('/drive/v3/files',{q,pageSize:30,fields:'nextPageToken,files(id,name)',...page});
      return {items:(r.files || []).map(f=>listed(f.id,f.name)),next:r.nextPageToken || ''};
    }
    const timeMin=context?.timeMin || new Date().toISOString();
    if (context) context.timeMin=timeMin;
    const r=await get('/calendar/v3/calendars/primary/events',{q:query,timeMin,singleEvents:true,
      orderBy:'startTime',maxResults:30,...page});
    return {items:(r.items || []).map(e=>listed(e.id,(e.start?.dateTime || e.start?.date || '')+' '+(e.summary || ''))),next:r.nextPageToken || ''};
  }
  function mailText(part) {
    if (!part || part.filename) return '';
    if (part.mimeType==='text/plain' && part.body?.data) {
      const bytes=atob(part.body.data.replaceAll('-','+').replaceAll('_','/'));
      return new TextDecoder().decode(Uint8Array.from(bytes,c=>c.charCodeAt(0)));
    }
    return (part.parts || []).map(mailText).filter(Boolean).join('\n');
  }
  async function contents(source,token,item,context) {
    let body;
    if (source.url) {
      const r=await mcp(source.url,token,'resources/read',{uri:item.id},context);
      body=(r.contents || []).filter(c=>c.uri===item.id && typeof c.text==='string').map(c=>c.text).join('\n');
    } else {
      const get=google(source.id,token), id=encodeURIComponent(item.id);
      if (source.id==='gmail') {
        const r=await get('/gmail/v1/users/me/messages/'+id,{format:'full'});
        body=mailText(r.payload);
        if (body) body=subject(r)+'\n'+body;
      } else if (source.id==='docs') body=await get('/drive/v3/files/'+id+'/export',{mimeType:'text/plain'},true);
      else {
        const r=await get('/calendar/v3/calendars/primary/events/'+id);
        body=[r.summary,r.start?.dateTime || r.start?.date,r.end?.dateTime || r.end?.date,r.location,r.description].filter(Boolean).join('\n');
      }
    }
    body=body?.trim();
    if (!body || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(body)) throw invalid();
    if (body.length>24000) throw large();
    return {kind:'text',name:item.name.replace(/[/\\\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/gu,' ').trim().slice(0,119) || 'Resource',text:body};
  }
  return {apps,list,contents,closeSession};
})();

importScripts('connected-resources.js');
globalThis.YogiPlans = (() => {
  const local=chrome.storage.local, session=chrome.storage.session;
  const get=async(store,key)=>(await store.get(key))[key];
  const put=(store,key,value)=>store.set({[key]:value});
  const stale=()=>Error(globalThis.YogiI18n?.text('계정이나 이용 상태가 바뀌었어요. 현재 화면에서 다시 시도해 주세요.') || '이용 상태를 다시 확인해 주세요.');
  const unavailable=()=>Error(globalThis.YogiI18n?.text('연결 앱은 Pro와 Max에서 사용할 수 있어요.') || '연결 앱은 Pro와 Max에서 사용할 수 있어요.');
  const tokenKey=(view,id)=>'connection-token/'+view.session+'/'+id;
  const sourcesKey=view=>'connection-sources/'+view.owner;
  const pickerKey=id=>'resource-picker/'+id;
  const listKey=id=>'resource-list/'+id;
  const previewKey=id=>'resource-preview/'+id;
  const closedKey=id=>'closed-checkout/'+id;
  const offeredKey=id=>'checkout-followup/'+id;
  let writing=Promise.resolve();
  function change(operation) {
    const p=writing.then(operation);writing=p.catch(()=>{});return p;
  }
  async function releaseListing(tabId) {
    const key=listKey(tabId), listing=await get(session,key);
    if (!listing) return;
    await session.remove(key);
    if (listing.context?.transport?.session) {
      const token=await get(session,tokenKey(listing,listing.source));
      await YogiResources.closeSession(listing.endpoint,token,listing.context.transport);
    }
  }
  chrome.tabs?.onRemoved?.addListener(id=>{
    void releaseListing(id).catch(()=>{});
    void change(async()=>{
      const quote=await get(session,closedKey(id));
      if (quote && !await get(local,offeredKey(quote.owner))) await put(local,offeredKey(quote.owner),{status:'pending',tier:quote.tier});
      await session.remove([closedKey(id),pickerKey(id),previewKey(id)]);
    }).catch(()=>{});
  });
  async function compare(sender) {
    await chrome.tabs.create({url:chrome.runtime.getURL('settings.html')+'#plans',...(sender.tab?.windowId>=0 ? {windowId:sender.tab.windowId} : {})});
    return {};
  }
  async function pick(sender) {
    const view=await YogiMembership.read();
    if (!YogiMembership.can(view,'connections')) throw unavailable();
    const tab=await chrome.tabs.create({url:'about:blank',windowId:sender.tab.windowId,active:true});
    try {
      await put(session,pickerKey(tab.id),{owner:view.owner,session:view.session,tabId:sender.tab.id,doc:sender.documentId,url:sender.url});
      await chrome.tabs.update(tab.id,{url:chrome.runtime.getURL('settings.html')+'#connections'});
      return {};
    } catch (err) { await chrome.tabs.remove(tab.id).catch(()=>{});throw err; }
  }
  async function settings(msg,sender) {
    const view=await YogiMembership.read();
    YogiMembership.check(view);
    const tabId=sender.tab?.id;
    if (!Number.isInteger(tabId)) throw stale();
    const sources=await get(local,sourcesKey(view)) || {};
    const same=()=>YogiMembership.unchanged(view);
    if (msg.command==='view') {
      await writing;
      const followup=await change(async()=>{
        const key=offeredKey(view.owner),offer=await get(local,key);
        if (offer?.status!=='pending') return null;
        if (view.state!=='free' && !view.trial) {
          await put(local,key,{status:'seen'});
          return null;
        }
        return view.sales?.some(row=>row.tier===offer.tier) || view.trials?.length ? offer.tier : null;
      });
      const binding=await get(session,pickerKey(tabId));
      return {account:YogiMembership.publicView(view),session:view.session,canConnect:YogiMembership.can(view,'connections'),
        picking:binding?.session===view.session,followup,
        sources:Object.values(sources).map(({id,name,url})=>({id,name,...(url ? {origin:new URL(url).origin} : {})}))};
    }
    if (view.session!==msg.session) throw stale();
    if (msg.command==='seen') return change(async()=>{
      const key=offeredKey(view.owner),state=await get(local,key);
      if ((view.state!=='free' && !view.trial) || state?.status!=='pending') return false;
      await put(local,key,{status:'seen'});return true;
    });
    if (msg.command==='buy' || msg.command==='trial') {
      const trial=msg.command==='trial';
      const stock=trial ? view.trials : view.sales;
      const row=stock?.find(s=>s.tier===msg.offer?.tier && (trial ? s.days===msg.offer.days && s.tasks===msg.offer.tasks :
        s.amount===msg.offer.amount && s.months===msg.offer.months && s.monthlyBudget===msg.offer.monthlyBudget));
      if (!row) throw stale();
      const dest=await YogiAccount.planAction(trial ? 'agentTrial' : 'agentCheckout',row,view.owner);
      await same();
      if (trial) { await YogiMembership.read();return {}; }
      const checkout=await chrome.tabs.create({url:dest,windowId:sender.tab.windowId});
      await put(session,closedKey(checkout.id),{owner:view.owner,tier:row.tier});
      return {};
    }
    if (!YogiMembership.can(view,'connections')) throw unavailable();
    const builtIn=Object.hasOwn(YogiResources.apps,msg.source) ? YogiResources.apps[msg.source] : null;
    if (msg.command==='connect') {
      let source,token;
      if (builtIn) {
        const granted=await chrome.permissions.contains({origins:[builtIn.origin+'/*']});
        if (!granted) throw unavailable();
        token=await YogiAccount.connectGoogle({scope:'https://www.googleapis.com/auth/'+builtIn.scope,userId:view.owner,session:view.session});
        source={id:msg.source,name:{gmail:'Gmail',docs:'Google Docs',calendar:'Google Calendar'}[msg.source]};
      } else {
        const url=new URL(msg.url);
        if (url.protocol!=='https:' || url.username || url.password || url.hash || url.search || url.href.length>2048 ||
            !(await chrome.permissions.contains({origins:[url.origin+'/*']}))) throw stale();
        if (typeof msg.token!=='string' || msg.token.length>4096 || /[^\x21-\x7e]/.test(msg.token)) throw stale();
        const id=Object.values(sources).find(s=>s.url===url.href)?.id || crypto.randomUUID();
        source={id,name:String(msg.name || url.hostname).slice(0,80),url:url.href};token=msg.token;
        await YogiResources.list(source,token);
      }
      await same();
      await change(async()=>{
        const key=sourcesKey(view),current=await get(local,key) || {};
        await put(session,tokenKey(view,source.id),token);
        await put(local,key,{...current,[source.id]:source});
      });
      return {};
    }
    const source=Object.hasOwn(sources,msg.source) && sources[msg.source];
    if (!source) throw stale();
    if (msg.command==='disconnect') {
      await releaseListing(tabId);
      await change(async()=>{
        const key=sourcesKey(view),current=await get(local,key) || {};
        delete current[source.id];await put(local,key,current);await session.remove(tokenKey(view,source.id));
      });
      return {};
    }
    const token=await get(session,tokenKey(view,source.id));
    if (!source.url && !token) throw Error(globalThis.YogiI18n?.text('계속하려면 앱을 다시 연결해 주세요.') || '계속하려면 앱을 다시 연결해 주세요.');
    if (msg.command==='list') {
      const query=String(msg.query || '');
      let listing;
      if (msg.cursor) {
        listing=await get(session,listKey(tabId));
        if (listing?.session!==view.session || listing.source!==source.id || listing.query!==query || listing.next!==msg.cursor) throw stale();
      } else {
        await releaseListing(tabId);
        listing={session:view.session,source:source.id,endpoint:source.url,query,context:{},remaining:[],providerCursor:''};
      }
      await session.remove(previewKey(tabId));
      try {
        if (!listing.remaining.length) {
          const page=await YogiResources.list(source,token,query,listing.providerCursor,listing.context);
          listing.remaining=page.items;
          listing.providerCursor=page.next;
        }
        listing.items=listing.remaining.slice(0,200);
        listing.remaining=listing.remaining.slice(200);
        listing.next=(listing.remaining.length || listing.providerCursor) ? crypto.randomUUID() : '';
        await same();
        await put(session,listKey(tabId),listing);
        return {items:listing.items,next:listing.next};
      } catch (error) {
        await session.remove(listKey(tabId));
        if (listing.context.transport) await YogiResources.closeSession(source.url,token,listing.context.transport);
        throw error;
      }
    }
    if (msg.command==='preview') {
      const catalog=await get(session,listKey(tabId));
      const item=catalog?.session===view.session && catalog.source===source.id && catalog.items.find(i=>i.id===msg.item);
      if (!item) throw stale();
      const file=await YogiResources.contents(source,token,item,catalog.context);
      await same();await put(session,previewKey(tabId),{session:view.session,source:source.id,item:item.id,file});
      return {file};
    }
    if (msg.command==='attach') {
      const record=await get(session,previewKey(tabId)), binding=await get(session,pickerKey(tabId));
      if (record?.session!==view.session || source.id!==record.source || msg.item!==record.item || binding?.session!==view.session) throw stale();
      const probe=await chrome.tabs.sendMessage(binding.tabId,{type:'routeProbe'},{documentId:binding.doc});
      if (probe?.url!==binding.url) throw stale();
      await same();
      const reply=await chrome.tabs.sendMessage(binding.tabId,{type:'planResourcePicked',file:record.file},{documentId:binding.doc});
      if (!reply?.accepted) throw Error(globalThis.YogiI18n?.text('작업 화면의 첨부 공간을 확인해 주세요.') || '작업 화면의 첨부 공간을 확인해 주세요.');
      await session.remove([previewKey(tabId),pickerKey(tabId)]);
      await releaseListing(tabId);
      await chrome.tabs.update(binding.tabId,{active:true});
      return {};
    }
    throw stale();
  }
  return {compare,pick,settings};
})();

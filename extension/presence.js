// Remember previously opened tabs for this Chrome session. Other tabs are
// eligible only after the user enables the optional all-sites preference.
(() => {
  const key = id => 'logo-tab:' + id;
  async function offer(id) {
    const [local, session] = await Promise.all([
      chrome.storage.local.get(['logoEverywhere','color','logoCorner','theme','language']), chrome.storage.session.get(key(id)),
    ]);
    if (!local.logoEverywhere && !session[key(id)]) return;
    const tab = await chrome.tabs.get(id);
    if (!tab.active || tab.status !== 'complete' || !/^https?:\/\//i.test(tab.url || '') || tab.pendingUrl) return;
    const remembered = session[key(id)] === new URL(tab.url).origin;
    if (!remembered && !local.logoEverywhere) return;
    const [frame] = await chrome.scripting.executeScript({target:{tabId:id}, files:['english.js','i18n.js','theme.js','dock.js']});
    // Pin to the document we actually injected. A navigation may race this call.
    if (!frame?.documentId) return;
    if (!remembered && !(await chrome.storage.local.get('logoEverywhere')).logoEverywhere) return;
    await chrome.scripting.executeScript({target:{tabId:id,documentIds:[frame.documentId]},
      func:(hex, origin, corner, theme, language) => {
        if (location.origin !== origin) return;
        globalThis.YogiI18n?.set(language);
        globalThis.YogiDock.offer(hex, corner, theme);
      },
      args:[local.color || '#8062E8', new URL(tab.url).origin, local.logoCorner || 'bottom-right', local.theme || 'system', local.language || 'auto']});
  }
  const check = id => { void offer(id).catch(() => {}); };
  chrome.tabs.onUpdated.addListener((id, change) => { if (change.status === 'complete') check(id); });
  chrome.tabs.onActivated.addListener(({tabId}) => check(tabId));
  chrome.tabs.onRemoved.addListener(id => { void chrome.storage.session.remove(key(id)); });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !(changes.logoEverywhere || changes.color || changes.logoCorner || changes.theme || changes.language)) return;
    void chrome.tabs.query({}).then(tabs => Promise.allSettled(tabs.map(async tab => {
      if (changes.logoEverywhere && !changes.logoEverywhere.newValue &&
          (!tab.url || (await chrome.storage.session.get(key(tab.id)))[key(tab.id)] !== new URL(tab.url).origin)) {
        await chrome.tabs.sendMessage(tab.id, {type:'clearStandby'});
      } else {
        if (changes.language)
          await chrome.tabs.sendMessage(tab.id, {type:'standbyLanguage',language:changes.language.newValue || 'auto'}).catch(() => {});
        if (changes.theme)
          await chrome.tabs.sendMessage(tab.id, {type:'standbyTheme', theme:changes.theme.newValue || 'system'}).catch(() => {});
        if (changes.logoCorner)
          await chrome.tabs.sendMessage(tab.id, {type:'logoCorner', corner:changes.logoCorner.newValue || 'bottom-right'}).catch(() => {});
        if (changes.color)
          await chrome.tabs.sendMessage(tab.id, {type:'standbyColor', color:changes.color.newValue});
        else if (changes.logoEverywhere && tab.active) check(tab.id);
      }
    }))).catch(() => {});
  });
  chrome.permissions.onRemoved.addListener(async ({origins}) => {
    if (!origins?.length) return;
    const {logoEverywhere} = await chrome.storage.local.get('logoEverywhere');
    if (logoEverywhere && !await chrome.permissions.contains({origins:['http://*/*','https://*/*']}))
      await chrome.storage.local.set({logoEverywhere:false, logoGrantedAccess:false});
  });
})();

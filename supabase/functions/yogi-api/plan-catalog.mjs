const paid = ['pro','max'];
const positive = n => Number.isSafeInteger(n) && n > 0 && n <= 2147483647;
const originAllowed = url => url.protocol==='https:' && /^(?:[a-z0-9-]+\.)*groble\.im$/.test(url.hostname) &&
  !url.port && !url.username && !url.password && !url.hash;

export function planCatalog(env, legacyOffers, modelReady) {
  const sales = [], trials = [];
  function add(raw) {
    if (!paid.includes(raw?.tier) || ![1,12].includes(raw.months) || !positive(raw.amount) ||
        !positive(raw.monthlyBudget) || raw.monthlyBudget>raw.amount ||
        typeof raw.productId!=='string' || !raw.productId.trim() || raw.productId.length>200) return false;
    let url;
    try { url=new URL(raw.url); } catch { return false; }
    if (!originAllowed(url) || sales.some(s=>(s.tier===raw.tier && s.months===raw.months) || s.productId===raw.productId ||
        (s.url.origin===url.origin && s.url.pathname.replace(/\/+$/,'')===url.pathname.replace(/\/+$/,'')))) return false;
    sales.push({tier:raw.tier,months:raw.months,amount:raw.amount,monthlyBudget:raw.monthlyBudget,productId:raw.productId,url});
    return true;
  }
  let settings;
  try { settings=JSON.parse(env('YOGI_AGENT_OFFERS') || '{}'); } catch { return {sales:[],trials:[]}; }
  const custom = modelReady && env('GROBLE_WEBHOOK_SECRET') && Array.isArray(settings?.sales) ? settings.sales : [];
  for (const sale of legacyOffers) {
    if (!custom.some(o=>o?.tier===sale.tier && o?.months===sale.months)) add(sale);
  }
  if (custom.length) {
    // Omit ambiguous catalogues in their entirety; an existing quote must never identify another product.
    if (custom.some(row=>!add(row))) sales.length=0;
  }
  if (modelReady && Array.isArray(settings?.trials)) {
    for (const t of settings.trials) {
      if (!paid.includes(t?.tier) || !positive(t.days) || !positive(t.tasks) || trials.some(x=>x.tier===t.tier)) continue;
      trials.push({tier:t.tier,days:t.days,tasks:t.tasks});
    }
  }
  return {sales,trials};
}

export const publicSale = ({tier,months,amount,monthlyBudget}) => ({tier,months,amount,monthlyBudget});

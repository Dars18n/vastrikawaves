/* Loads the saree catalogue from Supabase (table "catalog") before the rest of the page runs.
 *
 * Page scripts that need the catalogue are written as  <script type="vw/after-catalog" data-src="...">
 * and are started here, in order, once the sarees are known. Order of preference:
 *   1. a copy saved in this browser less than FRESH_MS ago   (instant; refreshed in the background)
 *   2. a fresh read from Supabase                            (waits at most TIMEOUT_MS)
 *   3. an older saved copy, then the built-in list in data/products.js   (site still works offline)
 * Only the public publishable key is used here. It can only READ sarees that are switched on (row-level security).
 */
(function () {
  'use strict';
  const CFG = (window.VW_SUPABASE = window.VW_SUPABASE || {
    url: 'https://qrluyaittantksuostiz.supabase.co',
    key: 'sb_publishable_1m8aTsvji2dbqsoEKHjPpw_qm10A9HT',
  });
  const CACHE_KEY = 'vw-db-catalog';
  const FRESH_MS = 5 * 60 * 1000;
  const TIMEOUT_MS = 3500;
  const COLUMNS = 'id,sku,name,subtitle,description,weave,fabric,fabric_master,fabric_sub,colour,colour_label,occasion,occasions,wear,state,craft,price,discount,badge,features,image,images,length,care,stock,made_by,contrast_border,photo,gallery,sold_out,active';

  // Database row (snake_case) -> the saree object the storefront already understands (camelCase).
  const toSaree = r => {
    const s = {
      id: r.id, sku: r.sku || r.id, name: r.name, subtitle: r.subtitle || '', description: r.description || '',
      weave: r.weave, fabric: r.fabric, fabricMaster: r.fabric_master, fabricSub: r.fabric_sub,
      colour: r.colour, colourLabel: r.colour_label || r.colour, occasion: r.occasion,
      occasions: r.occasions || [], wear: r.wear || [], state: r.state, craft: r.craft,
      price: r.price, discount: r.discount || 0, badge: r.badge, features: r.features || [],
      image: r.image || (r.images && r.images[0]) || '', length: r.length, care: r.care,
      stock: r.stock, madeBy: r.made_by, contrastBorder: r.contrast_border, photo: !!r.photo,
      gallery: r.gallery || 0, active: r.active !== false,
    };
    if (r.images && r.images.length) s.images = r.images;
    if (r.sold_out) s.soldOut = true;
    return s;
  };

  const readCache = () => { try { return JSON.parse(localStorage.getItem(CACHE_KEY)); } catch { return null; } };
  const writeCache = rows => { try { localStorage.setItem(CACHE_KEY, JSON.stringify({ t: Date.now(), rows })); } catch { /* storage full or blocked */ } };

  const fetchRows = () => {
    const ctrl = 'AbortController' in window ? new AbortController() : null;
    const timer = ctrl && setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    const url = `${CFG.url}/rest/v1/catalog?select=${COLUMNS}&order=sort_order.asc,created_at.asc`;
    return fetch(url, { headers: { apikey: CFG.key }, signal: ctrl && ctrl.signal })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))))
      .then(rows => { if (!Array.isArray(rows) || !rows.length) throw new Error('empty catalogue'); return rows; })
      .finally(() => timer && clearTimeout(timer));
  };

  const use = (rows, source) => {
    if (rows && rows.length) {
      const sheetPrices = new Map((window.SAREES || []).filter(s => s && s.id && s.price != null).map(s => [s.id, s.price]));
      const sheetNoBlouse = new Map((window.SAREES || []).filter(s => s && s.id && /without blouse/i.test(s.length || '')).map(s => [s.id, s]));
      const sheetOccasions = new Map((window.SAREES || []).filter(s => s && s.id && Array.isArray(s.occasions) && s.occasions.length).map(s => [s.id, s.occasions]));
      const sheetWithBlouse = new Map((window.SAREES || []).filter(s => s && s.id && (s.features || []).some(feature => /with blouse piece/i.test(feature))).map(s => [s.id, s]));
      const sheet = (window.SAREES || []).filter(s => s && s.id && !s.sample);
      const sheetImages = new Map(sheet.filter(s => Array.isArray(s.images) && s.images.length).map(s => [s.id, s.images]));
      const inDb = new Set(rows.map(r => r.id));
      // Sarees that are live in the sheet (with photos) but not in the database yet are shown from the sheet.
      const sheetOnly = sheet.filter(s => !inDb.has(s.id) && s.active !== false && s.stock > 0 && sheetImages.has(s.id));
      window.SAREES = rows.map(row => {
        const saree = toSaree(row);
        // Photo order is set in the sheet's photo list (saree-images/<n>/order.txt): front, back, then details.
        if (sheetImages.has(saree.id)) { saree.images = sheetImages.get(saree.id); saree.image = saree.images[0]; }
        if (sheetPrices.has(saree.id)) saree.price = sheetPrices.get(saree.id);
        // The sheet knows which sarees come without a blouse piece; don't let an older database row say "with".
        const noBlouse = sheetNoBlouse.get(saree.id);
        if (noBlouse) { saree.length = noBlouse.length; saree.features = noBlouse.features; }
        // Collections come from the sheet too, so a database row can't add a saree to extra collections.
        if (sheetOccasions.has(saree.id)) { saree.occasions = sheetOccasions.get(saree.id); saree.occasion = saree.occasions[0]; }
        const sheetBlouse = sheetWithBlouse.get(saree.id);
        if (sheetBlouse) {
          saree.length = sheetBlouse.length;
          saree.features = sheetBlouse.features;
        }
        return saree;
      }).concat(sheetOnly);
      window.VW_CATALOG_SOURCE = source;       // 'supabase' | 'cache' | 'cache-old'; stays 'static' otherwise
    }
  };

  let started = false;
  const startPage = () => {
    if (started) return; started = true;
    document.querySelectorAll('script[type="vw/after-catalog"]').forEach(old => {
      const s = document.createElement('script');
      s.src = old.dataset.src;
      s.async = false;                          // run in document order, like the original defer tags
      old.replaceWith(s);
    });
  };

  window.VW_CATALOG_SOURCE = 'static';
  const cached = readCache();
  if (cached && Array.isArray(cached.rows) && Date.now() - cached.t < FRESH_MS) {
    use(cached.rows, 'cache');
    startPage();
    fetchRows().then(writeCache).catch(() => { /* keep the saved copy */ });
    return;
  }
  fetchRows()
    .then(rows => { writeCache(rows); use(rows, 'supabase'); })
    .catch(err => {
      console.warn('[catalog] Supabase unavailable, using saved/built-in list:', err.message);
      if (cached && Array.isArray(cached.rows)) use(cached.rows, 'cache-old');
    })
    .finally(startPage);
})();

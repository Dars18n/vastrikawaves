/* Optional supabase-js client (window.sb) for pages that need more than reading the catalogue.
 * Load the supabase-js library before this file. The URL and publishable key are set once in
 * assets/js/data/catalog-db.js (window.VW_SUPABASE). Never put the service_role key in website code. */
(function () {
  const cfg = window.VW_SUPABASE || {
    url: 'https://qrluyaittantksuostiz.supabase.co',
    key: 'sb_publishable_1m8aTsvji2dbqsoEKHjPpw_qm10A9HT',
  };
  if (window.supabase && window.supabase.createClient) window.sb = window.supabase.createClient(cfg.url, cfg.key);
})();

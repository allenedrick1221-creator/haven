// HAVEN Real Estate - Supabase configuration
window.HAVEN_SUPABASE_CONFIG = {
  url: "https://ncthuxfzrzodbffrtwsz.supabase.co",
  anonKey: "sb_publishable_wdVj0jZEEaSqnp9oJWK-Yg_aFKLgpoC",
};

window._havenSupabaseClient = null;
window.getHavenSupabaseClient = function () {
  if (window._havenSupabaseClient) return window._havenSupabaseClient;
  const cfg = window.HAVEN_SUPABASE_CONFIG;
  if (!cfg || !cfg.url || !cfg.anonKey || !window.supabase) {
    return null;
  }
  window._havenSupabaseClient = window.supabase.createClient(cfg.url, cfg.anonKey);
  return window._havenSupabaseClient;
};

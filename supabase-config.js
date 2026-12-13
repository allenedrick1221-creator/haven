// HAVEN Real Estate - Supabase configuration
// Keep this isolated from other projects (CDIRMS / MotoGearHub).
// Fill in your dedicated HAVEN Supabase project URL and anon/publishable key when ready.
window.HAVEN_SUPABASE_CONFIG = {
  url: "https://xnswhokzgqwsabjleiaa.supabase.co",
  anonKey: "sb_publishable_wdVj0jZEEaSqnp9oJWK-Yg_aFKLgpoC",
};

window.getHavenSupabaseClient = function () {
  const cfg = window.HAVEN_SUPABASE_CONFIG;
  if (!cfg || !cfg.url || !cfg.anonKey || !window.supabase) {
    return null;
  }
  return window.supabase.createClient(cfg.url, cfg.anonKey);
};

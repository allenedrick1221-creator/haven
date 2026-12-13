// HAVEN Real Estate - Supabase configuration
// Keep this isolated from other projects (CDIRMS / MotoGearHub).
// Fill in your dedicated HAVEN Supabase project URL and anon/publishable key when ready.
window.HAVEN_SUPABASE_CONFIG = {
  url: "",
  anonKey: "",
};

window.getHavenSupabaseClient = function () {
  const cfg = window.HAVEN_SUPABASE_CONFIG;
  if (!cfg || !cfg.url || !cfg.anonKey || !window.supabase) {
    return null;
  }
  return window.supabase.createClient(cfg.url, cfg.anonKey);
};

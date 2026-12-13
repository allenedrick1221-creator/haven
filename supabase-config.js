// HAVEN Real Estate - Supabase configuration
// Keep this isolated from other projects (CDIRMS / MotoGearHub).
window.HAVEN_SUPABASE_CONFIG = {
  url: "https://xnswhokzgqwsabjleiaa.supabase.co",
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

window.syncHavenRecord = async function (table, payload) {
  const client = window.getHavenSupabaseClient();
  if (!client) return { synced: false, reason: "no_client" };
  try {
    const { data, error } = await client.from(table).insert([payload]).select();
    if (error) return { synced: false, reason: error.message };
    return { synced: true, data };
  } catch (err) {
    return { synced: false, reason: err?.message || "network_error" };
  }
};

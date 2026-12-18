/** True when this build has Supabase settings. Kept separate so screens can check it without loading the Supabase library. */
export const syncConfigured = !!(import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY);

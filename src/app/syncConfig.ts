/**
 * Cloud backup (Supabase). Fill both values from the Supabase dashboard
 * (Project Settings → API) after running supabase/migrations on the project.
 * The anon key is meant to ship inside apps; the tables are only reachable
 * through the sync_* functions. Leave either empty to keep the app offline-only.
 */
export const SUPABASE_URL: string = '';
export const SUPABASE_ANON_KEY: string = '';

export const isSyncConfigured = SUPABASE_URL !== '' && SUPABASE_ANON_KEY !== '';

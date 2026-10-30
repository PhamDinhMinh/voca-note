/**
 * Cloud backup (Supabase). Fill both values from the Supabase dashboard
 * (Project Settings → API) after applying supabase/migrations to the project
 * and enabling anonymous sign-ins. Either the publishable key
 * (sb_publishable_…) or the legacy anon key works; both are meant to ship
 * inside apps, and row-level security limits every signed-in install to its
 * own rows. Never put a secret or service_role key here. Leave either value
 * empty to keep the app offline-only.
 */
export const SUPABASE_URL: string = 'https://qrqapfatvzllgsmtljua.supabase.co';
export const SUPABASE_ANON_KEY: string = 'sb_publishable_Z-fhOtjQLiIrlsxkiQI-yg_d40QdJDo';

export const isSyncConfigured = SUPABASE_URL !== '' && SUPABASE_ANON_KEY !== '';

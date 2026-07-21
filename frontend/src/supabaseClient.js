import { createClient } from '@supabase/supabase-js';

const supabaseUrl  = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnon = import.meta.env.VITE_SUPABASE_ANON_KEY;

// Log a warning instead of throwing — lets the app render an error state
// instead of a blank black screen
if (!supabaseUrl || !supabaseAnon) {
  console.error(
    '[UrbanScan] Missing Supabase env vars.\n' +
    'Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your deployment dashboard.\n' +
    'Supabase URL:', supabaseUrl,
    '\nSupabase Key:', supabaseAnon ? '(set)' : '(MISSING)'
  );
}

// Use placeholder values so createClient doesn't crash the module
// Auth will fail gracefully in the UI instead of throwing at import time
export const supabase = createClient(
  supabaseUrl  || 'https://placeholder.supabase.co',
  supabaseAnon || 'placeholder-anon-key'
);

export const supabaseConfigured = !!(supabaseUrl && supabaseAnon);

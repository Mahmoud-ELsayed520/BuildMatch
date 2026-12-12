import { createClient } from '@supabase/supabase-js';
import { getSupabaseConfig } from './config';

export { getSupabaseConfig } from './config';

const { url, key } = getSupabaseConfig(import.meta.env);

export const supabase = createClient(url, key, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim() ?? '';
const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ?? '';

export const config = {
  appName: 'LinkGarden',
  supabaseUrl,
  supabasePublishableKey,
  baseUrl: import.meta.env.BASE_URL,
};

export const hasSupabaseConfig = Boolean(supabaseUrl && supabasePublishableKey);

export const configError = !supabaseUrl
  ? 'Missing VITE_SUPABASE_URL. Create .env.local from .env.example and add your Supabase project URL.'
  : !supabasePublishableKey
    ? 'Missing VITE_SUPABASE_PUBLISHABLE_KEY. Add your Supabase publishable key to .env.local.'
    : '';

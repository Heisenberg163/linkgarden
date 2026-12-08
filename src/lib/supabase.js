    import { createClient } from '@supabase/supabase-js';
    import { config, hasSupabaseConfig } from './config.js';

    // The publishable key is designed for broswer use. Database access is protected
    // by RLS. Never replace this with a service_role or secret key.
    export const supabase = hasSupabaseConfig
        ? createClient(config.supabaseUrl, config.supabasePublishKey, {
            auth: {
                autoRefreshToken: true,
                persistSession: true,
                detectSessionInUrl: true,
            },
            realtime: {
                params: {
                    eventsPerSecond: 10,
                },
            },
        })
    : null;
import { supabase } from '../lib/supabase.js';

const TABLES = ['bookmarks', 'folders', 'tags', 'bookmark_tags'];
const CHANGE_TYPES = ['INSERT', 'UPDATE'];

export function subscribeToLibrary(userId, onChange, onStatus) {
  if (!supabase) throw new Error('Supabase is not configured.');

  const channel = supabase.channel(`linkgarden-library-${userId}`);
  let disposed = false;

  for (const table of TABLES) {
    for (const event of CHANGE_TYPES) {
      channel.on(
        'postgres_changes',
        {
          event,
          schema: 'public',
          table,
          filter: `user_id=eq.${userId}`,
        },
        () => onChange({ table, event }),
      );
    }
  }

  channel.subscribe((status, error) => {
    // removeChannel() may emit CLOSED; suppress that intentional shutdown so
    // the app does not schedule a reconnect while switching accounts/tabs.
    if (disposed && status === 'CLOSED') return;
    onStatus(status, error ?? null);
  });

  return async () => {
    disposed = true;
    await supabase.removeChannel(channel);
  };
}

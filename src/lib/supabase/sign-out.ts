import type { SupabaseClient } from '@supabase/supabase-js';

const SESSION = /^sb-.+-auth-token/;
function removeSession() {
  for (const name of document.cookie.split(';').map((c) => c.split('=')[0].trim())) if (SESSION.test(name)) document.cookie = `${name}=; path=/; max-age=0`;
}

/**
 * Signs out on this device, also without a signal. Supabase first asks its server to end the session, for half a minute if
 * need be, and when it gets no answer it keeps the session. Whoever holds the phone next would then be signed in.
 */
export async function endSession(client: SupabaseClient, scope: 'local' | 'global' = 'global'): Promise<void> {
  void client.auth.stopAutoRefresh();
  const asked = () => Promise.race([client.auth.signOut({ scope }).then(({ error }) => !error, () => false), new Promise<false>((done) => setTimeout(done, 6000, false))]);
  if (navigator.onLine && (await asked())) return;
  removeSession();
  // An attempt to renew the session that is still under way would store it again: remove it once more when this page goes.
  window.addEventListener('pagehide', removeSession);
}

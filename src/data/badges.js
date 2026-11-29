// Badges (supabase/migrations/20261129150000_badges.sql): earned
// automatically from what PaceLedger records. A person's shelf: what they've
// earned and, for yourself, how close you are to the rest.
import { supabase } from '../supabaseClient.js';

const missing = error => !!error && (error.code === '42P01' || error.code === 'PGRST202' || error.code === '42883' || /does not exist|could not find/i.test(error.message || ''));

// { earned: [{ badge, ref, name, detail, earned_at }], progress: {…} | null },
// or null when it can't load (or before the database update is in).
export async function fetchBadgeShelf(userId = null) {
  const { data, error } = await supabase.rpc('badge_shelf', userId ? { p_user: userId } : {});
  if (error) { if (!missing(error)) console.error(error); return null; }
  return data || null;
}

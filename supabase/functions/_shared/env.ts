// A setting (secret) from Supabase -> Edge Functions -> Secrets, or the
// fallback. Safe to call outside Deno (the tests run these files in Node).
export const env = (k: string, d = ''): string => {
  try { return (typeof Deno !== 'undefined' ? Deno.env.get(k) : undefined) ?? d; } catch { return d; }
};

export const SUPABASE_URL = env('SUPABASE_URL');
export const SERVICE_ROLE_KEY = env('SUPABASE_SERVICE_ROLE_KEY');
export const ANON_KEY = env('SUPABASE_ANON_KEY');
// The site the emails link to.
export const APP_URL = env('APP_URL', 'https://big-pace-ledger.com').replace(/\/+$/, '');

// A solar system's own web address (solar_systems.app_url; Fides:
// https://portal.fidesinsurancegroup.com) for links in emails to or about
// its people; APP_URL when it has none. Only a bare https:// address.
export const siteUrl = (appUrl?: string | null): string =>
  (typeof appUrl === 'string' && /^https:\/\/[a-z0-9.-]+$/i.test(appUrl) ? appUrl : APP_URL);
// deno-lint-ignore no-explicit-any
export async function siteUrlForSystem(admin: any, systemId?: string | null): Promise<string> {
  if (!systemId) return APP_URL;
  const { data } = await admin.from('solar_systems').select('app_url').eq('id', systemId).maybeSingle();
  return siteUrl(data && data.app_url);
}

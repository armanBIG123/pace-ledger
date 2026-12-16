// website-application: where fidesinsurancegroup.com's "Join Fides" form
// sends an application. It lands on the Recruits board of the agent whose
// link it came through (?ref=CODE) and their uplines, or Fides's Super
// Managers when there's no code.
//
//   POST https://<project>.supabase.co/functions/v1/website-application
//   Content-Type: application/json   (no sign-in)
//   { "first_name", "last_name", "email", "phone", "state", "license_status",
//     "interest", "message", "consent", "ref", "utm_source", "utm_medium",
//     "utm_campaign", "landing_page", "page" }
//
// Answers { "ok": true } or { "ok": false, "error": "..." }.
// The database (pl_website_application) checks every field and turns away
// more than 5 an hour from one sender. The sender is the IP address, kept
// only as a salted hash. "website" is a hidden honeypot field: a bot that
// fills it in gets { ok: true } and nothing is saved.
//
// Deploy with "Verify JWT" turned OFF (supabase/config.toml): the public
// website calls it. Merging to main deploys it.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { SERVICE_ROLE_KEY, SUPABASE_URL, env } from '../_shared/env.ts';
import { json, preflight } from '../_shared/http.ts';

const MAX_BYTES = 16 * 1024;
const ERRORS: Record<string, number> = { bad_name: 400, bad_contact: 400, bad_email: 400, bad_phone: 400, bad_message: 400, bad_consent: 400, too_many: 429 };

export async function senderHash(req: Request): Promise<string | null> {
  const ip = (req.headers.get('cf-connecting-ip') || req.headers.get('x-forwarded-for') || '').split(',')[0].trim();
  if (!ip) return null;
  const salt = env('APPLY_SALT', SERVICE_ROLE_KEY.slice(-16) || 'pl');
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + '|' + ip));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 40);
}

export async function handle(req: Request): Promise<Response> {
  const pre = preflight(req);
  if (pre) return pre;
  if (req.method === 'GET') return json({ ok: true, service: 'Fides website applications', how: 'POST JSON' });
  if (req.method !== 'POST') return json({ ok: false, error: 'method_not_allowed' }, 405);
  if (Number(req.headers.get('content-length') || '0') > MAX_BYTES) return json({ ok: false, error: 'too_large' }, 413);
  let text = '';
  try { text = await req.text(); } catch { return json({ ok: false, error: 'unreadable_body' }, 400); }
  if (text.length > MAX_BYTES) return json({ ok: false, error: 'too_large' }, 413);
  let body: any;
  try { body = JSON.parse(text); } catch { return json({ ok: false, error: 'invalid_json' }, 400); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ ok: false, error: 'expected_an_object' }, 400);
  if (typeof body.website === 'string' && body.website.trim()) return json({ ok: true });
  for (const k of Object.keys(body)) {
    const v = body[k];
    if (v !== null && typeof v === 'object') return json({ ok: false, error: 'bad_field', field: k }, 400);
  }
  delete body.cf_turnstile_response;

  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) return json({ ok: false, error: 'not_configured' }, 500);
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const { data, error } = await admin.rpc('pl_website_application', { p: body, p_sender: await senderHash(req) });
  if (error) {
    console.error('website-application', error.message);
    return json({ ok: false, error: 'server_error' }, 500);
  }
  if (data && data.ok === false) return json(data, ERRORS[data.error] || 400);
  return json({ ok: true });
}

if (typeof Deno !== 'undefined') Deno.serve(handle);

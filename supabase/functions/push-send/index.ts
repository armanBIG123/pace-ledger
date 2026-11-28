// Edge Function: push-send
// Delivers the notifications PaceLedger queues (push_outbox, see
// supabase/migrations/20261128200000_push_notifications.sql) to people's
// iPhones, Android phones and browsers.
//
//   { action: 'send' }  called by the database as soon as something is
//                       queued, and every minute while anything waits
//                       (header x-push-token, from push_settings).
//   { action: 'key' }   the browser-push public key for the app (signed in;
//                       made the first time it's asked for).
//   { action: 'test' }  "Send a test" from Notifications settings: straight
//                       to the caller's own devices, with each one's result.
//
// Settings (Supabase -> Edge Functions -> Secrets):
//   APNS_KEY        the .p8 push key from Apple, pasted whole
//   APNS_KEY_ID     its Key ID
//   APNS_TEAM_ID    the Apple Developer Team ID
//   APNS_BUNDLE_ID  optional, default com.armanbig.paceledger
//   APNS_SANDBOX    optional, 1 for apps built from Xcode (not TestFlight / App Store)
//   FCM_SERVICE_ACCOUNT  the Firebase service account JSON, pasted whole
//   PUSH_CONTACT    optional, default mailto:agency@biginsurancenetwork.com
// Browsers need nothing: the key is made here and kept in push_settings.
// A phone whose platform isn't set up yet is skipped, not retried.
//
// Deploy: merging to main deploys it. Verify JWT stays off.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { SERVICE_ROLE_KEY, SUPABASE_URL, env } from '../_shared/env.ts';
import { json, preflight, NO_CACHE } from '../_shared/http.ts';
import { signedInUser } from '../_shared/auth.ts';
import { makeVapidKeys, sendApns, sendFcm, sendWebPush, type ApnsConfig, type Msg, type Result, type ServiceAccount, type Vapid } from './senders.ts';

const BATCH = 200;
const POOL = 16;

type Device = { id: string; user_id: string; platform: 'ios' | 'android' | 'web'; token: string; keys: { p256dh?: string; auth?: string } | null; label: string | null };
type Row = { id: number; user_id: string; kind: string; title: string; body: string; url: string; collapse: string | null };

const admin = () => createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });

function apnsConfig(): ApnsConfig | null {
  const key = env('APNS_KEY'), keyId = env('APNS_KEY_ID'), teamId = env('APNS_TEAM_ID');
  if (!key || !keyId || !teamId) return null;
  return { key, keyId, teamId, bundleId: env('APNS_BUNDLE_ID', 'com.armanbig.paceledger'), sandbox: env('APNS_SANDBOX') === '1' };
}
function fcmAccount(): ServiceAccount | null {
  try {
    const sa = JSON.parse(env('FCM_SERVICE_ACCOUNT') || 'null');
    return sa && sa.project_id && sa.client_email && sa.private_key ? sa : null;
  } catch { return null; }
}

// The browser-push key pair: kept in push_settings, made the first time.
// deno-lint-ignore no-explicit-any
async function vapid(db: any): Promise<Vapid> {
  const subject = env('PUSH_CONTACT', 'mailto:agency@biginsurancenetwork.com');
  const { data: s } = await db.from('push_settings').select('*').eq('id', true).maybeSingle();
  if (s && s.vapid_public && s.vapid_private) return { publicKey: s.vapid_public, privateJwk: s.vapid_private, subject };
  const made = await makeVapidKeys();
  // Only if nobody beat us to it; then use whatever is saved.
  await db.from('push_settings').update({ vapid_public: made.publicKey, vapid_private: made.privateJwk, updated_at: new Date().toISOString() })
    .eq('id', true).is('vapid_public', null);
  const { data: again } = await db.from('push_settings').select('*').eq('id', true).maybeSingle();
  return again && again.vapid_public ? { publicKey: again.vapid_public, privateJwk: again.vapid_private, subject } : { ...made, subject };
}

type Senders = { apns: ApnsConfig | null; fcm: ServiceAccount | null; web: () => Promise<Vapid> };
async function sendTo(d: Device, m: Msg, s: Senders): Promise<Result> {
  try {
    if (d.platform === 'ios') return s.apns ? await sendApns(s.apns, d.token, m) : { ok: false, skip: 'ios_not_set_up' };
    if (d.platform === 'android') return s.fcm ? await sendFcm(s.fcm, d.token, m) : { ok: false, skip: 'android_not_set_up' };
    if (!d.keys || !d.keys.p256dh || !d.keys.auth) return { ok: false, gone: true, error: 'web no_keys' };
    return await sendWebPush(await s.web(), { endpoint: d.token, p256dh: d.keys.p256dh, auth: d.keys.auth }, m);
  } catch (e) {
    return { ok: false, error: `${d.platform} ${String((e as Error).message || e).slice(0, 120)}` };
  }
}

// Run jobs a few at a time.
async function pool<T, R>(items: T[], fn: (x: T) => Promise<R>, n = POOL): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k]); }
  }));
  return out;
}

function senders(db: unknown): Senders {
  let v: Promise<Vapid> | null = null;
  return { apns: apnsConfig(), fcm: fcmAccount(), web: () => (v ||= vapid(db)) };
}

// One batch from the queue: send, then mark each one done, or leave it
// for a retry when every device failed for a reason that may pass.
// deno-lint-ignore no-explicit-any
async function sendBatch(db: any) {
  const { data: rows, error } = await db.rpc('push_claim', { p_limit: BATCH });
  if (error) throw new Error(error.message);
  const list = (rows || []) as Row[];
  if (!list.length) return { claimed: 0, sent: 0, retry: 0, dropped: 0 };
  const users = [...new Set(list.map(r => r.user_id))];
  const { data: devs } = await db.from('push_devices').select('*').in('user_id', users);
  const devices = (devs || []) as Device[];
  const s = senders(db);
  const jobs = list.flatMap(r => devices.filter(d => d.user_id === r.user_id).map(d => ({ r, d })));
  const results = await pool(jobs, ({ r, d }) => sendTo(d, { title: r.title, body: r.body, url: r.url, collapse: r.collapse }, s));
  const gone = new Set<string>();
  let sent = 0, retry = 0, dropped = 0;
  const now = new Date().toISOString();
  for (const r of list) {
    const mine = jobs.map((j, k) => ({ j, res: results[k] })).filter(x => x.j.r.id === r.id);
    mine.forEach(x => { if (x.res.gone) gone.add(x.j.d.id); });
    const errors = mine.map(x => x.res.error || x.res.skip).filter(Boolean).join('; ').slice(0, 500) || null;
    if (mine.some(x => x.res.ok)) {
      sent++;
      await db.from('push_outbox').update({ sent_at: now, error: errors }).eq('id', r.id);
    } else if (!mine.length || mine.every(x => x.res.gone || x.res.skip)) {
      // Nowhere it could go now (no devices left, or not set up): don't retry.
      dropped++;
      await db.from('push_outbox').update({ sent_at: now, error: errors || 'no_devices' }).eq('id', r.id);
    } else {
      retry++;
      await db.from('push_outbox').update({ error: errors }).eq('id', r.id);
    }
  }
  if (gone.size) await db.from('push_devices').delete().in('id', [...gone]);
  return { claimed: list.length, sent, retry, dropped, forgot: gone.size };
}

export async function handle(req: Request): Promise<Response> {
  const pre = preflight(req);
  if (pre) return pre;
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  let body: { action?: string } = {};
  try { body = await req.json(); } catch { /* empty is fine */ }
  const db = admin();
  const action = body.action || 'send';

  if (action === 'key' || action === 'test') {
    const user = await signedInUser(req);
    if (!user) return json({ error: 'not_signed_in' }, 401);
    if (action === 'key') return json({ publicKey: (await vapid(db)).publicKey });
    const { data: devs } = await db.from('push_devices').select('*').eq('user_id', user.id);
    const devices = (devs || []) as Device[];
    if (!devices.length) return json({ error: 'no_devices' }, 400);
    const s = senders(db);
    const m: Msg = { title: '🔔 PaceLedger', body: "Notifications are on. You'll hear about wins, high-fives and challenges here.", url: '/', collapse: 'test' };
    const results = await pool(devices, d => sendTo(d, m, s));
    const gone = devices.filter((_, k) => results[k].gone).map(d => d.id);
    if (gone.length) await db.from('push_devices').delete().in('id', gone);
    return json({ devices: devices.map((d, k) => ({ platform: d.platform, label: d.label, ok: results[k].ok, error: results[k].error || results[k].skip || null })) });
  }

  if (action !== 'send') return json({ error: 'unknown_action' }, 400);
  const { data: settings } = await db.from('push_settings').select('token').eq('id', true).maybeSingle();
  const given = req.headers.get('x-push-token') || '';
  if (!settings || !settings.token || given !== settings.token) return json({ error: 'forbidden' }, 403, NO_CACHE);
  const totals = { claimed: 0, sent: 0, retry: 0, dropped: 0, forgot: 0 };
  try {
    // A few batches per call; whatever's left goes in the next one.
    for (let i = 0; i < 5; i++) {
      const b = await sendBatch(db);
      for (const k of Object.keys(totals) as (keyof typeof totals)[]) totals[k] += (b as Record<string, number>)[k] || 0;
      if (b.claimed < BATCH) break;
    }
  } catch (e) {
    return json({ error: String((e as Error).message || e), ...totals }, 500, NO_CACHE);
  }
  return json(totals, 200, NO_CACHE);
}

if (typeof Deno !== 'undefined' && Deno.serve) Deno.serve(handle);

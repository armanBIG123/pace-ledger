// Edge Function: desk-import
// The Contracting desk's "Import agents": brings agents from a contracting
// spreadsheet onto the desk, including people who haven't signed up for
// PaceLedger yet.
//
// For each agent (matched by email, then NPN, within the solar system):
//   - Already on PaceLedger: their desk details are filled in.
//   - Not yet: an account is set up for them with their email (no password,
//     and no email is sent), reporting to their upline if that person is on
//     PaceLedger or in the same import, or to nobody. They show on the desk
//     right away. To get in, they use "Forgot password?" with that email,
//     or the desk's "Send sign-in link".
//   - No email: skipped (an account needs one), and listed so the office can
//     add it.
// Desk details (NPN, corporation, EIN, profile submitted, team note, and per
// carrier: status or writing number, level, %, contracted date, office
// status) are written through the desk's own database functions as the
// person importing, so the same checks apply as typing them in by hand.
//
// POST { systemId, agents: [{ name, email, npn, phone, upline, corp_name, ein,
//   submitted_on, note, carriers: [{ carrier, status, number, level, pct,
//   contracted_on, office_status }] }], dryRun? }
// → { results: [{ name, email, result: 'added' | 'updated' | 'skipped', reason?, warnings: [] }] }
//
// Only someone who can work that solar system's desk (pl_desk_ok). At most
// 50 agents a call. Verify JWT off: the sign-in is checked here.
// Deploy: merging to main deploys it.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { ANON_KEY, SERVICE_ROLE_KEY, SUPABASE_URL } from '../_shared/env.ts';
import { json, preflight } from '../_shared/http.ts';
import { bearer, signedInUser } from '../_shared/auth.ts';

type Carrier = { carrier?: string; status?: string; number?: string; level?: string; pct?: string | number; contracted_on?: string; office_status?: string };
type Agent = { name?: string; email?: string; npn?: string; phone?: string; upline?: string; corp_name?: string; ein?: string; submitted_on?: string; note?: string; carriers?: Carrier[] };
type Result = { name: string; email: string; result: 'added' | 'updated' | 'skipped'; reason?: string; warnings: string[]; id?: string };

const str = (v: unknown, max = 200) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim().slice(0, max) : '');
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const digits = (v: unknown) => str(v).replace(/\D/g, '');
const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
const SAY: [RegExp, string][] = [
  [/bad_carrier/, "isn't one of this solar system's carriers"], [/number_required/, 'appointed needs a writing number'], [/bad_npn/, 'NPN should be 4 to 10 digits'],
  [/bad_ein/, 'EIN should be 9 digits'], [/bad_corp/, 'corporation name should be 2 to 120 characters'], [/bad_pct/, '% should be 0 to 200'],
  [/bad_level/, 'level is too long'], [/bad_office_status/, 'office status is too long'], [/bad_contracted_on/, "contracted date can't be in the future"],
  [/note_too_long/, 'note is too long'],
];
const why = (e: { message?: string } | null) => { const m = (e && e.message) || ''; const hit = SAY.find(([re]) => re.test(m)); return hit ? hit[1] : m.slice(0, 120) || 'not saved'; };

Deno.serve(async (req: Request) => {
  const pre = preflight(req);
  if (pre) return pre;
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  const caller = await signedInUser(req);
  if (!caller) return json({ error: 'invalid_session' }, 401);

  let body: { systemId?: unknown; agents?: unknown; dryRun?: unknown } = {};
  try { body = await req.json(); } catch { /* checked below */ }
  const systemId = str(body.systemId, 60);
  const agents = Array.isArray(body.agents) ? (body.agents as Agent[]).slice(0, 50) : [];
  const dryRun = body.dryRun === true;
  if (!systemId || !agents.length) return json({ error: 'nothing_to_import' }, 400);

  // As the person importing: the desk's own checks apply.
  const me = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: `Bearer ${bearer(req)}` } }, auth: { persistSession: false } });
  const { data: ok } = await me.rpc('pl_desk_ok', { p_system: systemId });
  if (ok !== true) return json({ error: 'not_allowed' }, 403);
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });

  // Everyone already in the solar system, by email, NPN and name.
  const { data: people } = await admin.from('profiles').select('id, display_name, email, npn, solar_system_id').eq('solar_system_id', systemId);
  const byEmail = new Map<string, string>(), byNpn = new Map<string, string>(), byName = new Map<string, string>();
  for (const p of people || []) {
    if (p.email) byEmail.set(String(p.email).toLowerCase(), p.id);
    if (p.npn) byNpn.set(String(p.npn), p.id);
    if (p.display_name) byName.set(String(p.display_name).trim().toLowerCase(), p.id);
  }

  const results: Result[] = [];
  const uplineOf = new Map<string, string>(); // new or existing id → upline text, set after everyone exists
  for (const a of agents) {
    const name = str(a.name, 80).replace(/\s+/g, ' ');
    const email = str(a.email, 120).toLowerCase();
    const npn = digits(a.npn);
    const r: Result = { name: name || email || '(no name)', email, result: 'skipped', warnings: [] };
    results.push(r);
    if (!name) { r.reason = 'no name'; continue; }
    let id = (email && byEmail.get(email)) || (npn && byNpn.get(npn)) || '';
    if (!id && email && EMAIL.test(email)) {
      // On PaceLedger, but in another solar system?
      const { data: other } = await admin.from('profiles').select('id, solar_system_id').ilike('email', email).maybeSingle();
      if (other) { r.reason = 'has a PaceLedger account in another solar system'; continue; }
    }
    if (!id) {
      if (!email || !EMAIL.test(email)) { r.reason = 'needs an email to set up their account'; continue; }
      if (dryRun) { r.result = 'added'; continue; }
      // An account for them: a one-use invitation into this solar system,
      // reporting to nobody for now, used at once by creating their login.
      const token = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '');
      const { error: invErr } = await admin.from('recruit_invites').insert({
        token, upline_id: caller.id, created_by: caller.id, invitee_name: name, solar_system_id: systemId, invite_role: 'advisor',
        expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
      });
      if (invErr) { r.reason = "couldn't set up their account"; console.error(invErr); continue; }
      const { data: made, error: mkErr } = await admin.auth.admin.createUser({ email, email_confirm: true, user_metadata: { display_name: name, invite_token: token } });
      if (mkErr || !made || !made.user) { r.reason = /already/i.test(mkErr?.message || '') ? 'that email is already used by another account' : "couldn't set up their account"; console.error(mkErr); continue; }
      id = made.user.id;
      byEmail.set(email, id); if (npn) byNpn.set(npn, id); byName.set(name.toLowerCase(), id);
      r.result = 'added';
    } else {
      r.result = 'updated';
      if (dryRun) continue;
    }
    r.id = id;
    if (str(a.upline)) uplineOf.set(id, str(a.upline, 80));

    // Desk details, as the person importing.
    const changes: Record<string, string> = {};
    if (npn) changes.npn = npn;
    if (str(a.corp_name)) changes.corp_name = str(a.corp_name, 120);
    if (digits(a.ein).length === 9) changes.ein = digits(a.ein);
    else if (str(a.ein)) r.warnings.push('EIN should be 9 digits');
    if (isDate(str(a.submitted_on))) changes.profile_submitted_on = str(a.submitted_on);
    if (str(a.note)) changes.note = str(a.note, 2000);
    if (Object.keys(changes).length) {
      const { error } = await me.rpc('pl_desk_update', { p_user: id, p_changes: changes });
      if (error) r.warnings.push(why(error));
    }
    const phone = digits(a.phone);
    if (phone.length >= 10) {
      const { error } = await admin.from('person_contacts').upsert({ user_id: id, phone: phone.slice(-10), updated_at: new Date().toISOString(), updated_by: caller.id }, { onConflict: 'user_id' });
      if (error) r.warnings.push("phone wasn't saved");
    }
    for (const c of Array.isArray(a.carriers) ? a.carriers.slice(0, 30) : []) {
      const carrier = str(c.carrier, 60);
      if (!carrier) continue;
      const number = str(c.number, 40);
      const status = number ? 'appointed' : ['requested', 'pending', 'declined'].includes(str(c.status).toLowerCase()) ? str(c.status).toLowerCase() : '';
      if (status) {
        const { error } = await me.rpc('pl_desk_carrier', { p_user: id, p_carrier: carrier, p_status: status, p_number: number || null, p_note: null });
        if (error) { r.warnings.push(`${carrier}: ${why(error)}`); continue; }
      }
      const terms: Record<string, string> = {};
      if (str(c.level)) terms.level = str(c.level, 40);
      if (str(c.pct) && !Number.isNaN(Number(str(c.pct)))) terms.pct = str(c.pct);
      if (isDate(str(c.contracted_on))) terms.contracted_on = str(c.contracted_on);
      if (str(c.office_status)) terms.office_status = str(c.office_status, 80);
      if (Object.keys(terms).length) {
        const { error } = await me.rpc('pl_desk_terms', { p_user: id, p_carrier: carrier, p_terms: terms });
        if (error) r.warnings.push(`${carrier}: ${why(error)}`);
      }
    }
  }

  // Uplines, once everyone exists: someone already here or in this import,
  // in the same solar system. Anything else ("Elite", "Fides") stays nobody.
  if (!dryRun) {
    for (const [id, up] of uplineOf) {
      const upId = byEmail.get(up.toLowerCase()) || byName.get(up.trim().toLowerCase().replace(/\s+/g, ' '));
      if (!upId || upId === id) continue;
      const { data: cur } = await admin.from('profiles').select('manager_id').eq('id', id).maybeSingle();
      if (cur && cur.manager_id) continue; // keep an upline already set
      const { error } = await admin.from('profiles').update({ manager_id: upId }).eq('id', id).eq('solar_system_id', systemId);
      if (error) { const r = results.find(x => x.id === id); if (r) r.warnings.push(`couldn't set upline ${up}`); }
    }
  }
  for (const r of results) delete r.id;
  return json({ results });
});

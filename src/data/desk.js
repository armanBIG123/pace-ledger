// The Contracting desk (supabase/migrations/20261214170000_contracting_desk.sql):
// a solar system's agents, their licensing and where each carrier stands.
import { supabase } from '../supabaseClient.js';
import { isNativeApp, PUBLIC_SITE_URL } from '../native.js';

const missing = error => !!error && (error.code === 'PGRST202' || error.code === '42883' || error.code === '42P01' || /could not find|does not exist/i.test(error.message || ''));
const NEEDS_UPDATE = 'The Contracting desk needs the latest database update. Ask Claude to check the migrations ran.';
const SAY = [
  [/not_allowed/, "You don't have this solar system's Contracting desk."],
  [/bad_carrier/, "That carrier isn't one of this solar system's."],
  [/number_required/, 'Type the writing number to mark it appointed.'],
  [/bad_npn/, 'An NPN is 4 to 10 digits.'],
  [/note_too_long/, 'That note is too long.'],
  [/bad_ein/, 'An EIN is 9 digits, like 12-3456789.'],
  [/bad_corp/, 'A corporation name is 2 to 120 characters.'],
  [/bad_pct/, 'The % is a number from 0 to 200, like 90 or 102.5.'],
  [/bad_level/, 'A level is up to 40 characters.'],
  [/bad_office_status/, 'An office status is up to 80 characters.'],
  [/not_offered/, "Your solar system doesn't use this."],
  [/bad_surelc_link/, 'Paste the SureLC link that starts with https:// and is on surancebay.com.'],
  [/bad_aml_date/, "That AML date can't be in the future."],
  [/bad_contracted_on/, "That contracted date can't be in the future."],
  [/bad_months/, 'Months is a whole number from 0 to 60.'],
  [/to_level_required/, 'Type the level they want to move to.'],
  [/bad_requested_on/, "The day it was requested can't be in the future."],
  [/bad_decided_on/, "The day it was decided can't be before it was requested, or in the future."],
  [/bad_requested_by/, 'Who asked is up to 80 characters.'],
  [/bad_licensing_date/, "Check the dates: only the exam date can be in the future."],
  [/no_level_change/, 'That level change request is gone. Refresh and try again.'],
  [/no_carriers/, 'Pick at least one carrier.'],
];
const fail = error => {
  if (missing(error)) return { ok: false, error: NEEDS_UPDATE };
  const hit = SAY.find(([re]) => re.test(error.message || ''));
  if (!hit) console.error(error);
  return { ok: false, error: hit ? hit[1] : "Couldn't save. Check your connection and try again." };
};

// [{ id, name, email, role, joined, manager, manager_id, phone, npn, corp_name, ein,
//    carriers (their own carriers, or null for all), numbers, progress, requests,
//    terms: { carrier: { pct, level, office_status, contracted_on, at } },
//    level_changes: [{ id, carrier, requested_on, from_level, to_level, to_pct, requested_by, status, note, decided_on, at }],
//    note, note_at }]
export async function fetchDeskBoard(systemId) {
  const { data, error } = await supabase.rpc('pl_desk_board', { p_system: systemId });
  if (error) return { error: fail(error).error };
  return { rows: Array.isArray(data) ? data : [] };
}
// status: 'none' | 'requested' | 'pending' | 'declined' | 'appointed' (with number).
export async function setDeskCarrier(userId, carrier, status, number = null, note = null) {
  const { data, error } = await supabase.rpc('pl_desk_carrier', { p_user: userId, p_carrier: carrier, p_status: status, p_number: number, p_note: note });
  return error ? fail(error) : { ok: true, row: data };
}
// changes: any of { npn, profile_submitted_on, note, corp_name, ein,
// aml_completed_on, surelc_link } (20261219170000_surelc_links_aml.sql).
export async function updateDeskAgent(userId, changes) {
  const { data, error } = await supabase.rpc('pl_desk_update', { p_user: userId, p_changes: changes });
  return error ? fail(error) : { ok: true, row: data };
}
// One carrier's commission %, contract level, office-only status and
// contracted date for an agent (20261215180000_desk_agent_details.sql,
// 20261220170000_contract_dates_level_changes.sql). terms: any of { pct,
// level, office_status, contracted_on }; "" clears.
export async function setDeskTerms(userId, carrier, terms) {
  const { data, error } = await supabase.rpc('pl_desk_terms', { p_user: userId, p_carrier: carrier, p_terms: terms });
  return error ? fail(error) : { ok: true, row: data };
}
// Months each carrier wants an agent contracted before a level change:
// { carrier: months } (20261220170000_contract_dates_level_changes.sql).
export async function fetchDeskRules(systemId) {
  const { data, error } = await supabase.rpc('pl_desk_rules', { p_system: systemId });
  if (error) { if (!missing(error)) console.error(error); return {}; }
  return data && typeof data === 'object' ? data : {};
}
// months: 0 to 60, or null for the usual 6.
export async function setDeskRule(systemId, carrier, months) {
  const { data, error } = await supabase.rpc('pl_desk_set_rule', { p_system: systemId, p_carrier: carrier, p_months: months });
  return error ? fail(error) : { ok: true, rules: data };
}
// A level change request. New: { requested_on, from_level, to_level, to_pct,
// requested_by, status, note }. With id: changes to it, or { id, delete: true }.
export async function saveLevelChange(userId, carrier, change) {
  const { data, error } = await supabase.rpc('pl_desk_level_change', { p_user: userId, p_carrier: carrier, p_change: change });
  return error ? fail(error) : { ok: true, row: data };
}
// The desk marks a new agent's intake (what their leader asked for) seen.
export async function deskIntakeSeen(userId) {
  const { data, error } = await supabase.rpc('pl_desk_intake_seen', { p_user: userId });
  if (error) return fail(error);
  return { ok: true, row: data };
}
// My team's contracting (20261227170000_intake_team_contracting.sql):
// everyone under the signed-in leader (a Super Manager: their whole solar
// system), carrier by carrier. null before the database update.
export async function fetchTeamContracting() {
  const { data, error } = await supabase.rpc('pl_team_contracting');
  if (error) {
    if (/pl_team_contracting|function/i.test(error.message || '')) return { ok: true, rows: null };
    return fail(error);
  }
  return { ok: true, rows: data || [] };
}
// Which of their solar system's carriers an agent has
// (20261224170000_agent_carriers.sql): a list, or null for all of them.
// Only those show on the desk and on their Contracting tab. downline: the
// same for everyone under them. alsoSet: how many of those changed.
export async function setAgentCarriers(userId, carriers, downline = false) {
  const { data, error } = await supabase.rpc('pl_desk_set_carriers', { p_user: userId, p_carriers: carriers, p_downline: !!downline });
  if (error) return fail(error);
  const { also_set: alsoSet = 0, ...row } = data || {};
  return { ok: true, row, alsoSet };
}
// An agent's licensing dates (20261222170000_desk_licensing_dates.sql):
// any of { course_started_on, course_completed_on, exam_on, exam_passed_on }; "" clears.
export async function setDeskLicensing(userId, dates) {
  const { data, error } = await supabase.rpc('pl_desk_licensing', { p_user: userId, p_dates: dates });
  return error ? fail(error) : { ok: true, row: data };
}
// The signed-in agent's own corporation name and EIN: { corp_name, ein }.
export async function fetchMyBusiness(userId) {
  const { data, error } = await supabase.from('agent_business').select('corp_name, ein').eq('user_id', userId).maybeSingle();
  if (error) { if (!missing(error)) console.error(error); return { corp_name: null, ein: null }; }
  return { corp_name: (data && data.corp_name) || null, ein: (data && data.ein) || null };
}
export async function saveMyBusiness(changes) {
  const { data, error } = await supabase.rpc('pl_my_business', { p_changes: changes });
  return error ? fail(error) : { ok: true, business: data };
}
// "123456789" → "12-3456789" as it's typed; "12-3456789" → "••-•••6789".
export const formatEin = v => { const d = String(v || '').replace(/\D/g, '').slice(0, 9); return d.length > 2 ? `${d.slice(0, 2)}-${d.slice(2)}` : d; };
export const maskEin = v => (v ? `••-•••${String(v).slice(-4)}` : '');
// The signed-in agent's own carrier statuses (Contracting tab): { carrier: { status, note, at } }.
export async function fetchMyCarrierRequests(userId) {
  const { data, error } = await supabase.from('carrier_requests').select('carrier, status, note, updated_at').eq('user_id', userId);
  if (error) { if (!missing(error)) console.error(error); return {}; }
  return Object.fromEntries((data || []).map(r => [r.carrier, { status: r.status, note: r.note, at: r.updated_at }]));
}

// The SureLC link the signed-in agent opens SureLC with: their own leader's
// (the nearest upline the contracting team set one for), so they're coded to
// the right hierarchy. { url, from_name } or null.
export async function fetchMySureLcLink() {
  const { data, error } = await supabase.rpc('pl_my_surelc_link');
  if (error) { if (!missing(error)) console.error(error); return null; }
  return data && data.url ? data : null;
}

// Agents the desk set up who haven't signed in to PaceLedger yet:
// { userId: true } (20261223170000_desk_signins.sql).
export async function fetchNotSignedIn(systemId) {
  const { data, error } = await supabase.rpc('pl_desk_not_signed_in', { p_system: systemId });
  if (error) { if (!missing(error)) console.error(error); return {}; }
  return data && typeof data === 'object' ? data : {};
}
// Emails them a link to set their password and sign in (Supabase's
// password reset email).
export async function sendSignInLink(email) {
  const { error } = await supabase.auth.resetPasswordForEmail(String(email || '').trim().toLowerCase(), {
    redirectTo: isNativeApp() ? PUBLIC_SITE_URL : window.location.origin,
  });
  return error ? { ok: false, error: /rate|seconds/i.test(error.message || '') ? 'A link was just sent. Wait a minute before sending another.' : "Couldn't send the link. Try again." } : { ok: true };
}
// Import agents (lib/deskImport.js → supabase/functions/desk-import), 25 at
// a time. onProgress(done, total). → { results: [{ name, email, result, reason, warnings }] }
export async function importDeskAgents(systemId, agents, { dryRun = false, onProgress = () => {} } = {}) {
  const results = [];
  for (let i = 0; i < agents.length; i += 25) {
    const { data, error } = await supabase.functions.invoke('desk-import', { body: { systemId, agents: agents.slice(i, i + 25), dryRun } });
    if (error || !data || !Array.isArray(data.results)) {
      const left = agents.slice(i).map(a => ({ name: a.name, email: a.email, result: 'skipped', reason: error && /not_allowed|403/.test(String(error.message || error.context?.status)) ? "you don't have this solar system's desk" : "the import didn't reach the server; try again", warnings: [] }));
      return { results: [...results, ...left] };
    }
    results.push(...data.results);
    onProgress(Math.min(i + 25, agents.length), agents.length);
  }
  return { results };
}

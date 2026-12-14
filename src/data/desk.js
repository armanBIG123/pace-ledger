// The Contracting desk (supabase/migrations/20261214170000_contracting_desk.sql):
// a solar system's agents, their licensing and where each carrier stands.
import { supabase } from '../supabaseClient.js';

const missing = error => !!error && (error.code === 'PGRST202' || error.code === '42883' || error.code === '42P01' || /could not find|does not exist/i.test(error.message || ''));
const NEEDS_UPDATE = 'The Contracting desk needs the latest database update. Ask Claude to check the migrations ran.';
const SAY = [
  [/not_allowed/, "You don't have this solar system's Contracting desk."],
  [/bad_carrier/, "That carrier isn't one of this solar system's."],
  [/number_required/, 'Type the writing number to mark it appointed.'],
  [/bad_npn/, 'An NPN is 4 to 10 digits.'],
  [/note_too_long/, 'That note is too long.'],
];
const fail = error => {
  if (missing(error)) return { ok: false, error: NEEDS_UPDATE };
  const hit = SAY.find(([re]) => re.test(error.message || ''));
  if (!hit) console.error(error);
  return { ok: false, error: hit ? hit[1] : "Couldn't save. Check your connection and try again." };
};

// [{ id, name, email, role, joined, manager, phone, npn, numbers, progress, requests, note, note_at }]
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
// changes: any of { npn, profile_submitted_on, note }.
export async function updateDeskAgent(userId, changes) {
  const { data, error } = await supabase.rpc('pl_desk_update', { p_user: userId, p_changes: changes });
  return error ? fail(error) : { ok: true, row: data };
}
// The signed-in agent's own carrier statuses (Contracting tab): { carrier: { status, note, at } }.
export async function fetchMyCarrierRequests(userId) {
  const { data, error } = await supabase.from('carrier_requests').select('carrier, status, note, updated_at').eq('user_id', userId);
  if (error) { if (!missing(error)) console.error(error); return {}; }
  return Object.fromEntries((data || []).map(r => [r.carrier, { status: r.status, note: r.note, at: r.updated_at }]));
}

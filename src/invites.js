// ---------------------------------------------------------------------
// Invitation links — the only way to create a PaceLedger account.
// A link is single-use, expires after 30 days, and decides which team the
// new person joins (the person who made it is their direct upline).
// ---------------------------------------------------------------------
import { supabase } from './supabaseClient.js';
import { tidyName } from './lib/names.js';
import { publicBaseUrl } from './native.js';

// On the address of the solar system they'll join (systemId: a Super
// Manager invite for another solar system; otherwise the inviter's own).
export function buildInviteLink(token, systemId) {
  return `${publicBaseUrl(systemId)}?join=${token}`;
}

export function inviteState(inv) {
  if (!inv) return 'none';
  if (inv.used_at) return 'used';
  if (new Date(inv.expires_at).getTime() < Date.now()) return 'expired';
  return 'active';
}

// Most recent link I made for this recruit appointment (or null).
export async function fetchInviteForAppointment(appointmentId) {
  const { data, error } = await supabase
    .from('recruit_invites').select('*')
    .eq('appointment_id', appointmentId)
    .order('created_at', { ascending: false }).limit(1);
  if (error) { console.error(error); return null; }
  return data && data[0] ? data[0] : null;
}

// The newest link for one person on Clients: made for one of their
// appointments, or (made from their profile before they had one) by name.
export async function fetchInviteForPerson({ appointmentIds = [], name = '', createdBy = '' }) {
  const asks = [];
  if (appointmentIds.length) {
    asks.push(supabase.from('recruit_invites').select('*').in('appointment_id', appointmentIds)
      .order('created_at', { ascending: false }).limit(1));
  }
  const n = tidyName(name || '');
  if (n && createdBy) {
    asks.push(supabase.from('recruit_invites').select('*').eq('created_by', createdBy).is('appointment_id', null)
      .eq('invitee_name', n).order('created_at', { ascending: false }).limit(1));
  }
  const res = await Promise.all(asks);
  const rows = res.flatMap(r => { if (r.error) { console.error(r.error); return []; } return r.data || []; });
  return rows.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0] || null;
}

// Creates a new link that puts the person directly under `uplineId`.
// intakeCarriers / intakeNote (Fides): what the contracting team should know
// (20261227170000_intake_team_contracting.sql); it lands on the desk when
// they sign up.
export async function createInvite({ uplineId, createdBy, inviteeName, appointmentId, intakeCarriers = null, intakeNote = '' }) {
  // The database fills in the token, dates and status itself.
  const row = {
    upline_id: uplineId,
    created_by: createdBy,
    invitee_name: tidyName(inviteeName || '') || null,
    appointment_id: appointmentId || null,
  };
  const note = String(intakeNote || '').trim().slice(0, 500);
  const intake = { ...(Array.isArray(intakeCarriers) && intakeCarriers.length ? { intake_carriers: intakeCarriers } : {}), ...(note ? { intake_note: note } : {}) };
  let { data, error } = await supabase.from('recruit_invites').insert({ ...row, ...intake }).select().single();
  // Before the database update: the link without the intake.
  if (error && Object.keys(intake).length && (error.code === '42703' || error.code === 'PGRST204' || /intake_/.test(error.message || ''))) {
    ({ data, error } = await supabase.from('recruit_invites').insert(row).select().single());
  }
  if (error) { console.error(error); return { ok: false, error: error.message }; }
  return { ok: true, invite: data };
}

// What the sign-up page shows for a link: { valid, reason?, inviteeName,
// uplineName, aboveUpline[] }.
export async function fetchInvitePreview(token) {
  if (!token || token.length < 32) return { valid: false, reason: 'not_found' };
  const { data, error } = await supabase.rpc('get_signup_invite', { p_token: token });
  if (error || !data) return { valid: false, reason: 'error' };
  return data;
}

// Emails the sign-up link to `email` (see send-recruit-invite). Returns
// { sent: true, emailedTo, emailedAt } or { sent: false, error }.
export async function emailInvite(inviteId, email) {
  const { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData.session) return { sent: false, error: 'not_signed_in' };
  try {
    const res = await fetch(`${supabase.supabaseUrl}/functions/v1/send-recruit-invite`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sessionData.session.access_token}`,
        apikey: supabase.supabaseKey,
      },
      body: JSON.stringify({ inviteId, email }),
    });
    const json = await res.json().catch(() => ({}));
    return res.ok ? json : { sent: false, error: json.error || 'request_failed' };
  } catch {
    return { sent: false, error: 'request_failed' };
  }
}

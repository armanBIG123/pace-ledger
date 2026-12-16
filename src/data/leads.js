// Leads (supabase/migrations/20261217170000_leads.sql): loading, uploading,
// handing out and logging calls. Row Level Security decides who sees what:
// your own, the ones you uploaded, and your downline's.
import { supabase } from '../supabaseClient.js';
import { selectAll } from './paged.js';

const missing = error => !!error && (error.code === '42P01' || error.code === 'PGRST205' || /does not exist|could not find/i.test(error.message || ''));
export const LEADS_NEED_UPDATE = 'Leads need the latest database update. Ask Claude to check the migrations ran.';

export function rowToLead(r) {
  return {
    id: r.id, uploadedBy: r.uploaded_by, ownerId: r.owner_id || '', batchId: r.batch_id || '', batchName: r.batch_name || '',
    vendor: r.vendor || '', leadType: r.lead_type || '', cost: r.cost != null ? Number(r.cost) : null, leadDate: r.lead_date || '',
    firstName: r.first_name || '', lastName: r.last_name || '', phone: r.phone || '', email: r.email || '', state: r.state || '',
    city: r.city || '', zip: r.zip || '', dateOfBirth: r.date_of_birth || '', age: r.age != null ? Number(r.age) : null, extra: r.extra || '',
    status: r.status || 'new', attempts: Number(r.attempts) || 0, lastAttemptAt: r.last_attempt_at || null, callbackAt: r.callback_at || null,
    notes: r.notes || '', prospectId: r.prospect_id || '', assignedAt: r.assigned_at || null, createdAt: r.created_at,
  };
}

// Every lead you can see. { ok, leads } or { ok: false, missing } before
// the database update.
export async function fetchLeads() {
  const { data, error } = await selectAll(o => supabase.from('leads').select('*', o).order('created_at', { ascending: false }).order('id'));
  if (error) { if (!missing(error)) console.error(error); return { ok: false, missing: missing(error), leads: [] }; }
  return { ok: true, leads: (data || []).map(rowToLead) };
}

// Just how many new and due leads are yours (the Leads button on Clients).
export async function countMyOpenLeads(userId) {
  const { count, error } = await supabase.from('leads').select('id', { count: 'exact', head: true })
    .eq('owner_id', userId).in('status', ['new', 'callback']);
  if (error) return 0;
  return count || 0;
}

// Upload: leads from lib/leads.js rowsToLeads + dealOut, with the batch's
// vendor, type, cost per lead and name. In chunks of 500.
export async function insertLeads(userId, leads, { vendor, leadType, cost, batchName }) {
  const batchId = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : null;
  const rows = leads.map(l => ({
    uploaded_by: userId, owner_id: l.ownerId || null, status: 'new', batch_id: batchId, batch_name: batchName || null,
    vendor: vendor || null, lead_type: leadType || null, cost: cost === '' || cost == null ? null : Number(cost), lead_date: l.leadDate || null,
    first_name: l.firstName, last_name: l.lastName || '', phone: l.phone || null, email: l.email || null, state: l.state || null,
    city: l.city || null, zip: l.zip || null, date_of_birth: l.dateOfBirth || null, age: l.age, extra: l.extra || null,
  }));
  let saved = 0;
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await supabase.from('leads').insert(rows.slice(i, i + 500));
    if (error) return { ok: false, saved, error: missing(error) ? LEADS_NEED_UPDATE : error.message };
    saved += Math.min(500, rows.length - i);
  }
  return { ok: true, saved };
}

const toRow = ch => {
  const out = {};
  if ('status' in ch) out.status = ch.status;
  if ('attempts' in ch) out.attempts = ch.attempts;
  if ('lastAttemptAt' in ch) out.last_attempt_at = ch.lastAttemptAt;
  if ('callbackAt' in ch) out.callback_at = ch.callbackAt;
  if ('notes' in ch) out.notes = ch.notes || null;
  if ('prospectId' in ch) out.prospect_id = ch.prospectId || null;
  if ('ownerId' in ch) out.owner_id = ch.ownerId || null;
  return out;
};
export async function updateLead(id, changes) {
  const { data, error } = await supabase.from('leads').update(toRow(changes)).eq('id', id).select().single();
  if (error) return { ok: false, error: error.message };
  return { ok: true, lead: rowToLead(data) };
}
// Hand several leads to someone (or back to nobody: ownerId null).
export async function assignLeads(ids, ownerId) {
  if (!ids.length) return { ok: true };
  const { error } = await supabase.from('leads').update({ owner_id: ownerId || null }).in('id', ids);
  if (error) return { ok: false, error: /not_allowed/.test(error.message || '') ? 'You can only hand leads to yourself or someone on your team.' : error.message };
  return { ok: true };
}
export async function deleteLeads(ids) {
  const { error } = await supabase.from('leads').delete().in('id', ids);
  return error ? { ok: false, error: error.message } : { ok: true };
}

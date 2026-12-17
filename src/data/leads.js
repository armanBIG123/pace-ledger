// Leads (supabase/migrations/20261217170000_leads.sql): loading, uploading,
// handing out, logging calls and ordering. Row Level Security decides who
// sees what: your own and your downline's; the office (Super Managers,
// super admins) sees every lead in its solar system. Vendor and cost live
// only on uploads (lead_batches), which only the office can read.
import { supabase } from '../supabaseClient.js';
import { selectAll } from './paged.js';

const missing = error => !!error && (error.code === '42P01' || error.code === 'PGRST205' || /does not exist|could not find/i.test(error.message || ''));
export const LEADS_NEED_UPDATE = 'Leads need the latest database update. Ask Claude to check the migrations ran.';

// Leads are on for your solar system (Fides). Super admins: anywhere one is on.
export function leadsOn(user) {
  const systems = (user && user.solarSystems) || [];
  if (user && user.role === 'super_admin') return systems.some(s => s.leads === true);
  const home = systems.find(s => s.id === (user && user.solarSystemId));
  return !!(home && home.leads === true);
}
// The office for leads: uploads, the vendor and cost, every order.
export const isLeadsOffice = user => !!user && (user.role === 'super_admin' || user.role === 'super_manager');
// The solar system the office uploads into: their own, or for a super admin
// the first one with leads on.
export function leadsSystemFor(user) {
  const systems = (user && user.solarSystems) || [];
  const home = systems.find(s => s.id === (user && user.solarSystemId));
  if (home && home.leads === true) return home.id;
  const any = user && user.role === 'super_admin' ? systems.find(s => s.leads === true) : null;
  return any ? any.id : null;
}

export function rowToLead(r) {
  return {
    id: r.id, uploadedBy: r.uploaded_by, ownerId: r.owner_id || '', batchId: r.batch_id || '',
    leadType: r.lead_type || '', leadDate: r.lead_date || '',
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
// Orders still waiting on the office: the office's whole solar system, or
// an agent's own (Row Level Security decides which).
export async function countOpenOrders() {
  const { count, error } = await supabase.from('lead_orders').select('id', { count: 'exact', head: true }).eq('status', 'open');
  if (error) return 0;
  return count || 0;
}
export async function countMyOpenLeads(userId) {
  const { count, error } = await supabase.from('leads').select('id', { count: 'exact', head: true })
    .eq('owner_id', userId).in('status', ['new', 'callback']);
  if (error) return 0;
  return count || 0;
}

// The office's uploads, with vendor and cost: { batchId: { name, vendor, leadType, cost } }.
// Empty for anyone else (they can't read lead_batches).
export async function fetchBatches() {
  const { data, error } = await supabase.from('lead_batches').select('id, name, vendor, lead_type, cost, created_at');
  if (error) { if (!missing(error)) console.error(error); return {}; }
  return Object.fromEntries((data || []).map(b => [b.id, { name: b.name || '', vendor: b.vendor || '', leadType: b.lead_type || '', cost: b.cost != null ? Number(b.cost) : null }]));
}

// Upload (the office): one upload (lead_batches, with the vendor, type, cost
// per lead and file name), then its leads from lib/leads.js rowsToLeads +
// dealOut, in chunks of 500.
export async function insertLeads(userId, systemId, leads, { vendor, leadType, cost, batchName }) {
  if (!systemId) return { ok: false, saved: 0, error: "Leads aren't turned on for your solar system." };
  const { data: batch, error: bErr } = await supabase.from('lead_batches').insert({
    solar_system_id: systemId, uploaded_by: userId, name: batchName || null, vendor: vendor || null,
    lead_type: leadType || null, cost: cost === '' || cost == null ? null : Number(cost),
  }).select('id').single();
  if (bErr) return { ok: false, saved: 0, error: missing(bErr) ? LEADS_NEED_UPDATE : /row-level security|not_allowed/i.test(bErr.message || '') ? 'Only the office can upload leads.' : bErr.message };
  const rows = leads.map(l => ({
    uploaded_by: userId, owner_id: l.ownerId || null, status: 'new', batch_id: batch.id,
    lead_type: leadType || null, lead_date: l.leadDate || null,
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

// ---- Orders: an agent asks the office for leads. No prices. -----------------
const rowToOrder = r => ({
  id: r.id, userId: r.user_id, leadType: r.lead_type, states: r.states || [], quantity: Number(r.quantity) || 0, note: r.note || '',
  status: r.status || 'open', officeNote: r.office_note || '', handledAt: r.handled_at || null, createdAt: r.created_at,
});
// Yours, or for the office every order in its solar system, newest first.
export async function fetchOrders() {
  const { data, error } = await supabase.from('lead_orders').select('*').order('created_at', { ascending: false }).limit(300);
  if (error) { if (!missing(error)) console.error(error); return []; }
  return (data || []).map(rowToOrder);
}
export async function placeOrder(userId, { leadType, states, quantity, note }) {
  const { data, error } = await supabase.from('lead_orders').insert({
    user_id: userId, lead_type: leadType, states: states || [], quantity: Number(quantity), note: (note || '').trim() || null,
  }).select().single();
  if (error) return { ok: false, error: missing(error) ? LEADS_NEED_UPDATE : /row-level security/i.test(error.message || '') ? "Leads aren't turned on for your solar system." : "Couldn't send your order. Check your connection and try again." };
  return { ok: true, order: rowToOrder(data) };
}
// The agent cancels an open order; the office marks one filled or cancelled, with a note.
export async function updateOrder(id, { status, officeNote }) {
  const ch = {};
  if (status) ch.status = status;
  if (officeNote !== undefined) ch.office_note = (officeNote || '').trim() || null;
  const { error } = await supabase.from('lead_orders').update(ch).eq('id', id);
  return error ? { ok: false, error: /not_allowed/.test(error.message || '') ? "That order can't be changed now." : error.message } : { ok: true };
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

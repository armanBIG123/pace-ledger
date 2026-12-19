// Documents on each agent's card (20261226170000_agent_documents.sql):
// carrier contracts, welcome kits, screenshots, E&O and AML certificates,
// licenses. The contracting team adds them on the Contracting desk and
// chooses whether the agent can see each one; an agent adds their own
// from Contracting (always shared with them). Files live in the private
// agent-docs bucket at <agent's id>/<file>.
import { supabase } from '../supabaseClient.js';

export const DOC_BUCKET = 'agent-docs';
export const DOC_MAX_BYTES = 25 * 1024 * 1024;
export const DOC_KINDS = [
  ['contract', 'Contract'],
  ['welcome', 'Welcome kit'],
  ['certificate', 'Certificate (E&O, AML)'],
  ['license', 'License'],
  ['screenshot', 'Screenshot'],
  ['other', 'Other'],
];
export const docKindLabel = k => (DOC_KINDS.find(([v]) => v === k) || [null, 'Other'])[1];
// What the bucket takes (the browser's type, or the file's ending when the
// browser doesn't say).
const TYPES = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif', gif: 'image/gif',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', csv: 'text/csv',
};
export const DOC_ACCEPT = Object.keys(TYPES).map(x => `.${x}`).join(',');
export function docType(file) {
  const ext = String((file && file.name) || '').split('.').pop().toLowerCase();
  const byExt = TYPES[ext];
  if (file && file.type && Object.values(TYPES).includes(file.type)) return file.type;
  return byExt || null;
}
// A safe file name for the path (the shown name keeps the original).
export function safeFileName(name) {
  const clean = String(name || 'file').normalize('NFKD').replace(/[^\w.\- ]+/g, '').replace(/\s+/g, '-').replace(/-+/g, '-').slice(-80);
  return clean.replace(/^[-.]+/, '') || 'file';
}
// Why a file can't go up, or null.
export function docProblem(file) {
  if (!file) return 'Choose a file.';
  if (!docType(file)) return 'That kind of file can’t be added. Use a PDF, a picture, or a Word or Excel file.';
  if (file.size > DOC_MAX_BYTES) return 'That file is over 25 MB.';
  return null;
}

const fail = error => ({ ok: false, error: /row-level security|permission/i.test(error.message || '') ? 'You can’t do that for this agent.' : (error.message || 'Something went wrong. Try again.') });

// Newest first.
export async function fetchAgentDocs(userId) {
  const { data, error } = await supabase.from('agent_documents').select('*').eq('user_id', userId).order('created_at', { ascending: false });
  if (error) {
    // Before the database update.
    if (error.code === '42P01' || /agent_documents/.test(error.message || '')) return { ok: true, rows: [], missing: true };
    return fail(error);
  }
  return { ok: true, rows: data || [] };
}

// The row first (the bucket only takes a file that has one), then the file.
export async function uploadAgentDoc(userId, file, { kind = 'other', carrier = null, shared = false } = {}) {
  const problem = docProblem(file);
  if (problem) return { ok: false, error: problem };
  const path = `${userId}/${Date.now().toString(36)}-${safeFileName(file.name)}`;
  const type = docType(file);
  const { data, error } = await supabase.from('agent_documents').insert({
    user_id: userId, file_path: path, file_name: String(file.name || 'file').slice(0, 200), size_bytes: file.size || null,
    content_type: type, kind, carrier: carrier || null, shared: !!shared,
  }).select().single();
  if (error) return fail(error);
  const up = await supabase.storage.from(DOC_BUCKET).upload(path, file, { contentType: type, upsert: false });
  if (up.error) {
    await supabase.from('agent_documents').delete().eq('id', data.id);
    return { ok: false, error: /size|large/i.test(up.error.message || '') ? 'That file is over 25 MB.' : 'The file didn’t upload. Try again.' };
  }
  return { ok: true, row: data };
}

// Opens it in a new tab (a link that works for 2 minutes).
export async function openAgentDoc(doc) {
  const win = typeof window !== 'undefined' ? window.open('', '_blank') : null;
  const { data, error } = await supabase.storage.from(DOC_BUCKET).createSignedUrl(doc.file_path, 120);
  if (error || !data) { if (win) win.close(); return { ok: false, error: 'Couldn’t open it. Try again.' }; }
  if (win) win.location.href = data.signedUrl; else window.location.href = data.signedUrl;
  return { ok: true };
}

// The desk: whether the agent can see it.
export async function setAgentDocShared(id, shared) {
  const { data, error } = await supabase.from('agent_documents').update({ shared: !!shared }).eq('id', id).select().single();
  if (error) return fail(error);
  return { ok: true, row: data };
}

// The file, then the row.
export async function deleteAgentDoc(doc) {
  const rm = await supabase.storage.from(DOC_BUCKET).remove([doc.file_path]);
  if (rm.error) return { ok: false, error: 'Couldn’t delete it. Try again.' };
  const { error } = await supabase.from('agent_documents').delete().eq('id', doc.id);
  if (error) return fail(error);
  return { ok: true };
}

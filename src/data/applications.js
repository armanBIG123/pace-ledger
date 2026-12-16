// Data for website applications and recruiting links. See
// migration 20261218170000_website_applications.sql.
import { supabase } from '../supabaseClient.js';

const missing = error => !!error && (error.code === '42P01' || error.code === '42703' || error.code === 'PGRST205' || error.code === 'PGRST202' || /does not exist|could not find/i.test(error.message || ''));

export function rowToApplication(r) {
  return {
    id: r.id, refCode: r.ref_code || '', referrerId: r.referrer_id || null,
    firstName: r.first_name || '', lastName: r.last_name || '',
    name: [r.first_name, r.last_name].filter(Boolean).join(' ') || 'Applicant',
    email: r.email || '', phone: r.phone || '', state: r.state || '',
    licenseStatus: r.license_status || '', interest: r.interest || '', message: r.message || '',
    consent: !!r.consent, source: r.utm_source || '', campaign: r.utm_campaign || '',
    status: r.status || 'new', note: r.note || '', statusAt: r.status_at || null, createdAt: r.created_at,
  };
}

// The applications you can see (yours, your team's, your solar system's
// for Super Managers), newest first. { rows, missingSetup }.
export async function fetchApplications() {
  const { data, error } = await supabase.from('recruit_applications').select('*').order('created_at', { ascending: false }).limit(300);
  if (error) { if (!missing(error)) console.error(error); return { rows: [], missingSetup: missing(error) }; }
  return { rows: (data || []).map(rowToApplication) };
}

export async function updateApplication(id, { status, note }) {
  const patch = {};
  if (status !== undefined) patch.status = status;
  if (note !== undefined) patch.note = note ? String(note).slice(0, 1000) : null;
  const { error } = await supabase.from('recruit_applications').update(patch).eq('id', id);
  if (error) { console.error(error); return false; }
  return true;
}

// Your recruiting code, or '' (null before the database update).
export async function fetchMyRefCode(userId) {
  const { data, error } = await supabase.from('profiles').select('ref_code').eq('id', userId).maybeSingle();
  if (error) { if (!missing(error)) console.error(error); return null; }
  return (data && data.ref_code) || '';
}

// Change your code. { ok, code } or { ok: false, error: 'taken' | 'bad_code' | 'failed' }.
export async function setMyRefCode(code) {
  const { data, error } = await supabase.rpc('pl_set_ref_code', { p_code: String(code || '').trim() });
  if (error) {
    const m = error.message || '';
    return { ok: false, error: /taken/.test(m) ? 'taken' : /bad_code/.test(m) ? 'bad_code' : 'failed' };
  }
  return { ok: true, code: data };
}

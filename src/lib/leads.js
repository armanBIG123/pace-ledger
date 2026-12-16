// Leads (Clients → Leads): reading a vendor's spreadsheet, the one-tap
// results an agent logs on each call, which leads to call next, and what
// each vendor's leads cost and brought in. Pure functions; the screen is
// screens/Leads.jsx and the data layer data/leads.js.

export const LEAD_TYPES = [
  { value: 'final_expense', label: 'Final expense' },
  { value: 'mortgage_protection', label: 'Mortgage protection' },
  { value: 'iul', label: 'IUL' },
  { value: 'term', label: 'Term' },
  { value: 'annuity', label: 'Annuity' },
  { value: 'medicare', label: 'Medicare' },
  { value: 'other', label: 'Other' },
];
export const leadTypeLabel = v => (LEAD_TYPES.find(t => t.value === v) || {}).label || '';

// One tap per call. open: still worth calling.
export const LEAD_RESULTS = [
  { value: 'no_answer', label: 'No answer', open: true },
  { value: 'callback', label: 'Call back', open: true },
  { value: 'appointment', label: 'Appointment set', open: false },
  { value: 'sold', label: 'Sold', open: false },
  { value: 'not_interested', label: 'Not interested', open: false },
  { value: 'bad_info', label: 'Bad number', open: false },
  { value: 'do_not_call', label: 'Do not call', open: false },
];
export const LEAD_STATUS_LABEL = { new: 'New', ...Object.fromEntries(LEAD_RESULTS.map(r => [r.value, r.label])) };
// The lists on My leads.
export const LEAD_FILTERS = [
  { key: 'call', label: 'To call', has: l => l.status === 'new' || l.status === 'no_answer' },
  { key: 'callback', label: 'Call backs', has: l => l.status === 'callback' },
  { key: 'appointment', label: 'Appointments', has: l => l.status === 'appointment' },
  { key: 'sold', label: 'Sold', has: l => l.status === 'sold' },
  { key: 'closed', label: 'Closed', has: l => ['not_interested', 'bad_info', 'do_not_call'].includes(l.status) },
];
export const CONTACTED = new Set(['callback', 'appointment', 'sold', 'not_interested', 'do_not_call']);
export const MAX_UPLOAD = 2000;

// ---- Reading a spreadsheet ------------------------------------------------
// CSV with quotes ("Smith, Jr."), doubled quotes, and \n or \r\n line ends.
export function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  const s = String(text || '').replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) {
      if (ch === '"' && s[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some(c => c.trim() !== '')) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some(c => c.trim() !== '')) rows.push(row);
  return rows;
}

// The fields a lead has, and the column names vendors use for each.
export const LEAD_FIELDS = [
  { key: 'fullName', label: 'Full name', names: ['name', 'full name', 'fullname', 'contact name', 'lead name'] },
  { key: 'firstName', label: 'First name', names: ['first name', 'firstname', 'first', 'fname', 'given name'] },
  { key: 'lastName', label: 'Last name', names: ['last name', 'lastname', 'last', 'lname', 'surname', 'family name'] },
  { key: 'phone', label: 'Phone', names: ['phone', 'phone number', 'phone1', 'primary phone', 'cell', 'cell phone', 'mobile', 'mobile phone', 'home phone', 'telephone', 'phone 1'] },
  { key: 'email', label: 'Email', names: ['email', 'email address', 'e-mail', 'e mail'] },
  { key: 'state', label: 'State', names: ['state', 'st', 'state code', 'province'] },
  { key: 'city', label: 'City', names: ['city', 'town'] },
  { key: 'zip', label: 'ZIP', names: ['zip', 'zip code', 'zipcode', 'postal code', 'postal'] },
  { key: 'dob', label: 'Date of birth', names: ['dob', 'date of birth', 'birthdate', 'birth date', 'birthday'] },
  { key: 'age', label: 'Age', names: ['age'] },
  { key: 'leadDate', label: 'Lead date', names: ['lead date', 'date', 'created', 'created date', 'date created', 'submitted', 'timestamp', 'received'] },
];
const norm = h => String(h || '').toLowerCase().replace(/[_\-./]+/g, ' ').replace(/\s+/g, ' ').trim();

// { fieldKey: columnIndex } from the header row; anything unmatched is kept
// as "extra" on each lead.
export function guessColumns(header) {
  const map = {};
  const taken = new Set();
  LEAD_FIELDS.forEach(f => {
    const i = (header || []).findIndex((h, idx) => !taken.has(idx) && f.names.includes(norm(h)));
    if (i >= 0) { map[f.key] = i; taken.add(i); }
  });
  return map;
}

const STATE_NAMES = { alabama: 'AL', alaska: 'AK', arizona: 'AZ', arkansas: 'AR', california: 'CA', colorado: 'CO', connecticut: 'CT', delaware: 'DE', 'district of columbia': 'DC', florida: 'FL', georgia: 'GA', hawaii: 'HI', idaho: 'ID', illinois: 'IL', indiana: 'IN', iowa: 'IA', kansas: 'KS', kentucky: 'KY', louisiana: 'LA', maine: 'ME', maryland: 'MD', massachusetts: 'MA', michigan: 'MI', minnesota: 'MN', mississippi: 'MS', missouri: 'MO', montana: 'MT', nebraska: 'NE', nevada: 'NV', 'new hampshire': 'NH', 'new jersey': 'NJ', 'new mexico': 'NM', 'new york': 'NY', 'north carolina': 'NC', 'north dakota': 'ND', ohio: 'OH', oklahoma: 'OK', oregon: 'OR', pennsylvania: 'PA', 'puerto rico': 'PR', 'rhode island': 'RI', 'south carolina': 'SC', 'south dakota': 'SD', tennessee: 'TN', texas: 'TX', utah: 'UT', vermont: 'VT', virginia: 'VA', washington: 'WA', 'west virginia': 'WV', wisconsin: 'WI', wyoming: 'WY' };
export function stateCode(v) {
  const s = String(v || '').trim();
  if (/^[A-Za-z]{2}$/.test(s)) return s.toUpperCase();
  return STATE_NAMES[s.toLowerCase()] || '';
}
// 'YYYY-MM-DD' from 1960-04-02, 4/2/1960, 04/02/60 or 1960/4/2; '' if not a date.
export function toDate(v) {
  const s = String(v || '').trim().split(/[ T]/)[0];
  let y, m, d;
  let x = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (x) [, y, m, d] = x;
  else if ((x = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2}|\d{4})$/))) {
    [, m, d, y] = x;
    if (y.length === 2) y = Number(y) > Number(String(new Date().getFullYear()).slice(2)) ? `19${y}` : `20${y}`;
  } else return '';
  const dt = new Date(Number(y), Number(m) - 1, Number(d), 12);
  if (dt.getMonth() !== Number(m) - 1 || Number(y) < 1900) return '';
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
// Digits only, without a leading US 1: '5125550100'.
export const phoneDigits = v => { const d = String(v || '').replace(/\D/g, ''); return d.length === 11 && d[0] === '1' ? d.slice(1) : d; };
export function fmtPhone(v) {
  const d = phoneDigits(v);
  return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : String(v || '').trim();
}
const clip = (v, n) => String(v || '').trim().slice(0, n);

// Columns that say who sold a lead or what it cost: never kept with a lead,
// since agents see a lead's other columns ("More details").
export const OFFICE_ONLY_COLUMN = /price|cost|paid|pay\b|spend|charge|bill|invoice|vendor|supplier|seller|wholesale|source|provider|publisher|affiliate|buyer|campaign|lead ?id|order ?id/i;

// Rows → leads ready to save, with what was skipped and why. known: phone
// digits already in your leads (duplicates are skipped). today: 'YYYY-MM-DD'.
// hide: words (the vendor's name) that mean a column's value isn't kept.
export function rowsToLeads(rows, map, { known = new Set(), today = '', hide = [] } = {}) {
  const hidden = hide.map(w => String(w || '').trim().toLowerCase()).filter(w => w.length >= 3);
  const keep = (h, v) => !OFFICE_ONLY_COLUMN.test(String(h || '')) && !hidden.some(w => String(v).toLowerCase().includes(w));
  const [header, ...body] = rows;
  const used = new Set(Object.values(map));
  const leads = [], skipped = { noName: 0, duplicate: 0, tooMany: 0 };
  const seen = new Set(known);
  body.forEach(r => {
    const get = k => (map[k] != null ? String(r[map[k]] ?? '').trim() : '');
    let first = get('firstName'), last = get('lastName');
    if (!first && get('fullName')) {
      const w = get('fullName').split(/\s+/);
      first = w[0]; last = last || w.slice(1).join(' ');
    }
    if (!first) { skipped.noName++; return; }
    const digits = phoneDigits(get('phone'));
    if (digits && seen.has(digits)) { skipped.duplicate++; return; }
    if (leads.length >= MAX_UPLOAD) { skipped.tooMany++; return; }
    if (digits) seen.add(digits);
    const age = Number(get('age'));
    const extra = (header || []).map((h, i) => (used.has(i) || !String(r[i] ?? '').trim() || !keep(h, r[i]) ? '' : `${String(h).trim() || `Column ${i + 1}`}: ${String(r[i]).trim()}`)).filter(Boolean).join('\n');
    leads.push({
      firstName: clip(first, 80), lastName: clip(last, 80),
      phone: digits ? fmtPhone(digits) : clip(get('phone'), 40), email: clip(get('email'), 200).toLowerCase(),
      state: stateCode(get('state')), city: clip(get('city'), 80), zip: clip(get('zip'), 10),
      dateOfBirth: toDate(get('dob')), age: age > 0 && age <= 120 ? Math.round(age) : null,
      leadDate: toDate(get('leadDate')) || today, extra: extra.slice(0, 2000),
    });
  });
  return { leads, skipped };
}

// Split leads as evenly as possible across people, in order (round robin).
export function dealOut(leads, ownerIds) {
  if (!ownerIds.length) return leads.map(l => ({ ...l, ownerId: null }));
  return leads.map((l, i) => ({ ...l, ownerId: ownerIds[i % ownerIds.length] }));
}

// ---- Working them ---------------------------------------------------------
const DAY = 864e5;
const dayStart = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
// Days since the vendor made it (or since upload).
export function leadAgeDays(l, now = Date.now()) {
  const from = l.leadDate ? new Date(`${l.leadDate}T12:00:00`).getTime() : new Date(l.createdAt).getTime();
  return Number.isFinite(from) ? Math.max(0, Math.round((dayStart(now) - dayStart(from)) / DAY)) : 0;
}
// To call: call backs that are due first, then new leads freshest first
// (a lead goes cold fast), then no answers tried the fewest times.
export function callOrder(list, now = Date.now()) {
  const due = l => l.status === 'callback' && l.callbackAt && new Date(l.callbackAt).getTime() <= now;
  const rank = l => (due(l) ? 0 : l.status === 'new' ? 1 : l.status === 'no_answer' ? 2 : 3);
  return list.slice().sort((a, b) => rank(a) - rank(b)
    || (rank(a) === 0 ? new Date(a.callbackAt) - new Date(b.callbackAt) : 0)
    || (rank(a) === 1 ? leadAgeDays(a, now) - leadAgeDays(b, now) : 0)
    || (a.attempts - b.attempts)
    || String(a.createdAt).localeCompare(String(b.createdAt)));
}
// What a tap saves.
export function resultChanges(lead, result, { callbackAt = null, now = new Date() } = {}) {
  return {
    status: result,
    attempts: (lead.attempts || 0) + 1,
    lastAttemptAt: now.toISOString(),
    callbackAt: result === 'callback' ? callbackAt : null,
  };
}

// ---- What each vendor brought in ------------------------------------------
// leads: every lead you can see; policies: sold appointments you can see
// (the premium of a policy counts for the lead whose client it is).
export function vendorReport(leads, policies = []) {
  const premiumBy = new Map();
  policies.forEach(p => {
    if (!p.prospectId || !(Number(p.targetPremium) > 0)) return;
    if (['declined', 'withdrawn', 'lapsed', 'chargeback'].includes(p.policyStatus)) return;
    premiumBy.set(p.prospectId, (premiumBy.get(p.prospectId) || 0) + Number(p.targetPremium));
  });
  const rows = new Map();
  leads.forEach(l => {
    const k = l.vendor || 'No vendor';
    if (!rows.has(k)) rows.set(k, { vendor: k, leads: 0, spent: 0, worked: 0, contacted: 0, appointments: 0, sold: 0, premium: 0 });
    const r = rows.get(k);
    r.leads++;
    r.spent += Number(l.cost) || 0;
    if (l.status !== 'new') r.worked++;
    if (CONTACTED.has(l.status)) r.contacted++;
    if (l.status === 'appointment' || l.status === 'sold') r.appointments++;
    if (l.status === 'sold') r.sold++;
    if (l.prospectId) r.premium += premiumBy.get(l.prospectId) || 0;
  });
  return [...rows.values()].map(r => ({
    ...r,
    contactRate: r.worked ? r.contacted / r.worked : 0,
    costPerSale: r.sold ? r.spent / r.sold : null,
    // Premium written for every dollar spent.
    returnRatio: r.spent ? r.premium / r.spent : null,
  })).sort((a, b) => b.spent - a.spent || a.vendor.localeCompare(b.vendor));
}

// Per agent: how many leads each has and how far they've got.
export function agentReport(leads) {
  const by = new Map();
  leads.forEach(l => {
    const k = l.ownerId || '';
    if (!by.has(k)) by.set(k, { ownerId: k, leads: 0, untouched: 0, worked: 0, appointments: 0, sold: 0 });
    const r = by.get(k);
    r.leads++;
    if (l.status === 'new') r.untouched++; else r.worked++;
    if (l.status === 'appointment' || l.status === 'sold') r.appointments++;
    if (l.status === 'sold') r.sold++;
  });
  return [...by.values()];
}

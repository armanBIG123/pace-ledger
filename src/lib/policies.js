// Book of business: the details on each policy (carrier, product, face
// amount, policy number, draft date and where it stands with the carrier)
// and the dates worth a call (birthdays and policy anniversaries). A sold
// appointment is the policy (data/appointments.js); a client's own details
// (date of birth, state, beneficiaries) are on their prospect row.
// Pure functions, no imports from the data layer.

export const PRODUCT_TYPES = [
  { value: 'final_expense', label: 'Final expense' },
  { value: 'term', label: 'Term' },
  { value: 'iul', label: 'IUL' },
  { value: 'whole_life', label: 'Whole life' },
  { value: 'annuity', label: 'Annuity' },
  { value: 'other', label: 'Other' },
];
export const productLabel = v => (PRODUCT_TYPES.find(p => p.value === v) || {}).label || '';

// Where a policy stands with the carrier, in the order it moves. Blank means
// "work it out" (issued once the effective date is here and requirements
// are done). The last four take it off the books.
export const POLICY_STATUSES = [
  { value: 'submitted', label: 'Submitted', tone: 'pending' },
  { value: 'underwriting', label: 'In underwriting', tone: 'pending' },
  { value: 'approved', label: 'Approved', tone: 'pending' },
  { value: 'issued', label: 'Issued', tone: 'client' },
  { value: 'declined', label: 'Declined', tone: 'closed' },
  { value: 'withdrawn', label: 'Withdrawn / not taken', tone: 'closed' },
  { value: 'lapsed', label: 'Lapsed', tone: 'closed' },
  { value: 'chargeback', label: 'Charged back', tone: 'closed' },
];
export const CLOSED_STATUSES = new Set(['declined', 'withdrawn', 'lapsed', 'chargeback']);
export const statusLabel = v => (POLICY_STATUSES.find(s => s.value === v) || {}).label || '';
// Off the books: declined, withdrawn, lapsed or charged back.
export const isPolicyClosed = a => !!a && CLOSED_STATUSES.has(a.policyStatus);

// The carriers to pick from: a solar system's writing carriers (Fides' 16),
// or a short list for everyone else. Any name can be typed under Other.
export const DEFAULT_CARRIERS = ['F&G', 'Corebridge', 'Mutual of Omaha', 'Americo', 'Transamerica', 'National Life Group'];

// 'YYYY-MM-DD' for a local date.
const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const at = s => new Date(`${String(s).slice(0, 10)}T12:00:00`);
const dayStart = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };

// Age on a day, from a 'YYYY-MM-DD' date of birth ('' when unknown).
export function ageOn(dob, now = Date.now()) {
  if (!dob) return '';
  const b = at(dob), n = new Date(now);
  let age = n.getFullYear() - b.getFullYear();
  if (n.getMonth() < b.getMonth() || (n.getMonth() === b.getMonth() && n.getDate() < b.getDate())) age -= 1;
  return age >= 0 && age < 130 ? age : '';
}

// The next time a month and day comes round (today counts), as
// { on: 'YYYY-MM-DD', inDays, years }: years since the original date.
// Feb 29 falls on Feb 28 in other years.
export function nextYearly(dateStr, now = Date.now()) {
  if (!dateStr) return null;
  const orig = at(dateStr);
  const today = dayStart(now);
  const ny = new Date(now).getFullYear();
  const onYear = y => {
    const last = new Date(y, orig.getMonth() + 1, 0).getDate();
    return new Date(y, orig.getMonth(), Math.min(orig.getDate(), last), 12);
  };
  let d = onYear(ny);
  if (dayStart(d) < today) d = onYear(ny + 1);
  return { on: ymd(d), inDays: Math.round((dayStart(d) - today) / 864e5), years: d.getFullYear() - orig.getFullYear() };
}

// Reasons to call in the next `days` days, soonest first: birthdays (from a
// client's date of birth) and policy anniversaries (an issued policy's
// effective date, from its first year on). clients: buildClients()'s list,
// left to the caller to filter (the ones you presented for someone else
// are theirs).
export function upcomingDates(clients, { days = 30, now = Date.now() } = {}) {
  const out = [];
  (clients || []).forEach(c => {
    const p = c.prospect;
    if (p && p.dateOfBirth) {
      const n = nextYearly(p.dateOfBirth, now);
      if (n && n.inDays <= days) out.push({ kind: 'birthday', key: c.key, name: c.name, on: n.on, inDays: n.inDays, detail: n.years > 0 ? `turns ${n.years}` : '' });
    }
    (c.policies || []).forEach(pol => {
      if (!pol.issued || !pol.effectiveDate || isPolicyClosed(pol.appt)) return;
      const n = nextYearly(pol.effectiveDate, now);
      if (!n || n.years < 1 || n.inDays > days) return;
      const what = [pol.appt.carrier, productLabel(pol.appt.productType)].filter(Boolean).join(' ');
      out.push({ kind: 'anniversary', key: c.key, name: c.name, on: n.on, inDays: n.inDays, apptId: pol.appt.id,
        detail: `${n.years} year${n.years === 1 ? '' : 's'}${what ? ` · ${what}` : ''}` });
    });
  });
  return out.sort((x, y) => x.inDays - y.inDays || x.name.localeCompare(y.name));
}

// One line about a policy: "AFLAC · Final expense · $10,000 face · #A123".
export function policySummary(a, fmtMoney = n => `$${Number(n).toLocaleString('en-US')}`) {
  if (!a) return '';
  return [
    a.carrier, productLabel(a.productType),
    Number(a.faceAmount) > 0 ? `${fmtMoney(Number(a.faceAmount))} face` : '',
    a.policyNumber ? `#${a.policyNumber}` : '',
  ].filter(Boolean).join(' · ');
}

// What to save for a policy's details form: trimmed, blanks as null, the
// face amount a number. Returns { ok, fields } or { ok: false, error }.
export function cleanPolicyDetails(v) {
  const carrier = String(v.carrier || '').trim();
  const policyNumber = String(v.policyNumber || '').trim();
  const face = String(v.faceAmount ?? '').replace(/[$,\s]/g, '');
  if (carrier.length > 60) return { ok: false, error: 'Keep the carrier name under 60 letters.' };
  if (policyNumber.length > 40) return { ok: false, error: 'That policy number is too long.' };
  if (face && !(Number(face) >= 0 && Number(face) <= 100000000)) return { ok: false, error: "That face amount doesn't look right." };
  if (v.productType && !PRODUCT_TYPES.some(p => p.value === v.productType)) return { ok: false, error: 'Pick a product.' };
  if (v.policyStatus && !POLICY_STATUSES.some(s => s.value === v.policyStatus)) return { ok: false, error: 'Pick a status.' };
  return {
    ok: true,
    fields: {
      carrier: carrier || null, productType: v.productType || null, faceAmount: face ? Number(face) : null,
      policyNumber: policyNumber || null, draftDate: v.draftDate || null, policyStatus: v.policyStatus || null,
    },
  };
}

// A client's own details: date of birth, state and beneficiaries.
export const US_STATES = ['AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'DC', 'FL', 'GA', 'HI', 'ID', 'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME', 'MD', 'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ', 'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA', 'PR', 'RI', 'SC', 'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY'];
export function cleanClientDetails(v, now = Date.now()) {
  const state = String(v.state || '').trim().toUpperCase();
  const beneficiaries = String(v.beneficiaries || '').trim();
  const dob = v.dateOfBirth || '';
  if (state && !/^[A-Z]{2}$/.test(state)) return { ok: false, error: 'Pick a state.' };
  if (beneficiaries.length > 500) return { ok: false, error: 'Keep beneficiaries under 500 letters.' };
  if (dob && (dob < '1900-01-01' || dob > ymd(new Date(now)))) return { ok: false, error: "That date of birth doesn't look right." };
  return { ok: true, fields: { dateOfBirth: dob || null, state: state || null, beneficiaries: beneficiaries || null } };
}

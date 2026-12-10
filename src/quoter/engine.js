// The Quoter's engine: from a client's details, health and medications,
// each carrier product's best class, monthly premium and why. Pure
// functions (no screen, no database), so tests run it directly.
//
// The carrier data comes from the database (quoter_data, loaded by a super
// admin), never from this code: PaceLedger's code is public. The data file
// format ('paceledger-quoter/1') is described in src/quoter/format.js.
//
// Underwriting answers are three-valued: a rule is true, false, or unknown
// (a question it needs wasn't answered). A true rule caps the product's
// class (or declines it); an unknown one that could make the result worse
// turns it into a "Refer", listing the questions that would settle it.

export const NICOTINE = [
  { value: 'none', label: 'None' },
  { value: 'cigarettes', label: 'Cigarettes' },
  { value: 'vape', label: 'Vape or e-cigarettes' },
  { value: 'cigars', label: 'Cigars or a pipe' },
  { value: 'chew', label: 'Chewing tobacco or snuff' },
  { value: 'nrt', label: 'Nicotine patch or gum' },
];
export const FE_COVERAGE = [
  { value: 'best', label: 'Best option' },
  { value: 'level', label: 'Level (full coverage from day one)' },
  { value: 'graded', label: 'Graded / modified' },
  { value: 'guaranteed', label: 'Guaranteed issue' },
];
export const TERM_CLASSES = [
  { value: 'best', label: 'Best option' },
  { value: 'preferred_plus', label: 'Preferred Plus' },
  { value: 'preferred', label: 'Preferred' },
  { value: 'standard_plus', label: 'Standard Plus' },
  { value: 'standard', label: 'Standard' },
];
export const TERM_LENGTHS = [10, 15, 20, 25, 30];
export const LINES = [
  { value: 'final_expense', label: 'Final Expense' },
  { value: 'term', label: 'Term' },
];
export const US_STATES = ['AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'DC', 'FL', 'GA', 'HI', 'ID', 'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME', 'MD', 'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ', 'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC', 'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY'];

const round2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
const num = v => (v === '' || v === null || v === undefined || Number.isNaN(Number(v)) ? null : Number(v));
export const money = n => (n == null ? '' : `$${Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
export const dollars = n => (n == null ? '' : `$${Math.round(Number(n)).toLocaleString('en-US')}`);
export const isUnsure = v => v === undefined || v === null || v === '' || v === 'unsure';

// ---- Ages -----------------------------------------------------------

const parseDate = s => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCMonth() === +m[2] - 1 ? d : null;
};
const todayOf = t => parseDate(t) || parseDate(new Date().toISOString().slice(0, 10));

// Whole years from a to b (dates).
function yearsBetween(a, b) {
  let y = b.getUTCFullYear() - a.getUTCFullYear();
  if (b.getUTCMonth() < a.getUTCMonth() || (b.getUTCMonth() === a.getUTCMonth() && b.getUTCDate() < a.getUTCDate())) y--;
  return y;
}
// Age on a date: 'last' birthday (completed years) or 'nearest' birthday
// (a birthday within six months rounds up).
export function ageOn(dob, today, basis = 'last') {
  const b = parseDate(dob), t = todayOf(today);
  if (!b || b > t) return null;
  const last = yearsBetween(b, t);
  if (basis !== 'nearest') return last;
  const next = new Date(Date.UTC(b.getUTCFullYear() + last, b.getUTCMonth(), b.getUTCDate()));
  next.setUTCMonth(next.getUTCMonth() + 6);
  return t >= next ? last + 1 : last;
}
// The client's age for a product: from the birthday on the product's basis,
// or the age typed in.
export function clientAge(input, product, today) {
  if (input.dob) return ageOn(input.dob, today, (product && product.ageBasis) || 'last');
  const a = num(input.age);
  return a === null ? null : Math.floor(a);
}

// ---- Rates and premiums ----------------------------------------------

const tobaccoFor = (product, nicotine) => {
  if (!nicotine || nicotine === 'none') return false;
  const map = (product && product.tobacco) || {};
  return (map[nicotine] || 'T') === 'T';
};

// The rate table for a class (by term for term products; by face amount
// band when the product has bands).
function rateTable(product, cls, term, face) {
  const pick = rates => {
    if (!rates || typeof rates !== 'object') return null;
    const byTerm = product.line === 'term' ? rates[String(term)] : rates;
    return byTerm && typeof byTerm === 'object' ? byTerm[cls.id] || null : null;
  };
  if (Array.isArray(product.bands) && product.bands.length) {
    const band = product.bands.find(b => face >= (b.min || 0) && (b.max == null || face <= b.max));
    return band ? pick(band.rates) : null;
  }
  return pick(product.rates);
}
function rateFrom(table, sex, tob, age) {
  if (!table) return null;
  const bySex = table[sex] || table.U;
  if (!bySex) return null;
  const byTob = bySex[tob ? 'T' : 'NT'] || bySex.ALL;
  if (!byTob) return null;
  const r = num(byTob[String(age)]);
  return r === null || r < 0 ? null : r;
}

// { monthly, annual } for one class at a face amount, or null when the
// product has no rate there. product.premium:
//   basis 'monthly' (rates per unit a month) or 'annual' (a year);
//   unit (default 1000); fee (policy fee, in the basis);
//   monthlyFactor (annual basis: monthly = annual × factor, default 1/12);
//   feeFactored (annual basis, default true: the fee goes in before the
//   factor; false: monthlyFee is added after); round 'total' or 'steps'.
export function premiumFor(product, cls, { sex, tob, age, face, term }) {
  const rate = rateFrom(rateTable(product, cls, term, face), sex, tob, age);
  if (rate === null || !(face > 0)) return null;
  const pm = product.premium || {};
  const units = face / (num(pm.unit) || 1000);
  const steps = pm.round === 'steps';
  const r = v => (steps ? round2(v) : v);
  const fee = num(pm.fee) || 0;
  if ((pm.basis || 'monthly') === 'monthly') {
    const monthly = round2(r(units * rate) + fee);
    return { monthly, annual: round2(monthly * 12) };
  }
  const factor = num(pm.monthlyFactor) || 1 / 12;
  const annual = r(units * rate) + fee;
  const monthly = pm.feeFactored === false
    ? round2(r(r(units * rate) * factor) + (num(pm.monthlyFee) || 0))
    : round2(annual * factor);
  return { monthly, annual: round2(annual) };
}

// The face amount limits for a class at an age: { min, max, step }.
export function faceLimits(product, cls, age) {
  const f = product.face || {};
  let min = num(f.min) || 1000, max = num(f.max) || 1e9;
  (f.byAge || []).forEach(b => {
    if (age >= (num(b.from) ?? 0) && age <= (num(b.to) ?? 200)) {
      if (num(b.min) !== null) min = num(b.min);
      if (num(b.max) !== null) max = num(b.max);
    }
  });
  if (cls && cls.face) {
    if (num(cls.face.min) !== null) min = Math.max(min, num(cls.face.min));
    if (num(cls.face.max) !== null) max = Math.min(max, num(cls.face.max));
  }
  return { min, max, step: num(f.step) || 1000 };
}

// The biggest face amount a monthly budget buys in a class, or null.
export function faceForBudget(product, cls, ctx, budget) {
  const { min, max, step } = faceLimits(product, cls, ctx.age);
  if (!(budget > 0) || max < min) return null;
  const top = Math.floor((max - min) / step);
  for (let i = top; i >= 0; i--) {
    const face = min + i * step;
    const p = premiumFor(product, cls, { ...ctx, face });
    if (p && p.monthly <= budget + 1e-9) return { face, ...p };
  }
  return null;
}

// ---- Health facts -------------------------------------------------------

// Everything the rules look at: the client, their conditions (added, or
// implied by a medication) with their answers, and their medications.
export function buildFacts(input, catalog = {}, today) {
  const medsById = new Map((catalog.medications || []).map(m => [m.id, m]));
  const conditions = new Map();
  (input.conditions || []).forEach(c => {
    if (!c || !c.id) return;
    conditions.set(c.id, { id: c.id, answers: { ...(c.answers || {}) }, added: true, via: [] });
  });
  const meds = new Set(), tags = new Set();
  (input.medications || []).forEach(id => {
    const m = medsById.get(id);
    meds.add(id);
    if (!m) return;
    (m.tags || []).forEach(t => tags.add(t));
    (m.conditions || []).forEach(cid => {
      let c = conditions.get(cid);
      if (!c) { c = { id: cid, answers: {}, added: false, via: [] }; conditions.set(cid, c); }
      c.via.push(m.name);
      // What the medication tells us (insulin → "on insulin"), unless answered.
      const sets = m.sets && m.sets[cid];
      if (sets) Object.keys(sets).forEach(q => { if (isUnsure(c.answers[q])) c.answers[q] = sets[q]; });
    });
  });
  const h = num(input.heightIn), w = num(input.weight);
  return {
    today: todayOf(today), dob: input.dob || null, sex: input.sex, state: input.state || '',
    nicotine: input.nicotine || 'none', heightIn: h, weight: w,
    bmi: h && w ? round2((703 * w) / (h * h)) : null,
    conditions, meds, tags,
  };
}

// Compare a number with { eq, ne, lt, lte, gt, gte, in } (or a plain number).
function cmp(v, spec) {
  if (v === null || v === undefined || Number.isNaN(v)) return null;
  if (typeof spec !== 'object' || spec === null || Array.isArray(spec)) {
    return Array.isArray(spec) ? spec.includes(v) : v === spec;
  }
  if ('eq' in spec && v !== spec.eq) return false;
  if ('ne' in spec && v === spec.ne) return false;
  if ('lt' in spec && !(v < spec.lt)) return false;
  if ('lte' in spec && !(v <= spec.lte)) return false;
  if ('gt' in spec && !(v > spec.gt)) return false;
  if ('gte' in spec && !(v >= spec.gte)) return false;
  if (Array.isArray(spec.in) && !spec.in.includes(v)) return false;
  return true;
}

// One answer against a rule's test: eq, ne, in, notIn, lt/lte/gt/gte (a
// number), withinYears / beforeYears (a date, from today), ageAtLt /
// ageAtGte (a date, the client's age then). Unanswered or "Not sure": unknown.
function answerTest(value, p, F, age) {
  if (isUnsure(value)) return null;
  if ('eq' in p) return value === p.eq;
  if ('ne' in p) return value !== p.ne;
  if (Array.isArray(p.in)) return p.in.includes(value);
  if (Array.isArray(p.notIn)) return !p.notIn.includes(value);
  if (['lt', 'lte', 'gt', 'gte'].some(k => k in p)) {
    const v = num(value);
    return v === null ? null : cmp(v, { ...('lt' in p ? { lt: p.lt } : {}), ...('lte' in p ? { lte: p.lte } : {}), ...('gt' in p ? { gt: p.gt } : {}), ...('gte' in p ? { gte: p.gte } : {}) });
  }
  if ('withinYears' in p || 'beforeYears' in p || 'ageAtLt' in p || 'ageAtGte' in p) {
    const d = parseDate(value);
    if (!d) return null;
    const ago = (F.today - d) / (365.2425 * 86400000);
    if ('withinYears' in p && !(ago <= p.withinYears)) return false;
    if ('beforeYears' in p && !(ago > p.beforeYears)) return false;
    if ('ageAtLt' in p || 'ageAtGte' in p) {
      const at = F.dob ? ageOn(F.dob, value) : age == null ? null : Math.floor(age - ago);
      if (at === null) return null;
      if ('ageAtLt' in p && !(at < p.ageAtLt)) return false;
      if ('ageAtGte' in p && !(at >= p.ageAtGte)) return false;
    }
    return true;
  }
  return value === true;
}

// A rule's test: true, false, or null (unknown). Kinds:
//   { condition: id | [ids] }                      has it (added, or from a medication)
//   { condition, q, eq | in | lt | withinYears … }  an answer about it
//   { medication: id | [ids] }, { medTag: tag | [tags] }
//   { age: { gte: 80 } }, { sex: 'M' }, { state: ['NY'] }, { tobacco: true },
//   { bmi: { gt: 40 } }, { all: [...] }, { any: [...] }, { not: {...} }
export function evaluate(p, F, age) {
  if (!p || typeof p !== 'object') return null;
  if (Array.isArray(p.all)) {
    let unk = false;
    for (const x of p.all) { const r = evaluate(x, F, age); if (r === false) return false; if (r === null) unk = true; }
    return unk ? null : true;
  }
  if (Array.isArray(p.any)) {
    let unk = false;
    for (const x of p.any) { const r = evaluate(x, F, age); if (r === true) return true; if (r === null) unk = true; }
    return unk ? null : false;
  }
  if (p.not) { const r = evaluate(p.not, F, age); return r === null ? null : !r; }
  if (p.condition) {
    const present = [].concat(p.condition).map(id => F.conditions.get(id)).filter(Boolean);
    if (!present.length) return false;
    if (!p.q) return true;
    let unk = false;
    for (const c of present) { const r = answerTest(c.answers[p.q], p, F, age); if (r === true) return true; if (r === null) unk = true; }
    return unk ? null : false;
  }
  if (p.medication) return [].concat(p.medication).some(id => F.meds.has(id));
  if (p.medTag) return [].concat(p.medTag).some(t => F.tags.has(t));
  if (p.age) return cmp(age, p.age);
  if (p.sex) return [].concat(p.sex).includes(F.sex);
  if (p.state) return F.state ? [].concat(p.state).includes(F.state) : null;
  if ('tobacco' in p) return F.tobaccoUse === !!p.tobacco;
  if (p.bmi) return F.bmi === null ? null : cmp(F.bmi, p.bmi);
  return null;
}

// The unanswered questions a test is waiting on: [{ condition, q }].
function missingIn(p, F, out = []) {
  if (!p || typeof p !== 'object') return out;
  ['all', 'any'].forEach(k => { if (Array.isArray(p[k])) p[k].forEach(x => missingIn(x, F, out)); });
  if (p.not) missingIn(p.not, F, out);
  if (p.condition && p.q) {
    [].concat(p.condition).forEach(id => {
      const c = F.conditions.get(id);
      if (c && isUnsure(c.answers[p.q]) && !out.some(m => m.condition === id && m.q === p.q)) out.push({ condition: id, q: p.q });
    });
  }
  if (p.bmi && F.bmi === null && !out.some(m => m.build)) out.push({ build: true });
  return out;
}

// ---- One product ---------------------------------------------------------

const COVERAGE_KINDS = { level: ['level'], graded: ['graded', 'modified'], guaranteed: ['guaranteed'] };
function fitsCoverage(product, cls, want) {
  if (!want || want === 'best') return true;
  if (product.line === 'term') return cls.tier === want;
  return (COVERAGE_KINDS[want] || [want]).includes(cls.kind);
}
const classIndex = (product, id) => product.classes.findIndex(c => c.id === id);
const ftIn = h => `${Math.floor(h / 12)}′${h % 12}″`;

function stateOffered(product, state) {
  const s = product.states;
  if (!s || !state) return true;
  if (Array.isArray(s.only)) return s.only.includes(state);
  if (Array.isArray(s.except)) return !s.except.includes(state);
  return true;
}

// The build chart limits for a class at a height: [min, max] lb, null for
// no chart, or 'out' when the height isn't on it.
function buildLimits(product, cls, heightIn) {
  const b = product.build;
  if (!b || typeof b !== 'object') return null;
  const chart = b[cls.id] || b['*'];
  if (!chart || typeof chart !== 'object') return null;
  const row = chart[String(heightIn)];
  return Array.isArray(row) && row.length === 2 ? row : 'out';
}

// input: { line, face, budget, coverage, term, rop, sex, state, dob, age,
//          heightIn, weight, nicotine, conditions: [{ id, answers }],
//          medications: [ids], application: { [productId]: { [qid]: bool } } }
// Returns { product, status: 'ok' | 'refer' | 'decline' | 'unavailable',
//   cls, classLabel, face, monthly, annual, age, reasons: [{ kind, text }],
//   missing: [{ condition, q } | { build }], app: { answered, total, yes } }.
export function quoteProduct(product, input, catalog = {}, { today, facts } = {}) {
  const F = facts || buildFacts(input, catalog, today);
  const age = clientAge(input, product, today);
  const tob = tobaccoFor(product, input.nicotine);
  F.tobaccoUse = !!(input.nicotine && input.nicotine !== 'none');
  const out = { product, status: 'unavailable', cls: null, classLabel: '', face: null, monthly: null, annual: null, age, reasons: [], missing: [], app: null };
  const why = (kind, text) => { if (!out.reasons.some(r => r.text === text)) out.reasons.push({ kind, text }); };

  if (age === null) { why('unavailable', 'Enter a birthday or age.'); return out; }
  if (!stateOffered(product, input.state)) { why('unavailable', `Not sold in ${input.state}.`); return out; }
  if (product.line === 'term') {
    if (Array.isArray(product.terms) && !product.terms.includes(Number(input.term))) { why('unavailable', `No ${input.term}-year term.`); return out; }
    if (!!product.rop !== !!input.rop) { why('unavailable', input.rop ? 'No return of premium version.' : 'Return of premium only.'); return out; }
  }
  const ages = product.ages || {};
  if ((num(ages.min) !== null && age < num(ages.min)) || (num(ages.max) !== null && age > num(ages.max))) {
    why('unavailable', `Issue ages ${ages.min ?? 0}–${ages.max ?? '…'} (client is ${age}).`);
    return out;
  }

  const ctx = { sex: input.sex, tob, age, term: Number(input.term) || null };
  const budget = num(input.budget);
  const wantFace = num(input.face);
  // Each class: priced (at the face, or the most the budget buys), or why not.
  const priced = product.classes.map(cls => {
    const ca = cls.ages || {};
    if ((num(ca.min) !== null && age < num(ca.min)) || (num(ca.max) !== null && age > num(ca.max))) return { cls, no: `${cls.name}: issue ages ${ca.min ?? 0}–${ca.max ?? '…'}` };
    if (budget !== null && !(wantFace > 0)) {
      const best = faceForBudget(product, cls, ctx, budget);
      return best ? { cls, ...best } : { cls, no: `${cls.name}: the budget doesn't reach the smallest face amount` };
    }
    const { min, max } = faceLimits(product, cls, age);
    if (wantFace < min || wantFace > max) return { cls, no: `${cls.name}: face amount ${dollars(min)}–${dollars(max)} at age ${age}` };
    const p = premiumFor(product, cls, { ...ctx, face: wantFace });
    return p ? { cls, face: wantFace, ...p } : { cls, no: `${cls.name}: no rate for this client` };
  });
  if (!priced.some(x => !x.no)) { priced.forEach(x => why('unavailable', x.no)); return out; }

  // Underwriting: start with every priced class, then the build chart, the
  // rules and the application answers take classes away from the top.
  const n = product.classes.length;
  let cap = 0; // the best class still possible (index); n = declined
  const capTo = (idx, text) => { if (idx > cap) cap = idx; why(idx >= n ? 'decline' : 'cap', text); };
  const excluded = new Set();
  // Answers we don't have: { worse(pickedIndex) → could it change the result, text, missing }.
  const unknowns = [];

  // Build chart.
  product.classes.forEach((cls, i) => {
    const lim = buildLimits(product, cls, F.heightIn);
    if (lim === null) return;
    if (!F.heightIn || !F.weight) { unknowns.push({ worse: k => k === i, text: 'Height and weight not entered.', missing: [{ build: true }] }); return; }
    if (lim === 'out') { excluded.add(i); why('build', `${cls.name}: ${ftIn(F.heightIn)} isn't on the build chart.`); return; }
    if (F.weight > lim[1]) { excluded.add(i); why('build', `${cls.name}: ${F.weight} lb is over the ${lim[1]} lb limit at ${ftIn(F.heightIn)}.`); }
    else if (F.weight < lim[0]) { excluded.add(i); why('build', `${cls.name}: ${F.weight} lb is under the ${lim[0]} lb minimum at ${ftIn(F.heightIn)}.`); }
  });

  // Rules.
  (product.rules || []).forEach(rule => {
    const then = rule.then;
    const idx = then === 'decline' ? n : then === 'refer' ? -1 : classIndex(product, then);
    if (idx === -1 && then !== 'refer') return; // names a class this product doesn't have
    const r = evaluate(rule.if, F, age);
    const text = rule.note || (then === 'decline' ? 'Declined by the underwriting rules.' : then === 'refer' ? 'Needs a closer look.' : `${product.classes[idx].name} at best.`);
    if (r === true) {
      if (then === 'refer') { unknowns.push({ worse: () => true, text, missing: [] }); return; }
      capTo(idx, text);
    } else if (r === null && then !== 'refer') {
      unknowns.push({ worse: k => idx > k, text, missing: missingIn(rule.if, F) });
    }
  });

  // The carrier's application questions, as answered in Enhanced underwriting.
  const qs = Array.isArray(product.application) ? product.application : [];
  if (qs.length) {
    const ans = (input.application && input.application[product.id]) || {};
    const answered = qs.filter(q => ans[q.id] === true || ans[q.id] === false).length;
    const yes = qs.filter(q => ans[q.id] === true);
    out.app = { answered, total: qs.length, yes: yes.length };
    yes.forEach(q => {
      const then = q.yes || 'decline';
      if (then === 'refer') { unknowns.push({ worse: () => true, text: `Application: “${q.text}” — the carrier reviews it.`, missing: [] }); return; }
      const idx = then === 'decline' ? n : classIndex(product, then);
      if (idx >= 0) capTo(idx, `Application: yes to “${q.text}”`);
    });
  }

  // The best class left that's priced, allowed and the kind asked for.
  let pick = null;
  for (let i = cap; i < n; i++) {
    const x = priced[i];
    if (x.no || excluded.has(i) || !fitsCoverage(product, x.cls, input.line === 'term' ? input.riskClass : input.coverage)) continue;
    pick = { ...x, i };
    break;
  }
  if (!pick) {
    out.status = 'decline';
    if (!out.reasons.some(r => r.kind === 'decline' || r.kind === 'cap' || r.kind === 'build')) {
      why('decline', (input.coverage && input.coverage !== 'best') || (input.riskClass && input.riskClass !== 'best')
        ? 'Not available in the coverage type picked.' : 'No class this client qualifies for.');
    }
    priced.filter(x => x.no).forEach(x => why('unavailable', x.no));
    return out;
  }
  out.cls = pick.cls;
  out.classLabel = `${pick.cls.short || pick.cls.name} ${tob ? 'T' : 'NT'}`;
  out.face = pick.face;
  out.monthly = pick.monthly;
  out.annual = pick.annual;
  out.status = 'ok';
  // Unknowns that could make this worse turn it into a Refer.
  unknowns.forEach(u => {
    if (u.worse(pick.i)) {
      out.status = 'refer';
      why('refer', u.text);
      u.missing.forEach(m => { if (!out.missing.some(x => x.condition === m.condition && x.q === m.q && !!x.build === !!m.build)) out.missing.push(m); });
    }
  });
  return out;
}

// Every product for a line: ranked, cheapest first (in budget mode, the
// most coverage first); Refer among them; declines and not-available after.
export function quote(input, products = [], catalog = {}, { today } = {}) {
  const facts = buildFacts(input, catalog, today);
  const line = input.line || 'final_expense';
  const results = products.filter(p => p && p.line === line && Array.isArray(p.classes) && p.classes.length)
    .map(p => quoteProduct(p, input, catalog, { today, facts }));
  const budgetMode = num(input.budget) !== null && !(num(input.face) > 0);
  const rank = { ok: 0, refer: 0, decline: 1, unavailable: 2 };
  results.sort((a, b) => (rank[a.status] - rank[b.status])
    || (a.monthly === null || b.monthly === null ? 0 : budgetMode ? (b.face - a.face) || (a.monthly - b.monthly) : a.monthly - b.monthly)
    || `${a.product.carrier} ${a.product.product}`.localeCompare(`${b.product.carrier} ${b.product.product}`));
  return results;
}

// What's missing before a quote can run, in words ('' when ready).
export function inputProblem(input) {
  if (!input.sex) return 'Pick male or female.';
  if (!input.state) return "Pick the client's state.";
  if (!input.dob && num(input.age) === null) return 'Enter a birthday or an age.';
  if (input.dob && ageOn(input.dob) === null) return 'Check the birthday.';
  if (!(num(input.face) > 0) && !(num(input.budget) > 0)) return 'Enter a face amount or a monthly premium.';
  return '';
}

// A question's words, for "Why?": the condition's name and the question.
export function questionText(catalog, m) {
  if (m.build) return 'Height and weight';
  const c = (catalog.conditions || []).find(x => x.id === m.condition);
  const q = c && (c.questions || []).find(x => x.id === m.q);
  return `${c ? c.name : m.condition}: ${q ? q.text : m.q}`;
}

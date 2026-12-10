// The Quoter's data file ('paceledger-quoter/1'): what a super admin loads
// in the Quoter's Carrier data window. It never goes in PaceLedger's code
// (the code is public); it's kept in the database (quoter_data).
//
// {
//   "format": "paceledger-quoter/1",
//   "products": [ Product, ... ],        // added or replaced by id
//   "conditions": [ Condition, ... ],    // merged into the list by id
//   "medications": [ Medication, ... ]   // merged into the list by id
// }
//
// Product
//   id ("aflac-fe"), carrier, product, line ("final_expense" | "term")
//   appointment   the carrier's name in the Contracting tab's writing numbers
//                 ("AFLAC"), so agents see the carriers they're appointed with
//   eapp          the carrier's e-application link
//   notes         shown under the product's details
//   states        { "only": ["TX", …] } or { "except": ["NY", …] }
//   ageBasis      "last" (default) or "nearest" birthday
//   ages          { "min": 50, "max": 85 }
//   face          { "min": 2000, "max": 40000, "step": 500,
//                   "byAge": [{ "from": 76, "to": 85, "max": 20000 }] }
//   premium       { "basis": "monthly" | "annual", "unit": 1000, "fee": 0,
//                   "monthlyFactor": 0.0875, "feeFactored": true,
//                   "monthlyFee": 0, "round": "total" | "steps" }
//   tobacco       { "cigars": "NT", "nrt": "NT" } (anything else: tobacco)
//   classes       best first: [{ "id": "level", "name": "Level",
//                   "short": "Level", "kind": "level" | "graded" | "modified" |
//                   "guaranteed", "tier": (term) "preferred_plus" | "preferred" |
//                   "standard_plus" | "standard", "desc": "…",
//                   "ages": { … }, "face": { "max": 25000 } }]
//   rates         { classId: { "M": { "NT": { "50": 2.81, … }, "T": { … } },
//                   "F": { … } } } (or "U" for either sex); term products
//                   one level deeper by term: { "20": { classId: … } }
//   bands         instead of rates, by face amount: [{ "min": 2000,
//                   "max": 9999, "rates": { … } }, …]
//   terms, rop    term products: [10, 20, 30], and true for the return of
//                 premium version
//   build         { classId or "*": { "60": [91, 230], … } } (height in
//                 inches: [min lb, max lb])
//   rules         [{ "if": test, "then": "decline" | "refer" | classId,
//                   "note": "Insulin started before age 50" }]
//                 (see engine.js evaluate() for the tests)
//   application   the carrier's own health questions, for Enhanced
//                 underwriting: [{ "id": "A1a", "section": "A1. Are you
//                 currently:", "text": "…", "yes": "decline" | classId |
//                 "refer" }]
//
// Condition
//   { "id": "diabetes", "name": "Diabetes", "aliases": ["sugar"],
//     "questions": [{ "id": "insulin", "text": "On insulin?", "type":
//       "yesno" | "choice" | "date" | "number", "options": [{ "value",
//       "label" }], "showIf": { "q": "type", "in": ["type2"] } }] }
// Medication
//   { "id": "insulin-glargine", "name": "Insulin glargine",
//     "brands": ["Lantus"], "conditions": ["diabetes"], "tags": ["insulin"],
//     "sets": { "diabetes": { "insulin": true } } }

export const FORMAT = 'paceledger-quoter/1';
const ID = /^[a-z0-9][a-z0-9-]{0,79}$/;
const KINDS = ['level', 'graded', 'modified', 'guaranteed'];
const TIERS = ['preferred_plus', 'preferred', 'standard_plus', 'standard'];
const QTYPES = ['yesno', 'choice', 'date', 'number'];
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);

// The rate tables in a product, as [label, table] pairs.
function tablesOf(p) {
  const out = [];
  const add = (rates, where) => {
    if (!isObj(rates)) return;
    if (p.line === 'term') Object.keys(rates).forEach(t => isObj(rates[t]) && Object.keys(rates[t]).forEach(c => out.push([`${where}${t}-year ${c}`, c, rates[t][c]])));
    else Object.keys(rates).forEach(c => out.push([`${where}${c}`, c, rates[c]]));
  };
  if (Array.isArray(p.bands) && p.bands.length) p.bands.forEach((b, i) => add(b && b.rates, `band ${i + 1}, `));
  else add(p.rates, '');
  return out;
}

// Checks a data file before it's loaded. { ok, errors: [text], warnings:
// [text], summary: { products: [names], conditions, medications } }.
export function checkBundle(b) {
  const errors = [], warnings = [];
  const summary = { products: [], conditions: 0, medications: 0 };
  if (!isObj(b) || b.format !== FORMAT) {
    return { ok: false, errors: [`This isn't a Quoter data file (it needs "format": "${FORMAT}").`], warnings, summary };
  }
  const condIds = new Set((Array.isArray(b.conditions) ? b.conditions : []).map(c => c && c.id));
  (Array.isArray(b.products) ? b.products : []).forEach((p, i) => {
    const name = isObj(p) ? `${p.carrier || '?'} ${p.product || ''}`.trim() : `Product ${i + 1}`;
    const bad = t => errors.push(`${name}: ${t}`);
    if (!isObj(p)) { bad('not a product.'); return; }
    if (!ID.test(p.id || '')) bad(`its id "${p.id || ''}" needs lowercase letters, numbers and dashes.`);
    if (!p.carrier || !p.product) bad('needs a carrier and a product name.');
    if (!['final_expense', 'term'].includes(p.line)) bad('line must be "final_expense" or "term".');
    if (!Array.isArray(p.classes) || !p.classes.length) { bad('needs at least one class.'); return; }
    const ids = new Set();
    p.classes.forEach(c => {
      if (!isObj(c) || !c.id || !c.name) { bad('each class needs an id and a name.'); return; }
      if (ids.has(c.id)) bad(`class "${c.id}" is listed twice.`);
      ids.add(c.id);
      if (p.line === 'final_expense' && !KINDS.includes(c.kind)) bad(`class "${c.id}" needs a kind: ${KINDS.join(', ')}.`);
      if (p.line === 'term' && !TIERS.includes(c.tier)) warnings.push(`${name}: class "${c.id}" has no tier, so it only shows under Best option.`);
    });
    const tables = tablesOf(p);
    if (!tables.length) bad('has no rates.');
    tables.forEach(([where, cid, t]) => {
      if (!ids.has(cid)) bad(`rates for "${where}" name a class it doesn't have.`);
      if (!isObj(t)) { bad(`rates for "${where}" aren't a table.`); return; }
      Object.keys(t).forEach(sex => {
        if (!['M', 'F', 'U'].includes(sex)) bad(`rates for "${where}": "${sex}" should be M, F or U.`);
        Object.keys(t[sex] || {}).forEach(tob => {
          if (!['NT', 'T', 'ALL'].includes(tob)) bad(`rates for "${where}" ${sex}: "${tob}" should be NT, T or ALL.`);
          Object.entries(t[sex][tob] || {}).forEach(([age, r]) => {
            if (!/^\d{1,3}$/.test(age) || typeof r !== 'number' || !(r >= 0)) bad(`rates for "${where}" ${sex} ${tob} age ${age}: ${JSON.stringify(r)} isn't a rate.`);
          });
        });
      });
    });
    (Array.isArray(p.rules) ? p.rules : []).forEach((r, k) => {
      if (!isObj(r) || !isObj(r.if)) { bad(`rule ${k + 1} needs an "if".`); return; }
      if (r.then !== 'decline' && r.then !== 'refer' && !ids.has(r.then)) bad(`rule ${k + 1} ("${r.note || ''}") goes to "${r.then}", which isn't one of its classes.`);
      const walk = t => {
        if (!isObj(t)) return;
        ['all', 'any'].forEach(x => Array.isArray(t[x]) && t[x].forEach(walk));
        if (t.not) walk(t.not);
        [].concat(t.condition || []).forEach(c => { if (b.conditions && !condIds.has(c)) warnings.push(`${name}: rule ${k + 1} looks at "${c}", which isn't in this file's conditions (fine if it's already loaded).`); });
      };
      walk(r.if);
    });
    (Array.isArray(p.application) ? p.application : []).forEach((q, k) => {
      if (!isObj(q) || !q.id || !q.text) bad(`application question ${k + 1} needs an id and its words.`);
      else if (q.yes && q.yes !== 'decline' && q.yes !== 'refer' && !ids.has(q.yes)) bad(`application question ${q.id} goes to "${q.yes}", which isn't one of its classes.`);
    });
    if (p.eapp && !/^https:\/\//.test(p.eapp)) bad('its e-application link must start with https://.');
    summary.products.push(name);
  });
  (Array.isArray(b.conditions) ? b.conditions : []).forEach((c, i) => {
    if (!isObj(c) || !ID.test(c.id || '') || !c.name) { errors.push(`Condition ${i + 1}: needs an id (lowercase, dashes) and a name.`); return; }
    const qids = new Set();
    (c.questions || []).forEach(q => {
      if (!isObj(q) || !q.id || !q.text || !QTYPES.includes(q.type)) { errors.push(`${c.name}: each question needs an id, its words and a type (${QTYPES.join(', ')}).`); return; }
      if (qids.has(q.id)) errors.push(`${c.name}: question "${q.id}" is listed twice.`);
      qids.add(q.id);
      if (q.type === 'choice' && !(Array.isArray(q.options) && q.options.length)) errors.push(`${c.name}: "${q.text}" needs its choices.`);
    });
    summary.conditions++;
  });
  (Array.isArray(b.medications) ? b.medications : []).forEach((m, i) => {
    if (!isObj(m) || !ID.test(m.id || '') || !m.name) { errors.push(`Medication ${i + 1}: needs an id (lowercase, dashes) and a name.`); return; }
    summary.medications++;
  });
  if (!summary.products.length && !summary.conditions && !summary.medications) errors.push('The file has no products, conditions or medications.');
  return { ok: errors.length === 0, errors, warnings, summary };
}

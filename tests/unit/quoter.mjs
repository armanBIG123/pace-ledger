// The Quoter's engine and data file check, on made-up carriers
// (fixtures/quoter/sample.json: not real carrier data).
import { ageOn, buildFacts, evaluate, faceForBudget, inputProblem, premiumFor, quote, quoteProduct, questionText } from '../../src/quoter/engine.js';
import { checkBundle } from '../../src/quoter/format.js';
import { answeredCount, searchList, tidyAnswers, visibleQuestions } from '../../src/quoter/questions.js';
import data from '../fixtures/quoter/sample.json';

let fails = 0;
const ok = (c, m) => { if (c) console.log('ok', m); else { fails++; console.log('FAIL', m); } };
const catalog = { conditions: data.conditions, medications: data.medications };
const P = id => data.products.find(p => p.id === id);
const today = '2026-12-10';
const base = { line: 'final_expense', face: 20000, coverage: 'best', sex: 'M', state: 'AZ', dob: '1959-08-08', heightIn: 70, weight: 180, nicotine: 'none', conditions: [], medications: [] };
const run = (over = {}) => quote({ ...base, ...over }, data.products, catalog, { today });
const of = (rs, id) => rs.find(r => r.product.id === id);

// ---- ages
ok(ageOn('1959-08-08', today) === 67 && ageOn('1959-08-08', today, 'nearest') === 67, 'age 67 on both bases (birthday 4 months ago)');
ok(ageOn('1959-05-08', today, 'nearest') === 68 && ageOn('1959-05-08', today) === 67, 'nearest birthday rounds up past six months');
ok(ageOn('2030-01-01', today) === null && ageOn('1959-02-30', today) === null, 'no age for a future or impossible birthday');

// ---- premiums
const lvl = P('sample-fe').classes[0];
ok(premiumFor(P('sample-fe'), lvl, { sex: 'M', tob: false, age: 67, face: 20000 }).monthly === 93.5, 'monthly basis: 20 units × 4.55 + 2.50 fee = $93.50');
ok(premiumFor(P('example-gi'), P('example-gi').classes[0], { sex: 'M', tob: false, age: 67, face: 20000 }).monthly === 202.5, 'annual basis: (20 × 111 + 30) × 0.09 = $202.50');
ok(premiumFor(P('sample-fe'), lvl, { sex: 'M', tob: false, age: 90, face: 20000 }) === null, 'no rate past the table');
const fb = faceForBudget(P('sample-fe'), lvl, { sex: 'M', tob: false, age: 67 }, 75);
ok(fb && fb.face === 15500 && fb.monthly <= 75 && premiumFor(P('sample-fe'), lvl, { sex: 'M', tob: false, age: 67, face: 16000 }).monthly > 75, 'a $75 budget buys $15,500 (the most in $500 steps)');

// ---- a healthy client: Level, cheapest first
let rs = run();
ok(rs.length === 2 && rs[0].product.id === 'sample-fe' && rs[1].product.id === 'example-gi', 'final expense products only, cheapest first');
ok(rs[0].status === 'ok' && rs[0].classLabel === 'Level NT' && rs[0].monthly === 93.5, 'healthy: Level NT at $93.50');
ok(rs[1].status === 'ok' && rs[1].classLabel === 'GI NT', 'guaranteed issue: GI NT');
rs = run({ nicotine: 'cigarettes' });
ok(of(rs, 'sample-fe').classLabel === 'Level T' && of(rs, 'sample-fe').monthly > 93.5, 'cigarettes: tobacco rates');
ok(of(run({ nicotine: 'cigars' }), 'sample-fe').classLabel === 'Level NT', 'cigars count as non-tobacco where the carrier says so');

// ---- height and weight
rs = run({ heightIn: '', weight: '' });
ok(of(rs, 'sample-fe').status === 'refer' && of(rs, 'sample-fe').reasons.some(r => /Height and weight/.test(r.text)), 'no height or weight: Refer (the build chart could matter)');
ok(of(rs, 'example-gi').status === 'ok', 'no build chart: no Refer');
rs = run({ weight: 260 });
ok(of(rs, 'sample-fe').status === 'decline' && of(rs, 'sample-fe').reasons.some(r => /260 lb is over the 245 lb limit/.test(r.text)), 'over the build chart: declined, with the limit');

// ---- conditions and medications
rs = run({ conditions: [{ id: 'diabetes', answers: { type: 'type2', insulin: true, insulin_age: 45 } }] });
let r = of(rs, 'sample-fe');
ok(r.status === 'refer' && r.cls.id === 'graded' && r.monthly === 130.5, 'insulin before 50: Graded ($130.50), Refer while the A1c is unknown');
ok(r.reasons.some(x => x.text === 'Insulin started before age 50.') && r.missing.some(m => m.q === 'a1c'), 'Why: the rule, and the A1c question that could change it');
ok(questionText(catalog, r.missing.find(m => m.q === 'a1c')) === 'Diabetes: Latest A1c?', 'the missing question in words');
rs = run({ conditions: [{ id: 'diabetes', answers: { type: 'type2', insulin: true, insulin_age: 60, a1c: 'under-8' } }] });
ok(of(rs, 'sample-fe').status === 'ok' && of(rs, 'sample-fe').cls.id === 'level', 'insulin at 60, A1c under 8: Level, nothing missing');
rs = run({ medications: ['insulin-glargine'] });
r = of(rs, 'sample-fe');
ok(r.status === 'refer' && r.cls.id === 'level' && r.missing.some(m => m.q === 'insulin_age') && r.missing.some(m => m.q === 'a1c'), 'insulin glargine alone: diabetes on insulin assumed; Refer until the age and A1c are in');
ok(buildFacts({ medications: ['insulin-glargine'] }, catalog, today).conditions.get('diabetes').answers.insulin === true, 'the medication answers "On insulin?"');
rs = run({ conditions: [{ id: 'diabetes', answers: { insulin: false, a1c: 'over-11' } }] });
ok(of(rs, 'sample-fe').status === 'decline' && of(rs, 'example-gi').status === 'ok', 'A1c over 11: declined; guaranteed issue still quotes');
ok(rs[0].product.id === 'example-gi', 'declines sort after the quotes');
rs = run({ conditions: [{ id: 'heart-attack', answers: { when: '2025-06-01' } }] });
ok(of(rs, 'sample-fe').cls.id === 'graded', 'heart attack 18 months ago: Graded');
rs = run({ conditions: [{ id: 'heart-attack', answers: { when: '2020-06-01' } }] });
ok(of(rs, 'sample-fe').cls.id === 'level' && of(rs, 'sample-fe').status === 'ok', 'heart attack 6 years ago: Level');

// ---- where, how old, how much
ok(of(run({ state: 'NY' }), 'sample-fe').status === 'unavailable' && /Not sold in NY/.test(of(run({ state: 'NY' }), 'sample-fe').reasons[0].text), 'not sold in NY');
r = of(run({ dob: '', age: 82, face: 25000 }), 'sample-fe');
ok(r.status === 'unavailable' && /face amount \$2,000–\$20,000 at age 82/.test(r.reasons.map(x => x.text).join(' ')), 'age 82: $20,000 most');
ok(of(run({ dob: '', age: 82 }), 'sample-fe').status === 'ok', 'age 82: $20,000 quotes');
ok(of(run({ dob: '', age: 82 }), 'example-gi').status === 'unavailable', 'over the issue ages');
rs = run({ face: '', budget: 75 });
ok(of(rs, 'sample-fe').face === 15500 && of(rs, 'sample-fe').monthly <= 75, 'budget mode: the face amount the budget buys');

// ---- coverage type
rs = run({ coverage: 'graded' });
ok(of(rs, 'sample-fe').cls.id === 'graded' && of(rs, 'example-gi').status === 'decline', 'Graded / modified: graded classes only');
rs = run({ coverage: 'guaranteed' });
ok(of(rs, 'example-gi').status === 'ok' && of(rs, 'sample-fe').status === 'decline', 'Guaranteed issue: GI only');

// ---- the carrier's application (Enhanced underwriting)
r = of(run({ application: { 'sample-fe': { A1: true, A2: false, B1: false } } }), 'sample-fe');
ok(r.status === 'decline' && r.app.answered === 3 && r.app.yes === 1, 'yes to "In a hospital or nursing home?": declined');
r = of(run({ application: { 'sample-fe': { A1: false, A2: false, B1: true } } }), 'sample-fe');
ok(r.cls.id === 'graded' && r.reasons.some(x => /Had a stroke/.test(x.text)), 'yes to a stroke: Graded');

// ---- term
const t = { ...base, line: 'term', term: 20, riskClass: 'best', face: 250000, dob: '', age: 40, rop: false };
rs = quote(t, data.products, catalog, { today });
ok(rs.length === 1 && rs[0].classLabel === 'Preferred Plus NT' && rs[0].monthly === 280, 'term 20: Preferred Plus at $280.00');
ok(quote({ ...t, riskClass: 'preferred' }, data.products, catalog, { today })[0].monthly === 287.5, 'risk class Preferred: $287.50');
ok(quote({ ...t, conditions: [{ id: 'diabetes', answers: {} }] }, data.products, catalog, { today })[0].cls.id === 's', 'diabetes: Standard at best');
ok(quote({ ...t, term: 30 }, data.products, catalog, { today })[0].status === 'unavailable', 'no 30-year term');
ok(quote({ ...t, heightIn: 70, weight: 240 }, data.products, catalog, { today })[0].cls.id === 'p', 'BMI over 32: Preferred');

// ---- the tests themselves
const F = buildFacts({ conditions: [{ id: 'diabetes', answers: { a1c: 'unsure' } }] }, catalog, today);
ok(evaluate({ condition: 'diabetes', q: 'a1c', in: ['over-11'] }, F, 67) === null, '"Not sure" is unknown');
ok(evaluate({ any: [{ condition: 'diabetes', q: 'a1c', eq: 'x' }, { condition: 'diabetes' }] }, F, 67) === true, 'any: one true is enough');
ok(evaluate({ all: [{ condition: 'diabetes', q: 'a1c', eq: 'x' }, { condition: 'copd' }] }, F, 67) === false, 'all: one false is enough');
ok(evaluate({ not: { condition: 'copd' } }, F, 67) === true && evaluate({ age: { gte: 60 } }, F, 67) === true, 'not, and age');

// ---- before quoting
ok(inputProblem({}) === 'Pick male or female.' && inputProblem({ sex: 'F', state: 'TX', age: 70 }) === 'Enter a face amount or a monthly premium.', 'what is missing, in words');
ok(inputProblem({ sex: 'F', state: 'TX', age: 70, budget: 60 }) === '', 'ready with a budget');

// ---- questions
const dia = data.conditions.find(c => c.id === 'diabetes');
ok(visibleQuestions(dia, {}).length === 3 && visibleQuestions(dia, { insulin: true }).length === 4, '"How old when insulin started?" shows only when on insulin');
ok(JSON.stringify(answeredCount(dia, { type: 'type2', insulin: false })) === '{"answered":2,"total":3}', 'answered count');
ok(!('insulin_age' in tidyAnswers(dia, { insulin: false, insulin_age: 40 })), 'answers to hidden questions are dropped');
ok(searchList(data.medications, 'lant')[0].id === 'insulin-glargine' && searchList(data.medications, 'lant')[0].matched === 'Lantus', 'finds a medication by brand');
ok(searchList(data.conditions, 'emphy')[0].id === 'copd', 'finds a condition by another name');

// ---- the data file check
let c = checkBundle(data);
ok(c.ok && c.summary.products.length === 3 && c.summary.conditions === 3 && c.summary.medications === 3, 'the sample file passes: 3 products, 3 conditions, 3 medications');
c = checkBundle({ format: 'nope' });
ok(!c.ok && /isn't a Quoter data file/.test(c.errors[0]), 'another file: refused');
const broken = JSON.parse(JSON.stringify(data));
broken.products[0].rules.push({ if: { condition: 'copd' }, then: 'premier' });
broken.products[0].rates.level.M.NT['60'] = 'cheap';
broken.products[1].id = 'Example GI';
c = checkBundle(broken);
ok(!c.ok && c.errors.some(e => /goes to "premier"/.test(e)) && c.errors.some(e => /age 60: "cheap"/.test(e)) && c.errors.some(e => /needs lowercase/.test(e)), 'mistakes are named: a class it lacks, a bad rate, a bad id');

console.log(fails ? `${fails} FAILED` : 'ALL QUOTER UNIT TESTS PASSED');
process.exit(fails ? 1 : 0);

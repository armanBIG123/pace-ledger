// The Quoter (Elite Financial Services, and super admins): final expense
// and term quotes with underwriting. The client's details on the left,
// health and medications in the middle, each carrier's class and premium
// on the right. Worked out in the app (quoter/engine.js) from the carrier
// data in the database (data/quoter.js); estimates for agents only.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Database, RotateCcw } from 'lucide-react';
import { PageHead } from '../components/ui.jsx';
import { isGalaxyAdmin } from '../lib/roles.js';
import { US_STATES as STATE_NAMES } from '../licensing.js';
import { dollars, FE_COVERAGE, inputProblem, money, NICOTINE, quote, TERM_CLASSES, TERM_LENGTHS, US_STATES } from '../quoter/engine.js';
import { fetchMyCarrierNumbers, fetchQuoterData } from '../data/quoter.js';
import { ConditionQuestions, HealthPanel } from './quoter/health.jsx';
import { CompareModal, EnhancedModal, ResultsPanel, WhyModal } from './quoter/results.jsx';
import { CarrierDataModal } from './quoter/carrierData.jsx';

const STATE_NAME = Object.fromEntries(US_STATES.map((c, i) => [c, STATE_NAMES[i]]));
const blankForm = () => ({ face: '', budget: '', coverage: 'best', term: 20, rop: false, riskClass: 'best', sex: '', state: '', mm: '', dd: '', yyyy: '', age: '', ft: '', inch: '', weight: '', nicotine: 'none' });
const blank = () => ({ line: 'final_expense', form: blankForm(), conditions: [], medications: [], application: {}, quoted: false, onlyMine: null });
const digits = (v, n) => String(v || '').replace(/\D/g, '').slice(0, n);
const amount = v => String(v || '').replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1');
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

// What's on the screen stays while you visit other tabs (not after a reload,
// and not for someone else signing in on this device).
let kept = null; // { userId, st }

export function QuoterBody({ user }) {
  const admin = isGalaxyAdmin(user);
  const [data, setData] = useState(null);
  const [numbers, setNumbers] = useState({});
  const [st, setSt] = useState(() => (kept && kept.userId === user.id ? kept.st : blank()));
  const stRef = useRef(st);
  stRef.current = st;
  useEffect(() => () => { kept = { userId: user.id, st: stRef.current }; }, [user.id]);
  const [asking, setAsking] = useState(null); // { id, q }
  const [why, setWhy] = useState(null); // product id
  const [enhanced, setEnhanced] = useState(null); // product id
  const [comparing, setComparing] = useState(false);
  const [compare, setCompare] = useState([]);
  const [problem, setProblem] = useState('');
  const [dataOpen, setDataOpen] = useState(false);
  const mmRef = useRef(null), ddRef = useRef(null), yyRef = useRef(null);
  const today = todayStr();

  const reload = fresh => fetchQuoterData({ fresh }).then(setData);
  useEffect(() => {
    reload(false);
    fetchMyCarrierNumbers(user.id).then(setNumbers);
  }, [user.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const f = st.form;
  const setForm = patch => { setSt(s => ({ ...s, form: { ...s.form, ...patch } })); setProblem(''); };
  const catalog = useMemo(() => ({ conditions: (data && data.conditions) || [], medications: (data && data.medications) || [] }), [data]);
  // Agents see the products that are on; super admins see every one.
  const products = useMemo(() => ((data && data.products) || []).filter(p => admin || p._active !== false), [data, admin]);
  const lineProducts = products.filter(p => p.line === st.line);

  // Carriers they're appointed with (their writing numbers in Contracting).
  const have = Object.keys(numbers || {}).filter(k => String(numbers[k] || '').trim()).map(k => k.toLowerCase());
  const notMine = p => !!p.appointment && have.length > 0 && !have.includes(String(p.appointment).toLowerCase());
  const canFilter = have.length > 0 && lineProducts.some(notMine);
  const onlyMine = st.onlyMine === null ? !admin : st.onlyMine;

  const dob = f.yyyy.length === 4 && f.mm && f.dd ? `${f.yyyy}-${f.mm.padStart(2, '0')}-${f.dd.padStart(2, '0')}` : '';
  const face = Number(f.face) > 0 ? Number(f.face) : null;
  const input = useMemo(() => ({
    line: st.line, face, budget: face ? null : (Number(f.budget) > 0 ? Number(f.budget) : null), coverage: f.coverage,
    term: Number(f.term), rop: !!f.rop, riskClass: f.riskClass, sex: f.sex, state: f.state, dob, age: dob ? '' : f.age,
    heightIn: f.ft ? Number(f.ft) * 12 + (Number(f.inch) || 0) : null, weight: Number(f.weight) > 0 ? Number(f.weight) : null,
    nicotine: f.nicotine, conditions: st.conditions, medications: st.medications, application: st.application,
  }), [st, f, face, dob]);

  const all = useMemo(() => (st.quoted && !inputProblem(input) ? quote(input, lineProducts, catalog, { today }) : []), [st.quoted, input, lineProducts, catalog, today]); // eslint-disable-line react-hooks/exhaustive-deps
  const results = canFilter && onlyMine ? all.filter(r => !notMine(r.product)) : all;
  const hidden = all.length - results.length;
  const liveProblem = st.quoted ? inputProblem(input) : '';

  function getQuote(e) {
    e.preventDefault();
    const p = inputProblem(input);
    setProblem(p);
    if (!p) setSt(s => ({ ...s, quoted: true }));
  }
  function clearAll() { setSt(s => ({ ...blank(), line: s.line })); setCompare([]); setProblem(''); }

  const shownAge = all.find(r => r.age !== null) ? all.find(r => r.age !== null).age : f.age;
  const summary = [f.sex === 'M' ? 'Male' : f.sex === 'F' ? 'Female' : '', shownAge !== '' && shownAge != null ? `age ${shownAge}` : '', STATE_NAME[f.state] || f.state,
    face ? dollars(face) : input.budget ? `${money(input.budget)}/mo budget` : ''].filter(Boolean).join(', ');
  const empty = data === null ? 'Loading the carriers…' : data.error ? data.error
    : !lineProducts.length ? `No ${st.line === 'term' ? 'term' : 'final expense'} carriers loaded yet.${admin ? ' Add them from Carrier data.' : ' A super admin adds them.'}` : '';

  const whyRow = why ? all.find(r => r.product.id === why) : null;
  const enhancedProduct = enhanced ? lineProducts.find(p => p.id === enhanced) : null;
  const askingCond = asking ? catalog.conditions.find(c => c.id === asking.id) : null;
  // What the medications already say about a condition (insulin → "On insulin?" yes).
  const impliedFor = id => Object.assign({}, ...st.medications.map(mid => (((catalog.medications.find(m => m.id === mid) || {}).sets || {})[id]) || {}));

  return (
    <div className="tr-quoter">
      <PageHead title="Quoter" sub="Final expense and term quotes with underwriting, for agents. The carrier makes the final decision.">
        {admin ? <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={() => setDataOpen(true)}><Database size={14} aria-hidden="true" /> Carrier data</button> : null}
      </PageHead>
      <div className="tr-seg tr-q-lines" role="tablist" aria-label="Kind of coverage">
        {[['final_expense', 'Final Expense'], ['term', 'Term']].map(([v, l]) => (
          <button key={v} type="button" role="tab" aria-selected={st.line === v} className={st.line === v ? 'tr-seg-on' : ''}
            onClick={() => { setSt(s => ({ ...s, line: v })); setCompare([]); }}>{l}</button>
        ))}
      </div>

      <div className="tr-q-grid">
        <form className="tr-card tr-q-card tr-q-form" onSubmit={getQuote} noValidate aria-labelledby="tr-q-cov-h">
          <h3 className="tr-h3" id="tr-q-cov-h">Coverage</h3>
          {st.line === 'term' ? (
            <div className="tr-q-two">
              <label className="tr-field"><span>Term length</span>
                <select value={f.term} onChange={e => setForm({ term: Number(e.target.value) })}>{TERM_LENGTHS.map(t => <option key={t} value={t}>{t} years</option>)}</select>
              </label>
              <label className="tr-q-check-line"><input type="checkbox" checked={!!f.rop} onChange={e => setForm({ rop: e.target.checked })} /> Return of premium</label>
            </div>
          ) : null}
          <div className="tr-q-two tr-q-or">
            <label className="tr-field"><span>Face amount</span>
              <span className="tr-q-money"><span aria-hidden="true">$</span><input inputMode="decimal" value={f.face} placeholder={st.line === 'term' ? '250,000' : '20,000'}
                onChange={e => setForm({ face: amount(e.target.value), budget: '' })} /></span>
            </label>
            <span className="tr-q-or-word">or</span>
            <label className="tr-field"><span>Monthly premium</span>
              <span className="tr-q-money"><span aria-hidden="true">$</span><input inputMode="decimal" value={f.budget} placeholder="75"
                onChange={e => setForm({ budget: amount(e.target.value), face: '' })} /></span>
            </label>
          </div>
          {st.line === 'term' ? (
            <label className="tr-field"><span>Risk class</span>
              <select value={f.riskClass} onChange={e => setForm({ riskClass: e.target.value })}>{TERM_CLASSES.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
              <small className="tr-field-hint">An estimate; the carrier confirms the class.</small>
            </label>
          ) : (
            <label className="tr-field"><span>Coverage type</span>
              <select value={f.coverage} onChange={e => setForm({ coverage: e.target.value })}>{FE_COVERAGE.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
            </label>
          )}

          <h3 className="tr-h3 tr-q-sub">About the client</h3>
          <div className="tr-q-two">
            <div className="tr-field"><span id="tr-q-sex">Sex</span>
              <div className="tr-seg tr-q-sex" role="radiogroup" aria-labelledby="tr-q-sex">
                {[['M', 'Male'], ['F', 'Female']].map(([v, l]) => (
                  <button key={v} type="button" role="radio" aria-checked={f.sex === v} className={f.sex === v ? 'tr-seg-on' : ''} onClick={() => setForm({ sex: v })}>{l}</button>
                ))}
              </div>
            </div>
            <label className="tr-field"><span>State</span>
              <select value={f.state} onChange={e => setForm({ state: e.target.value })}>
                <option value="">Pick a state</option>
                {US_STATES.map(c => <option key={c} value={c}>{STATE_NAME[c]}</option>)}
              </select>
            </label>
          </div>
          <div className="tr-field">
            <span id="tr-q-dob">Birthday</span>
            <div className="tr-q-dob" role="group" aria-labelledby="tr-q-dob">
              <input ref={mmRef} inputMode="numeric" placeholder="mm" aria-label="Birth month" value={f.mm} onChange={e => { const v = digits(e.target.value, 2); setForm({ mm: v, age: '' }); if (v.length === 2 && ddRef.current) ddRef.current.focus(); }} />
              <input ref={ddRef} inputMode="numeric" placeholder="dd" aria-label="Birth day" value={f.dd} onChange={e => { const v = digits(e.target.value, 2); setForm({ dd: v, age: '' }); if (v.length === 2 && yyRef.current) yyRef.current.focus(); }} />
              <input ref={yyRef} inputMode="numeric" placeholder="yyyy" aria-label="Birth year" className="tr-q-yyyy" value={f.yyyy} onChange={e => setForm({ yyyy: digits(e.target.value, 4), age: '' })} />
              <span className="tr-q-or-age">
                <span className="tr-q-or-word">or</span>
                <input inputMode="numeric" placeholder="Age" aria-label="Age" className="tr-q-age" value={f.age} onChange={e => setForm({ age: digits(e.target.value, 3), mm: '', dd: '', yyyy: '' })} />
              </span>
            </div>
          </div>
          <div className="tr-field">
            <span id="tr-q-build">Height and weight <small className="tr-q-opt-label">(optional)</small></span>
            <div className="tr-q-build" role="group" aria-labelledby="tr-q-build">
              <label><input inputMode="numeric" value={f.ft} onChange={e => setForm({ ft: digits(e.target.value, 1) })} aria-label="Feet" /><span>ft</span></label>
              <label><input inputMode="numeric" value={f.inch} onChange={e => setForm({ inch: digits(e.target.value, 2) })} aria-label="Inches" /><span>in</span></label>
              <label className="tr-q-lbs"><input inputMode="numeric" value={f.weight} onChange={e => setForm({ weight: digits(e.target.value, 3) })} aria-label="Weight in pounds" /><span>lb</span></label>
            </div>
          </div>
          <label className="tr-field"><span>Nicotine use</span>
            <select value={f.nicotine} onChange={e => setForm({ nicotine: e.target.value })}>{NICOTINE.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
          </label>
          <button type="submit" className="tr-btn tr-btn-brass tr-q-go">Get quote</button>
          <button type="button" className="tr-link-btn tr-q-clear" onClick={clearAll}><RotateCcw size={12} aria-hidden="true" /> Clear everything</button>
        </form>

        <HealthPanel catalog={catalog} conditions={st.conditions} medications={st.medications}
          onConditions={list => setSt(s => ({ ...s, conditions: list }))} onMedications={list => setSt(s => ({ ...s, medications: list }))}
          onAsk={(id, q = null) => setAsking({ id, q })} impliedFor={impliedFor} />

        <ResultsPanel state={st.quoted ? 'quoted' : 'new'} results={results} summary={summary} budgetMode={!face && !!input.budget}
          problem={problem || liveProblem} empty={empty}
          mine={{ can: canFilter, on: onlyMine, hidden: onlyMine ? hidden : 0, set: v => setSt(s => ({ ...s, onlyMine: v })), notMine: p => !onlyMine && notMine(p) }}
          compare={compare} onCompare={id => setCompare(c => (c.includes(id) ? c.filter(x => x !== id) : [...c, id].slice(-3)))}
          onOpenCompare={() => setComparing(true)} onWhy={r => setWhy(r.product.id)} onEnhanced={p => setEnhanced(p.id)} />
      </div>
      <p className="tr-q-fine">Estimates for agent use only. Premiums and eligibility depend on the carrier's underwriting, the full application and current filings. Not an offer of coverage; check the carrier's guide before presenting.</p>

      {askingCond ? (
        <ConditionQuestions key={`${asking.id}-${asking.q || ''}`} condition={askingCond} startAt={asking.q}
          answers={{ ...impliedFor(asking.id), ...((st.conditions.find(c => c.id === asking.id) || {}).answers || {}) }}
          onChange={answers => setSt(s => ({ ...s, conditions: s.conditions.some(c => c.id === asking.id)
            ? s.conditions.map(c => (c.id === asking.id ? { ...c, answers } : c)) : [...s.conditions, { id: asking.id, answers }] }))}
          onClose={() => setAsking(null)} />
      ) : null}
      {whyRow ? <WhyModal r={whyRow} catalog={catalog} onClose={() => setWhy(null)} onAsk={(id, q) => { setWhy(null); setAsking({ id, q }); }} /> : null}
      {enhancedProduct ? (
        <EnhancedModal product={enhancedProduct} input={input} catalog={catalog} today={today} onClose={() => setEnhanced(null)}
          onSave={ans => { setSt(s => ({ ...s, application: { ...s.application, [enhancedProduct.id]: ans } })); setEnhanced(null); }} />
      ) : null}
      {comparing ? <CompareModal rows={compare.map(id => all.find(r => r.product.id === id)).filter(Boolean)} onClose={() => setComparing(false)} /> : null}
      {dataOpen ? <CarrierDataModal onClose={() => setDataOpen(false)} onChanged={() => reload(true)} /> : null}
    </div>
  );
}

// The Quoter's results: each carrier product with its class and monthly
// premium, cheapest first; Why (what decided it, and the answers that could
// change it), Enhanced underwriting (the carrier's own application
// questions), Compare and E-App.
import { useMemo, useState } from 'react';
import { ChevronDown, ExternalLink, HelpCircle, ShieldCheck } from 'lucide-react';
import { Modal } from '../../components/ui.jsx';
import { dollars, money, questionText, quoteProduct } from '../../quoter/engine.js';

const KIND_WORDS = { level: 'Level: the full amount from day one.', graded: 'Graded: part of the amount in the first years.', modified: 'Modified: premiums back (plus interest) in the first years.', guaranteed: 'Guaranteed issue: no health questions; limited benefit in the first years.' };

function ResultRow({ r, budgetMode, compared, onCompare, onWhy, onEnhanced, notAppointed }) {
  const [open, setOpen] = useState(false);
  const p = r.product;
  const detailsId = `tr-q-det-${p.id}`;
  return (
    <li className={`tr-q-row ${r.status === 'refer' ? 'tr-q-row-refer' : ''}`}>
      <div className="tr-q-row-main">
        <div className="tr-q-row-name">
          <span className="tr-q-carrier">{p.carrier}</span>
          <span className="tr-q-product">{p.product}</span>
        </div>
        <span className="tr-q-class">{r.classLabel}</span>
        <span className="tr-q-price">{money(r.monthly)}<small> /mo</small>{budgetMode ? <span className="tr-q-face">{dollars(r.face)} coverage</span> : null}</span>
      </div>
      {r.status === 'refer' ? (
        <p className="tr-q-refer"><span className="tr-q-dot" aria-hidden="true" />Refer: more answers could change this · <button type="button" className="tr-link-btn tr-q-inline" onClick={() => onWhy(r)}>Why?</button></p>
      ) : null}
      {p._active === false ? <p className="tr-q-tag">Turned off for agents</p> : null}
      {notAppointed ? <p className="tr-q-tag">You don't have a writing number for {p.carrier} yet</p> : null}
      <div className="tr-q-acts">
        {r.app ? (
          <button type="button" className={`tr-btn tr-btn-sm ${r.app.answered ? 'tr-btn-ghost' : 'tr-q-ink'}`} onClick={() => onEnhanced(p)}>
            <ShieldCheck size={14} aria-hidden="true" /> Enhanced underwriting{r.app.answered ? ` · ${r.app.answered}/${r.app.total}` : ''}
          </button>
        ) : null}
        <label className="tr-q-compare"><input type="checkbox" checked={compared} onChange={() => onCompare(p.id)} /> Compare</label>
        {p.eapp ? <a className="tr-q-eapp" href={p.eapp} target="_blank" rel="noopener noreferrer">E-App <ExternalLink size={12} aria-hidden="true" /></a> : null}
        <button type="button" className="tr-icon-btn tr-q-more" aria-expanded={open} aria-controls={detailsId} aria-label={`Details for ${p.carrier} ${p.product}`} onClick={() => setOpen(o => !o)}>
          <ChevronDown size={16} aria-hidden="true" />
        </button>
      </div>
      {open ? (
        <div className="tr-q-details" id={detailsId}>
          <dl>
            <div><dt>Coverage</dt><dd>{dollars(r.face)}</dd></div>
            <div><dt>Monthly</dt><dd>{money(r.monthly)}</dd></div>
            <div><dt>Yearly</dt><dd>{money(r.annual)}</dd></div>
            <div><dt>Age used</dt><dd>{r.age}{p.ageBasis === 'nearest' ? ' (nearest birthday)' : ''}</dd></div>
          </dl>
          {r.cls && (r.cls.desc || KIND_WORDS[r.cls.kind]) ? <p>{r.cls.desc || KIND_WORDS[r.cls.kind]}</p> : null}
          {p.notes ? <p>{p.notes}</p> : null}
          {r.reasons.filter(x => x.kind !== 'refer').length ? (
            <ul>{r.reasons.filter(x => x.kind !== 'refer').map(x => <li key={x.text}>{x.text}</li>)}</ul>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

// Declined, or not offered for this client: a closed list with the reasons.
function OutList({ title, rows }) {
  if (!rows.length) return null;
  return (
    <details className="tr-q-out">
      <summary>{title} ({rows.length})</summary>
      <ul>
        {rows.map(r => (
          <li key={r.product.id}>
            <strong>{r.product.carrier}</strong> {r.product.product}
            <span>{r.reasons.map(x => x.text).join(' ') || 'Not eligible.'}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

export function ResultsPanel({ state, results, summary, budgetMode, problem, empty, mine, compare, onCompare, onOpenCompare, onWhy, onEnhanced }) {
  const shown = results.filter(r => r.status === 'ok' || r.status === 'refer');
  const declined = results.filter(r => r.status === 'decline');
  const unavailable = results.filter(r => r.status === 'unavailable');
  return (
    <section className="tr-card tr-q-card tr-q-results" aria-labelledby="tr-q-results-h" aria-live="polite">
      <h3 className="tr-sr-only" id="tr-q-results-h">Quotes</h3>
      {empty ? <p className="tr-empty">{empty}</p>
        : problem ? <p className="tr-q-problem" role="alert">{problem}</p>
          : state !== 'quoted' ? <p className="tr-empty">Enter the client's details and press <strong>Get quote</strong>.</p> : (
            <>
              <div className="tr-q-summary">
                <span>{summary}</span>
                {mine.can ? (
                  <label className="tr-q-mine"><input type="checkbox" checked={mine.on} onChange={e => mine.set(e.target.checked)} /> Only carriers I'm appointed with{mine.hidden ? ` (${mine.hidden} hidden)` : ''}</label>
                ) : null}
              </div>
              {shown.length ? (
                <>
                  <div className="tr-q-head" aria-hidden="true"><span>Carrier</span><span>Class</span><span>Monthly</span></div>
                  <ul className="tr-q-list">
                    {shown.map(r => (
                      <ResultRow key={r.product.id} r={r} budgetMode={budgetMode} compared={compare.includes(r.product.id)} onCompare={onCompare}
                        onWhy={onWhy} onEnhanced={onEnhanced} notAppointed={mine.notMine(r.product)} />
                    ))}
                  </ul>
                </>
              ) : <p className="tr-empty">No carrier quotes this client as entered. The reasons are below.</p>}
              <OutList title="Not eligible" rows={declined} />
              <OutList title="Not offered for this client" rows={unavailable} />
              {compare.length > 1 ? (
                <div className="tr-q-comparebar">
                  <span>{compare.length} picked</span>
                  <button type="button" className="tr-btn tr-btn-brass tr-btn-sm" onClick={onOpenCompare}>Compare {compare.length}</button>
                </div>
              ) : null}
            </>
          )}
    </section>
  );
}

// Why a carrier came out as it did, and the answers that could change it.
export function WhyModal({ r, catalog, onAsk, onClose }) {
  const decided = r.reasons.filter(x => x.kind !== 'refer');
  const open = r.reasons.filter(x => x.kind === 'refer');
  return (
    <Modal onClose={onClose} labelledBy="tr-q-why-h" className="tr-q-why">
      <h3 className="tr-h3" id="tr-q-why-h" style={{ margin: 0 }}><HelpCircle size={16} aria-hidden="true" /> {r.product.carrier} {r.product.product}</h3>
      <p className="tr-subtitle">{r.classLabel} at {money(r.monthly)} a month, as answered so far.</p>
      {decided.length ? (<><h4 className="tr-h4">What set this</h4><ul>{decided.map(x => <li key={x.text}>{x.text}</li>)}</ul></>) : null}
      <h4 className="tr-h4">What could change it</h4>
      <ul>{open.map(x => <li key={x.text}>{x.text}</li>)}</ul>
      {r.missing.length ? (
        <>
          <p className="tr-field-hint">Answer these and the quote updates:</p>
          <ul className="tr-q-why-ask">
            {r.missing.map(m => (
              <li key={`${m.condition || 'build'}-${m.q || ''}`}>
                <span>{questionText(catalog, m)}</span>
                {m.condition ? <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={() => onAsk(m.condition, m.q)}>Answer</button> : <small>Enter it under About the client.</small>}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {r.app ? <p className="tr-field-hint">Or check {r.product.carrier}'s own questions with Enhanced underwriting.</p> : null}
      <div className="tr-form-actions"><button type="button" className="tr-btn tr-btn-ghost" onClick={onClose}>Close</button></div>
    </Modal>
  );
}

// The carrier's own application health questions, Yes or No each. The
// result with these answers shows as you go.
export function EnhancedModal({ product, input, catalog, today, onSave, onClose }) {
  const qs = product.application || [];
  const [ans, setAns] = useState(() => ({ ...((input.application || {})[product.id] || {}) }));
  const answered = qs.filter(q => ans[q.id] === true || ans[q.id] === false).length;
  const preview = useMemo(() => quoteProduct(product, { ...input, application: { ...(input.application || {}), [product.id]: ans } }, catalog, { today }), [product, input, catalog, today, ans]);
  const sections = [];
  qs.forEach(q => {
    const s = q.section || '';
    const last = sections[sections.length - 1];
    if (last && last.title === s) last.qs.push(q); else sections.push({ title: s, qs: [q] });
  });
  const set = (id, v) => setAns(a => ({ ...a, [id]: v }));
  const result = preview.status === 'decline' ? `Declined: ${(preview.reasons.find(x => x.kind === 'decline') || preview.reasons.find(x => x.kind === 'build') || preview.reasons[0] || {}).text || 'not eligible'}`
    : preview.status === 'unavailable' ? 'Not offered for this client.'
      : `${preview.classLabel} at ${money(preview.monthly)} a month${preview.status === 'refer' ? ' (some answers still open)' : ''}`;
  return (
    <Modal onClose={onClose} labelledBy="tr-q-enh-h" className="tr-q-enh">
      <div className="tr-row-head">
        <h3 className="tr-h3" id="tr-q-enh-h" style={{ margin: 0 }}>{product.carrier}: {product.product}</h3>
        <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={onClose}>Close</button>
      </div>
      <div className="tr-q-enh-top">
        <span>{answered} of {qs.length} answered</span>
        <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={() => setAns(a => { const n = { ...a }; qs.forEach(q => { if (n[q.id] !== true && n[q.id] !== false) n[q.id] = false; }); return n; })}>No to all remaining</button>
      </div>
      <div className="tr-q-enh-body">
        {sections.map(s => (
          <div key={s.title || 'q'} className="tr-q-enh-sec">
            {s.title ? <h4 className="tr-h4">{s.title}</h4> : null}
            {s.qs.map(q => (
              <div key={q.id} className="tr-q-enh-q" role="group" aria-labelledby={`tr-q-enh-${q.id}`}>
                <p id={`tr-q-enh-${q.id}`}>{q.text}</p>
                <div className="tr-q-yesno">
                  <button type="button" className={`tr-q-opt ${ans[q.id] === true ? 'tr-q-opt-on' : ''}`} aria-pressed={ans[q.id] === true} onClick={() => set(q.id, true)}>Yes</button>
                  <button type="button" className={`tr-q-opt ${ans[q.id] === false ? 'tr-q-opt-on' : ''}`} aria-pressed={ans[q.id] === false} onClick={() => set(q.id, false)}>No</button>
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>
      <div className="tr-q-enh-foot">
        <p className={`tr-q-enh-result tr-q-enh-${preview.status}`} aria-live="polite">{result}</p>
        <small>Guidance only. The carrier makes the final decision.</small>
        <button type="button" className="tr-btn tr-q-ink" onClick={() => onSave(ans)}>Check underwriting</button>
      </div>
    </Modal>
  );
}

// Side by side.
export function CompareModal({ rows, onClose }) {
  const line = (label, f) => <tr><th scope="row">{label}</th>{rows.map(r => <td key={r.product.id}>{f(r)}</td>)}</tr>;
  return (
    <Modal onClose={onClose} labelledBy="tr-q-cmp-h" className="tr-q-cmp">
      <div className="tr-row-head">
        <h3 className="tr-h3" id="tr-q-cmp-h" style={{ margin: 0 }}>Compare</h3>
        <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={onClose}>Close</button>
      </div>
      <div className="tr-table-wrap">
        <table className="tr-table tr-q-cmp-table">
          <thead><tr><th><span className="tr-sr-only">Detail</span></th>{rows.map(r => <th key={r.product.id} scope="col">{r.product.carrier}<small>{r.product.product}</small></th>)}</tr></thead>
          <tbody>
            {line('Class', r => r.classLabel || '—')}
            {line('Monthly', r => money(r.monthly) || '—')}
            {line('Yearly', r => money(r.annual) || '—')}
            {line('Coverage', r => dollars(r.face) || '—')}
            {line('How it pays', r => (r.cls && (r.cls.desc || KIND_WORDS[r.cls.kind])) || '—')}
            {line('Status', r => (r.status === 'refer' ? 'Refer: more answers could change it' : r.status === 'ok' ? 'Qualifies as answered' : r.reasons.map(x => x.text).join(' ')))}
            {line('E-App', r => (r.product.eapp ? <a href={r.product.eapp} target="_blank" rel="noopener noreferrer">Open</a> : '—'))}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}

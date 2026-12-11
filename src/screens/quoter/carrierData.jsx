// Super admins: the Quoter's carrier data. Load a data file (made from the
// carriers' rate books, guides and applications), see what's loaded, turn a
// product off for agents, or remove it. The data stays in PaceLedger's
// database; PaceLedger's code is public, so it never goes there.
import { useEffect, useRef, useState } from 'react';
import { Database, FileUp, Lock, Trash2 } from 'lucide-react';
import { Modal } from '../../components/ui.jsx';
import { askConfirm } from '../../components/confirm.jsx';
import { checkBundle } from '../../quoter/format.js';
import { fetchQuoterData, loadQuoterBundle, setQuoterProduct } from '../../data/quoter.js';

const LINE = { final_expense: 'Final expense', term: 'Term' };
const day = at => (at ? new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '');

export function CarrierDataModal({ onClose, onChanged }) {
  const [data, setData] = useState(null);
  const [file, setFile] = useState(null); // { name, bundle, check } or { name, error }
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null); // { tone, text }
  const input = useRef(null);
  const refresh = () => fetchQuoterData({ fresh: true }).then(setData);
  useEffect(() => { refresh(); }, []);

  async function choose(e) {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    setMsg(null);
    if (!f) return;
    let bundle;
    try { bundle = JSON.parse(await f.text()); } catch { setFile({ name: f.name, error: "That file isn't readable as a Quoter data file (it should be the .json file Claude made)." }); return; }
    setFile({ name: f.name, bundle, check: checkBundle(bundle) });
  }
  async function load() {
    if (!file || !file.check || !file.check.ok) return;
    setBusy('load');
    const res = await loadQuoterBundle(file.bundle);
    setBusy('');
    if (!res.ok) { setMsg({ tone: 'error', text: res.error }); return; }
    const c = res.counts || {};
    const parts = [c.products ? `${c.products} product${c.products === 1 ? '' : 's'}` : '', c.conditions ? `${c.conditions} condition${c.conditions === 1 ? '' : 's'}` : '', c.medications ? `${c.medications} medication${c.medications === 1 ? '' : 's'}` : ''].filter(Boolean);
    setMsg({ tone: 'ok', text: `Loaded ${parts.join(', ')}.` });
    setFile(null);
    await refresh();
    onChanged();
  }
  async function toggle(p) {
    setBusy(p.id);
    const res = await setQuoterProduct(p.id, { active: !p._active });
    setBusy('');
    if (!res.ok) { setMsg({ tone: 'error', text: res.error }); return; }
    await refresh(); onChanged();
  }
  async function remove(p) {
    const ok = await askConfirm({ title: `Remove ${p.carrier} ${p.product}?`, body: 'Agents stop seeing it right away. Load its data file again to bring it back.', confirmLabel: 'Remove', danger: true });
    if (!ok) return;
    setBusy(p.id);
    const res = await setQuoterProduct(p.id, { remove: true });
    setBusy('');
    if (!res.ok) { setMsg({ tone: 'error', text: res.error }); return; }
    await refresh(); onChanged();
  }

  const products = (data && data.products) || [];
  return (
    <Modal onClose={onClose} labelledBy="tr-q-data-h" className="tr-q-data">
      <div className="tr-row-head">
        <h3 className="tr-h3" id="tr-q-data-h" style={{ margin: 0 }}><Database size={16} aria-hidden="true" /> Carrier data</h3>
        <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={onClose}>Close</button>
      </div>
      <p className="tr-q-private"><Lock size={13} aria-hidden="true" /> Kept in your PaceLedger database, readable only by people with the Quoter on and super admins. It never goes in PaceLedger's code, which is public.</p>

      <div className="tr-q-load">
        <div>
          <strong>Load a data file</strong>
          <p className="tr-field-hint">The .json file Claude makes from a carrier's rate book, underwriting guide and application. Loading a product again replaces it.</p>
        </div>
        <input ref={input} type="file" accept=".json,application/json" className="tr-sr-only" id="tr-q-file" onChange={choose} />
        <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={() => input.current && input.current.click()}><FileUp size={14} aria-hidden="true" /> Choose file</button>
      </div>
      {file ? (
        <div className={`tr-q-check ${file.error || (file.check && !file.check.ok) ? 'tr-q-check-bad' : ''}`}>
          <strong>{file.name}</strong>
          {file.error ? <p>{file.error}</p> : (
            <>
              {file.check.summary.products.length ? <p>Products: {file.check.summary.products.join(', ')}</p> : null}
              {file.check.summary.conditions || file.check.summary.medications
                ? <p>{file.check.summary.conditions} conditions, {file.check.summary.medications} medications</p> : null}
              {file.check.errors.length ? (
                <><p>Fix these before loading:</p><ul>{file.check.errors.slice(0, 12).map(e => <li key={e}>{e}</li>)}</ul>{file.check.errors.length > 12 ? <p>…and {file.check.errors.length - 12} more.</p> : null}</>
              ) : null}
              {file.check.warnings.length ? <ul className="tr-q-warn">{file.check.warnings.slice(0, 6).map(w => <li key={w}>{w}</li>)}</ul> : null}
            </>
          )}
          <div className="tr-form-actions">
            <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={() => setFile(null)} disabled={busy === 'load'}>Cancel</button>
            {file.check && file.check.ok ? <button type="button" className="tr-btn tr-btn-brass tr-btn-sm" onClick={load} disabled={busy === 'load'}>{busy === 'load' ? 'Loading…' : 'Load it'}</button> : null}
          </div>
        </div>
      ) : null}
      {msg ? <div className={msg.tone === 'ok' ? 'tr-q-ok' : 'tr-error'} role={msg.tone === 'ok' ? 'status' : 'alert'}>{msg.text}</div> : null}

      <h4 className="tr-h4">Loaded</h4>
      {data === null ? <p className="tr-empty">Loading…</p> : data.error ? <p className="tr-error">{data.error}</p> : (
        <>
          {products.length ? (
            <ul className="tr-q-loaded">
              {products.map(p => (
                <li key={p.id}>
                  <div>
                    <strong>{p.carrier}</strong> {p.product}
                    <small>{LINE[p.line] || p.line} · {(p.classes || []).length} class{(p.classes || []).length === 1 ? '' : 'es'} · {(p.rules || []).length} rules · {(p.application || []).length} application questions{p._updatedAt ? ` · ${day(p._updatedAt)}` : ''}</small>
                  </div>
                  <label className="tr-switch">
                    <input type="checkbox" role="switch" checked={!!p._active} disabled={busy === p.id} onChange={() => toggle(p)} aria-label={`Show ${p.carrier} ${p.product} to agents`} />
                    <span className="tr-switch-track" aria-hidden="true" />
                    <span>{p._active ? 'Shown' : 'Off'}</span>
                  </label>
                  <button type="button" className="tr-icon-btn" onClick={() => remove(p)} disabled={busy === p.id} aria-label={`Remove ${p.carrier} ${p.product}`}><Trash2 size={14} /></button>
                </li>
              ))}
            </ul>
          ) : <p className="tr-empty">No carriers loaded yet.</p>}
          <p className="tr-field-hint">{data.conditions.length} conditions and {data.medications.length} medications in the lists.</p>
        </>
      )}
    </Modal>
  );
}

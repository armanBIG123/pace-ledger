// Book of business on a policy card: the carrier, product, face amount,
// policy number, draft date and where it stands with the carrier. The
// advisor edits them; their leaders see them. Used on a client's profile
// (Clients) and on Submitted / Issued Premium and Track Production.
import { useState } from 'react';
import { Pencil } from 'lucide-react';
import { updatePolicyFields } from '../data/appointments.js';
import { carriersFor } from '../licensing.js';
import { fmtCurrency } from '../lib/format.js';
import { fmtDisplayDate, todayStr } from '../lib/dates.js';
import { cleanPolicyDetails, DEFAULT_CARRIERS, isPolicyClosed, POLICY_STATUSES, PRODUCT_TYPES, productLabel, statusLabel } from '../lib/policies.js';

const OTHER = '__other__';

// The carriers to pick from: the signed-in person's solar system's writing
// carriers (Fides' 16), or a short list, plus whatever is saved already.
function carrierChoices(current) {
  const list = (carriersFor(null) || DEFAULT_CARRIERS).slice();
  return { list, known: !current || list.includes(current) };
}

export function PolicyStatusChip({ appt, issued }) {
  const closed = isPolicyClosed(appt);
  const label = appt.policyStatus ? statusLabel(appt.policyStatus) : issued ? 'Issued' : 'Pending issue';
  return <span className={`tr-cl-chip tr-cl-chip-${closed ? 'closed' : issued ? 'client' : 'pending'}`}>{label}</span>;
}

// appt: the sold appointment. canEdit: it's yours. onSaved(): reload.
export function PolicyDetails({ appt, canEdit, onSaved }) {
  const [editing, setEditing] = useState(false);
  if (!appt.policyReady) return null;
  const rows = [
    ['Carrier', appt.carrier],
    ['Product', productLabel(appt.productType)],
    ['Face amount', Number(appt.faceAmount) > 0 ? fmtCurrency(Number(appt.faceAmount)) : ''],
    ['Policy number', appt.policyNumber],
    ['Draft date', appt.draftDate ? fmtDisplayDate(appt.draftDate) : ''],
    ['Status', statusLabel(appt.policyStatus)],
  ];
  const any = rows.some(r => r[1]);
  if (editing) return <PolicyDetailsForm appt={appt} onCancel={() => setEditing(false)} onSaved={() => { setEditing(false); onSaved && onSaved(); }} />;
  return (
    <div className="tr-pol-details">
      {any ? (
        <dl className="tr-cl-about tr-pol-dl">
          {rows.filter(r => r[1]).map(([k, v]) => <div key={k} className="tr-pol-row"><dt>{k}</dt><dd>{v}</dd></div>)}
        </dl>
      ) : <p className="tr-cl-muted">{canEdit ? 'Add the carrier, product and policy number so your book of business is complete.' : 'No carrier or policy number yet.'}</p>}
      {canEdit ? (
        <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={() => setEditing(true)}>
          <Pencil size={13} aria-hidden="true" /> {any ? 'Edit policy details' : 'Add policy details'}
        </button>
      ) : null}
    </div>
  );
}

function PolicyDetailsForm({ appt, onCancel, onSaved }) {
  const { list, known } = carrierChoices(appt.carrier);
  const [carrierPick, setCarrierPick] = useState(known ? appt.carrier || '' : OTHER);
  const [carrierOther, setCarrierOther] = useState(known ? '' : appt.carrier);
  const [productType, setProductType] = useState(appt.productType || '');
  const [faceAmount, setFaceAmount] = useState(Number(appt.faceAmount) > 0 ? String(appt.faceAmount) : '');
  const [policyNumber, setPolicyNumber] = useState(appt.policyNumber || '');
  const [draftDate, setDraftDate] = useState(appt.draftDate || '');
  const [policyStatus, setPolicyStatus] = useState(appt.policyStatus || '');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function save() {
    const carrier = carrierPick === OTHER ? carrierOther : carrierPick;
    const res = cleanPolicyDetails({ carrier, productType, faceAmount, policyNumber, draftDate, policyStatus });
    if (!res.ok) { setErr(res.error); return; }
    const fields = { ...res.fields };
    // Issued by the carrier: requirements are done, and it's in force from
    // today unless an effective date is already set. That keeps wins,
    // badges and the reports (which go by those two) in step.
    if (fields.policyStatus === 'issued') {
      if (!appt.requirementsCompleted) fields.requirementsCompleted = true;
      if (!appt.effectiveDate) fields.effectiveDate = todayStr();
    }
    setBusy(true);
    const ok = await updatePolicyFields(appt.id, fields);
    setBusy(false);
    if (!ok) { setErr("Couldn't save. Check your connection and try again."); return; }
    window.dispatchEvent(new Event('paceledger:appointments-changed'));
    onSaved();
  }

  return (
    <div className="tr-pol-form" role="group" aria-label="Policy details">
      <div className="tr-form-grid">
        <label className="tr-field">
          <span>Carrier</span>
          <select value={carrierPick} onChange={e => { setCarrierPick(e.target.value); setErr(''); }}>
            <option value="">— pick one —</option>
            {list.map(c => <option key={c} value={c}>{c}</option>)}
            <option value={OTHER}>Other…</option>
          </select>
        </label>
        {carrierPick === OTHER ? (
          <label className="tr-field">
            <span>Carrier name</span>
            <input value={carrierOther} maxLength={60} onChange={e => setCarrierOther(e.target.value)} placeholder="e.g. Mutual of Omaha" />
          </label>
        ) : null}
        <label className="tr-field">
          <span>Product</span>
          <select value={productType} onChange={e => setProductType(e.target.value)}>
            <option value="">— pick one —</option>
            {PRODUCT_TYPES.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
        </label>
        <label className="tr-field">
          <span>Face amount</span>
          <input type="text" inputMode="decimal" value={faceAmount} onChange={e => { setFaceAmount(e.target.value); setErr(''); }} placeholder="e.g. 15000" />
        </label>
        <label className="tr-field">
          <span>Policy number</span>
          <input value={policyNumber} maxLength={40} onChange={e => setPolicyNumber(e.target.value)} placeholder="From the carrier" />
        </label>
        <label className="tr-field">
          <span>Draft date</span>
          <input type="date" value={draftDate} onChange={e => setDraftDate(e.target.value)} />
        </label>
        <label className="tr-field">
          <span>Status with the carrier</span>
          <select value={policyStatus} onChange={e => setPolicyStatus(e.target.value)}>
            <option value="">Work it out (effective date and requirements)</option>
            {POLICY_STATUSES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
        </label>
      </div>
      {policyStatus === 'issued' && (!appt.requirementsCompleted || !appt.effectiveDate) ? (
        <p className="tr-cl-muted">Saving as Issued also marks every requirement done{appt.effectiveDate ? '' : ' and sets the effective date to today'}.</p>
      ) : null}
      {isPolicyClosed({ policyStatus }) ? <p className="tr-cl-muted">{statusLabel(policyStatus)} takes it off your book: it no longer counts as waiting on the carrier or as issued.</p> : null}
      {err ? <div className="tr-error" role="alert">{err}</div> : null}
      <div className="tr-form-actions">
        <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={onCancel} disabled={busy}>Cancel</button>
        <button type="button" className="tr-btn tr-btn-brass tr-btn-sm" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save policy details'}</button>
      </div>
    </div>
  );
}

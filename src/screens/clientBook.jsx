// Book of business on Clients: a client's own details (date of birth,
// state, beneficiaries) on their profile, and the list's "Birthdays and
// anniversaries" card: reasons to call in the next 30 days.
import { useState } from 'react';
import { Cake, Gift, Pencil } from 'lucide-react';
import { updateClientDetails } from '../data/prospects.js';
import { ageOn, cleanClientDetails, upcomingDates, US_STATES } from '../lib/policies.js';
import { dayWord } from '../lib/clients.js';

const at = s => new Date(`${s}T12:00:00`).getTime();
const longDate = s => new Date(`${s}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

// c: the client (lib/clients.js). Only someone on your list has a row to
// save to (the profile already offers "Add to your list" for anyone else).
// onSaved(): reload.
export function ClientDetailsCard({ c, onSaved }) {
  const p = c.prospect;
  const [editing, setEditing] = useState(false);
  if (c.presented || !p || !p.detailsReady) return null;
  const age = p ? ageOn(p.dateOfBirth) : '';
  return (
    <section className="tr-card tr-cl-card" aria-labelledby="cl-details-h">
      <div className="tr-row-head">
        <h3 className="tr-cl-h" id="cl-details-h">Client details</h3>
        {!editing ? <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={() => setEditing(true)}><Pencil size={13} aria-hidden="true" /> Edit</button> : null}
      </div>
      {editing ? (
        <DetailsForm p={p} onCancel={() => setEditing(false)} onSaved={() => { setEditing(false); onSaved(); }} />
      ) : (
        <dl className="tr-cl-about">
          <dt>Date of birth</dt><dd>{p.dateOfBirth ? `${longDate(p.dateOfBirth)}${age !== '' ? ` · ${age}` : ''}` : '—'}</dd>
          <dt>State</dt><dd>{p.state || '—'}</dd>
          <dt>Beneficiaries</dt><dd className="tr-cl-prewrap">{p.beneficiaries || '—'}</dd>
        </dl>
      )}
    </section>
  );
}

function DetailsForm({ p, onCancel, onSaved }) {
  const [dateOfBirth, setDob] = useState(p.dateOfBirth || '');
  const [state, setState] = useState(p.state || '');
  const [beneficiaries, setBen] = useState(p.beneficiaries || '');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function save() {
    const res = cleanClientDetails({ dateOfBirth, state, beneficiaries });
    if (!res.ok) { setErr(res.error); return; }
    setBusy(true);
    const out = await updateClientDetails(p.id, res.fields);
    setBusy(false);
    if (!out.ok) { setErr(out.error || "Couldn't save. Try again."); return; }
    onSaved();
  }
  return (
    <div className="tr-pol-form" role="group" aria-label="Client details">
      <div className="tr-form-grid">
        <label className="tr-field">
          <span>Date of birth</span>
          <input type="date" value={dateOfBirth} onChange={e => { setDob(e.target.value); setErr(''); }} />
        </label>
        <label className="tr-field">
          <span>State</span>
          <select value={state} onChange={e => setState(e.target.value)}>
            <option value="">— pick one —</option>
            {US_STATES.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <label className="tr-field tr-field-wide">
          <span>Beneficiaries</span>
          <textarea rows={2} maxLength={500} value={beneficiaries} onChange={e => setBen(e.target.value)} placeholder="e.g. Maria Lopez (spouse) 100%" />
        </label>
      </div>
      {err ? <div className="tr-error" role="alert">{err}</div> : null}
      <div className="tr-form-actions">
        <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={onCancel} disabled={busy}>Cancel</button>
        <button type="button" className="tr-btn tr-btn-brass tr-btn-sm" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save details'}</button>
      </div>
    </div>
  );
}

// Birthdays and policy anniversaries in the next 30 days, soonest first.
// Nothing shows when there are none. onOpen(key, name): their profile.
export function DatesCard({ clients, onOpen }) {
  const [all, setAll] = useState(false);
  const list = upcomingDates((clients || []).filter(c => !c.presented));
  if (!list.length) return null;
  const shown = all ? list : list.slice(0, 4);
  return (
    <section className="tr-cl-sec tr-cl-sec-dates" aria-labelledby="cl-sec-dates">
      <div className="tr-cl-sec-head">
        <div className="tr-cl-sec-titles">
          <h2 className="tr-cl-sec-title" id="cl-sec-dates">Birthdays and anniversaries<span className="tr-cl-sec-n">{list.length}</span></h2>
          <p className="tr-cl-sec-hint">The next 30 days. A call on the day keeps your book and brings referrals.</p>
        </div>
      </div>
      <ul className="tr-card tr-cl-dates">
        {shown.map(d => (
          <li key={`${d.kind}-${d.key}-${d.apptId || ''}`}>
            <button type="button" className="tr-cl-date-row" onClick={() => onOpen(d.key, d.name)}>
              {d.kind === 'birthday' ? <Cake size={16} aria-hidden="true" /> : <Gift size={16} aria-hidden="true" />}
              <span className="tr-cl-date-main">
                <strong>{d.name}</strong>
                <span className="tr-cl-muted">{d.kind === 'birthday' ? 'Birthday' : 'Policy anniversary'}{d.detail ? ` · ${d.detail}` : ''}</span>
              </span>
              <span className={`tr-cl-date-when${d.inDays === 0 ? ' tr-cl-date-today' : ''}`}>{d.inDays === 0 ? 'Today' : d.inDays === 1 ? 'Tomorrow' : dayWord(at(d.on)).replace(/^./, x => x.toUpperCase())}</span>
            </button>
          </li>
        ))}
      </ul>
      {list.length > shown.length ? <button type="button" className="tr-cl-showall" onClick={() => setAll(true)}>Show all {list.length}</button> : null}
    </section>
  );
}

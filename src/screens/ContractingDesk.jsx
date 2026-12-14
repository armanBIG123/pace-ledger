// The Contracting desk: a solar system's contracting team sees every agent's
// licensing and where each carrier stands, and moves them along (carrier
// requested, pending, declined or appointed with the writing number; NPN;
// profile submitted; the team's own note). Agents see their carriers'
// statuses on their Contracting tab. Super admins pick the solar system.
import { useEffect, useMemo, useState } from 'react';
import { Check, Download, Mail, MessageSquare, Phone, RefreshCw, Search, X } from 'lucide-react';
import { Modal, PageHead } from '../components/ui.jsx';
import { isGalaxyAdmin } from '../lib/roles.js';
import { licensingStatus } from '../licensing.js';
import { fmtPhone } from '../lib/phone.js';
import { downloadCSV } from '../lib/format.js';
import { fetchDeskBoard, setDeskCarrier, updateDeskAgent } from '../data/desk.js';

const STATUS = {
  appointed: { label: 'Appointed', short: '✓' },
  requested: { label: 'Requested', short: 'R' },
  pending: { label: 'Pending', short: 'P' },
  declined: { label: 'Declined', short: '✕' },
  none: { label: 'Not started', short: '' },
};
const day = d => (d ? new Date(String(d).length === 10 ? `${d}T12:00:00` : d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '');
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const daysSince = at => (at ? Math.floor((Date.now() - new Date(at).getTime()) / 86400000) : null);

// One agent, worked out: their licensing, each carrier's status, where they stand.
function shape(row, system) {
  const carriers = (system && system.writing_carriers) || [];
  const numbers = row.numbers || {};
  const requests = row.requests || {};
  const status = licensingStatus(row.progress, { solar_system_id: system && system.id, npn: row.npn, carrier_writing_numbers: numbers });
  const cells = carriers.map(c => (numbers[c] ? { carrier: c, status: 'appointed', number: numbers[c] }
    : requests[c] ? { carrier: c, status: requests[c].status, note: requests[c].note, at: requests[c].at } : { carrier: c, status: 'none' }));
  const count = s => cells.filter(x => x.status === s).length;
  const p = row.progress || {};
  const dates = [p.course_started_on, p.course_completed_on, p.exam_on, p.exam_passed_on, p.profile_submitted_on, row.note_at, row.joined,
    ...Object.values(requests).map(r => r.at)].filter(Boolean).map(d => new Date(String(d).length === 10 ? `${d}T12:00:00` : d).getTime());
  const touched = dates.length ? new Date(Math.max(...dates)).toISOString() : null;
  const appointed = count('appointed');
  const submitted = !!p.profile_submitted_on || appointed > 0;
  const stage = !row.npn ? 'unlicensed' : !submitted ? 'ready' : appointed === carriers.length && carriers.length ? 'complete'
    : count('requested') + count('pending') > 0 ? 'waiting' : 'desk';
  const stalled = stage !== 'complete' && daysSince(touched) !== null && daysSince(touched) >= 7;
  return { ...row, status, cells, appointed, requested: count('requested'), pending: count('pending'), declined: count('declined'), untouched: count('none'), stage, stalled, touched, total: carriers.length };
}

const FILTERS = [
  { id: 'all', label: 'Everyone', test: () => true },
  { id: 'desk', label: 'Needs the desk', test: a => a.stage === 'desk' || (a.stage === 'waiting' && a.untouched > 0) },
  { id: 'waiting', label: 'Waiting on carriers', test: a => a.requested + a.pending > 0 },
  { id: 'ready', label: 'Ready to submit', test: a => a.stage === 'ready' },
  { id: 'unlicensed', label: 'Not licensed yet', test: a => a.stage === 'unlicensed' },
  { id: 'stalled', label: 'Stalled 7+ days', test: a => a.stalled },
  { id: 'complete', label: 'Fully appointed', test: a => a.stage === 'complete' },
];
const STAGE_WORDS = { unlicensed: 'Getting licensed', ready: 'Ready to submit', desk: 'Needs the desk', waiting: 'Waiting on carriers', complete: 'Fully appointed' };

export function DeskBody({ user }) {
  const galaxy = isGalaxyAdmin(user);
  const systems = (user.solarSystems || []).filter(s => s.contracting === false);
  const own = systems.find(s => s.id === user.solarSystemId);
  const [systemId, setSystemId] = useState(() => (own || systems.find(s => s.short_name === 'FIDES') || systems[0] || {}).id || null);
  const system = systems.find(s => s.id === systemId) || null;
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');
  const [q, setQ] = useState('');
  const [openId, setOpenId] = useState(null);

  const load = () => {
    if (!systemId) return;
    setRows(null); setError('');
    fetchDeskBoard(systemId).then(r => { if (r.error) setError(r.error); else setRows(r.rows); });
  };
  useEffect(load, [systemId]); // eslint-disable-line react-hooks/exhaustive-deps

  const agents = useMemo(() => (rows || []).map(r => shape(r, system)), [rows, system]);
  const counts = Object.fromEntries(FILTERS.map(f => [f.id, agents.filter(f.test).length]));
  const needle = q.trim().toLowerCase();
  const shown = agents.filter(FILTERS.find(f => f.id === filter).test)
    .filter(a => !needle || [a.name, a.email, a.manager, a.npn].some(v => String(v || '').toLowerCase().includes(needle)));
  const open = openId ? agents.find(a => a.id === openId) : null;
  const replace = row => setRows(list => list.map(r => (r.id === row.id ? row : r)));

  function exportCsv() {
    const carriers = (system && system.writing_carriers) || [];
    downloadCSV(`contracting-${(system && system.short_name) || 'desk'}-${todayStr()}.csv`, [
      ['Agent', 'Email', 'Phone', 'Upline', 'Joined', 'NPN', 'Profile submitted', 'Where they are', 'Appointed', ...carriers],
      ...agents.map(a => [a.name, a.email || '', a.phone ? fmtPhone(a.phone) : '', a.manager || '', day(a.joined), a.npn || '', (a.progress || {}).profile_submitted_on || '',
        STAGE_WORDS[a.stage], `${a.appointed} of ${a.total}`, ...a.cells.map(c => (c.status === 'appointed' ? c.number : c.status === 'none' ? '' : STATUS[c.status].label))]),
    ]);
  }

  if (!systems.length) {
    return <div className="tr-desk"><PageHead title="Contracting desk" sub="For solar systems that contract on their own." /><p className="tr-empty">No solar system here contracts on its own.</p></div>;
  }
  return (
    <div className="tr-desk">
      <PageHead title="Contracting desk" sub={`Every agent's licensing and carrier appointments${system ? ` in ${system.name}` : ''}. Agents see their carriers' statuses on their Contracting tab.`}>
        <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={load}><RefreshCw size={14} aria-hidden="true" /> Refresh</button>
        <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={exportCsv} disabled={!agents.length}><Download size={14} aria-hidden="true" /> Export</button>
      </PageHead>
      {galaxy && systems.length > 1 ? (
        <div className="tr-seg tr-desk-systems" role="tablist" aria-label="Solar system">
          {systems.map(s => <button key={s.id} type="button" role="tab" aria-selected={s.id === systemId} className={s.id === systemId ? 'tr-seg-on' : ''} onClick={() => { setSystemId(s.id); setOpenId(null); }}>{s.name}</button>)}
        </div>
      ) : null}
      {error ? <p className="tr-error" role="alert">{error}</p> : rows === null ? <p className="tr-empty">Loading…</p> : (
        <>
          <div className="tr-desk-tiles">
            {[['all', 'Agents'], ['desk', 'Need the desk'], ['waiting', 'Waiting on carriers'], ['ready', 'Ready to submit'], ['unlicensed', 'Getting licensed'], ['stalled', 'Stalled 7+ days']].map(([id, label]) => (
              <button key={id} type="button" className={`tr-desk-tile ${filter === id ? 'tr-desk-tile-on' : ''} ${id === 'stalled' && counts.stalled ? 'tr-desk-tile-warn' : ''}`} onClick={() => setFilter(id)} aria-pressed={filter === id}>
                <strong>{counts[id]}</strong><span>{label}</span>
              </button>
            ))}
          </div>
          <div className="tr-desk-tools">
            <label className="tr-desk-search"><Search size={15} aria-hidden="true" /><input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Find an agent, upline or NPN" aria-label="Find an agent" /></label>
            <div className="tr-desk-filters" role="group" aria-label="Show">
              {FILTERS.map(f => <button key={f.id} type="button" className={`tr-desk-chip ${filter === f.id ? 'tr-desk-chip-on' : ''}`} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>{f.label} <span>{counts[f.id]}</span></button>)}
            </div>
          </div>
          {!shown.length ? <p className="tr-empty">{agents.length ? 'Nobody here right now.' : 'Nobody in this solar system yet.'}</p> : (
            <ul className="tr-desk-list">
              {shown.map(a => (
                <li key={a.id}>
                  <button type="button" className="tr-desk-row" onClick={() => setOpenId(a.id)} aria-label={`${a.name}: ${STAGE_WORDS[a.stage]}, ${a.appointed} of ${a.total} carriers`}>
                    <span className="tr-desk-who">
                      <strong>{a.name}</strong>
                      <small>{a.manager ? `Under ${a.manager}` : 'No upline'} · joined {day(a.joined)}{a.stalled ? ' · ' : ''}{a.stalled ? <em>quiet {daysSince(a.touched)} days</em> : null}</small>
                    </span>
                    <span className={`tr-desk-stage tr-desk-stage-${a.stage}`}>{STAGE_WORDS[a.stage]}<small>{a.status.doneCount} of {a.status.total} steps</small></span>
                    <span className="tr-desk-carriers">
                      <span className="tr-desk-count">{a.appointed}/{a.total}</span>
                      <span className="tr-desk-dots" aria-hidden="true">
                        {a.cells.map(c => <i key={c.carrier} className={`tr-desk-dot tr-desk-dot-${c.status}`} title={`${c.carrier}: ${STATUS[c.status].label}`} />)}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="tr-desk-legend" aria-hidden="true">
            <i className="tr-desk-dot tr-desk-dot-appointed" /> Appointed <i className="tr-desk-dot tr-desk-dot-requested" /> Requested
            <i className="tr-desk-dot tr-desk-dot-pending" /> Pending <i className="tr-desk-dot tr-desk-dot-declined" /> Declined <i className="tr-desk-dot tr-desk-dot-none" /> Not started
          </p>
        </>
      )}
      {open ? <AgentPanel agent={open} onClose={() => setOpenId(null)} onSaved={replace} /> : null}
    </div>
  );
}

// One agent: contact, licensing, NPN, profile submitted, the team's note,
// and each carrier.
function AgentPanel({ agent: a, onClose, onSaved }) {
  const [npn, setNpn] = useState(a.npn || '');
  const [note, setNote] = useState(a.note || '');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null);
  const submitted = (a.progress || {}).profile_submitted_on || '';
  async function save(key, changes) {
    setBusy(key); setMsg(null);
    const res = await updateDeskAgent(a.id, changes);
    setBusy('');
    if (!res.ok) { setMsg({ bad: true, text: res.error }); return; }
    onSaved(res.row); setMsg({ text: 'Saved.' });
  }
  return (
    <Modal onClose={onClose} labelledBy="tr-desk-agent-h" className="tr-desk-agent">
      <div className="tr-row-head">
        <div>
          <h3 className="tr-h3" id="tr-desk-agent-h" style={{ margin: 0 }}>{a.name}</h3>
          <p className="tr-subtitle">{STAGE_WORDS[a.stage]} · {a.appointed} of {a.total} carriers{a.manager ? ` · under ${a.manager}` : ''}</p>
        </div>
        <button type="button" className="tr-icon-btn" onClick={onClose} aria-label="Close"><X size={16} /></button>
      </div>
      <div className="tr-desk-contact">
        {a.phone ? <a className="tr-btn tr-btn-ghost tr-btn-sm" href={`tel:${a.phone}`}><Phone size={14} aria-hidden="true" /> {fmtPhone(a.phone)}</a> : null}
        {a.phone ? <a className="tr-btn tr-btn-ghost tr-btn-sm" href={`sms:${a.phone}`}><MessageSquare size={14} aria-hidden="true" /> Text</a> : null}
        {a.email ? <a className="tr-btn tr-btn-ghost tr-btn-sm" href={`mailto:${a.email}`}><Mail size={14} aria-hidden="true" /> {a.email}</a> : null}
        {!a.phone && !a.email ? <span className="tr-empty">No phone or email on file.</span> : null}
      </div>

      <h4 className="tr-h4">Licensing</h4>
      <ol className="tr-desk-steps">
        {a.status.steps.map(s => <li key={s.key} className={a.status.done[s.key] ? 'tr-desk-step-done' : ''}>{a.status.done[s.key] ? <Check size={13} strokeWidth={3} aria-hidden="true" /> : <span aria-hidden="true" />}{s.leader || s.title}</li>)}
      </ol>
      <div className="tr-desk-fields">
        <form className="tr-desk-field" onSubmit={e => { e.preventDefault(); save('npn', { npn }); }}>
          <label htmlFor="tr-desk-npn">NPN</label>
          <input id="tr-desk-npn" inputMode="numeric" value={npn} onChange={e => setNpn(e.target.value.replace(/\D/g, '').slice(0, 10))} placeholder="Not on file" />
          <button type="submit" className="tr-btn tr-btn-ghost tr-btn-sm" disabled={busy === 'npn' || npn === (a.npn || '')}>Save</button>
        </form>
        <div className="tr-desk-field">
          <span>Contracting profile</span>
          <strong>{submitted ? `Submitted ${day(submitted)}` : 'Not submitted'}</strong>
          {submitted
            ? <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" disabled={busy === 'sub'} onClick={() => save('sub', { profile_submitted_on: null })}>Clear</button>
            : <button type="button" className="tr-btn tr-btn-brass tr-btn-sm" disabled={busy === 'sub'} onClick={() => save('sub', { profile_submitted_on: todayStr() })}>Mark submitted today</button>}
        </div>
      </div>
      <form className="tr-desk-note" onSubmit={e => { e.preventDefault(); save('note', { note }); }}>
        <label htmlFor="tr-desk-note">Team note <small>(the agent doesn't see it)</small></label>
        <textarea id="tr-desk-note" rows={2} value={note} maxLength={2000} onChange={e => setNote(e.target.value)} placeholder="e.g. Waiting on E&O certificate" />
        <button type="submit" className="tr-btn tr-btn-ghost tr-btn-sm" disabled={busy === 'note' || note === (a.note || '')}>Save note</button>
      </form>
      {msg ? <p className={msg.bad ? 'tr-error' : 'tr-desk-saved'} role={msg.bad ? 'alert' : 'status'}>{msg.text}</p> : null}

      <h4 className="tr-h4">Carriers</h4>
      <ul className="tr-desk-carrier-list">
        {a.cells.map(c => <CarrierRow key={c.carrier} agentId={a.id} cell={c} onSaved={onSaved} />)}
      </ul>
    </Modal>
  );
}

function CarrierRow({ agentId, cell, onSaved }) {
  const [status, setStatus] = useState(cell.status);
  const [number, setNumber] = useState(cell.number || '');
  const [note, setNote] = useState(cell.note || '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { setStatus(cell.status); setNumber(cell.number || ''); setNote(cell.note || ''); }, [cell.status, cell.number, cell.note]);
  const changed = status !== cell.status || (status === 'appointed' && number !== (cell.number || '')) || (['requested', 'pending', 'declined'].includes(status) && note !== (cell.note || ''));
  async function save(e) {
    e.preventDefault();
    setBusy(true); setErr('');
    const res = await setDeskCarrier(agentId, cell.carrier, status, status === 'appointed' ? number : null, status === 'appointed' || status === 'none' ? null : note);
    setBusy(false);
    if (!res.ok) { setErr(res.error); return; }
    onSaved(res.row);
  }
  const id = `tr-desk-c-${cell.carrier.replace(/\W+/g, '-')}`;
  return (
    <li className={`tr-desk-carrier tr-desk-carrier-${cell.status}`}>
      <form onSubmit={save}>
        <label htmlFor={id} className="tr-desk-carrier-name"><i className={`tr-desk-dot tr-desk-dot-${cell.status}`} aria-hidden="true" />{cell.carrier}</label>
        <select id={id} value={status} onChange={e => setStatus(e.target.value)}>
          {['none', 'requested', 'pending', 'declined', 'appointed'].map(s => <option key={s} value={s}>{STATUS[s].label}</option>)}
        </select>
        {status === 'appointed' ? <input value={number} onChange={e => setNumber(e.target.value)} placeholder="Writing number" aria-label={`${cell.carrier} writing number`} maxLength={40} /> : null}
        {['requested', 'pending', 'declined'].includes(status) ? <input value={note} onChange={e => setNote(e.target.value)} placeholder="Note the agent sees (optional)" aria-label={`${cell.carrier} note the agent sees`} maxLength={500} /> : null}
        <button type="submit" className="tr-btn tr-btn-brass tr-btn-sm" disabled={busy || !changed}>{busy ? 'Saving…' : 'Save'}</button>
      </form>
      {cell.at && cell.status !== 'appointed' && cell.status !== 'none' ? <small>{STATUS[cell.status].label} {day(cell.at)}{cell.note ? ` · ${cell.note}` : ''}</small> : null}
      {err ? <small className="tr-error" role="alert">{err}</small> : null}
    </li>
  );
}

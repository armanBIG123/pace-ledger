// The Contracting desk: a solar system's contracting team sees every agent's
// licensing and where each carrier stands, and moves them along (carrier
// requested, pending, declined or appointed with the writing number; NPN;
// profile submitted; corporation name and EIN; each carrier's %, level and
// office-only status; the team's own note; the AML course date; a leader's
// SureLC link, which everyone under them opens SureLC with). Agents see their carriers'
// statuses on their Contracting tab, never the office status. Super admins
// pick the solar system.
import { useEffect, useMemo, useState } from 'react';
import { Check, Download, ExternalLink, Eye, EyeOff, Lock, Mail, MessageSquare, Pencil, Phone, RefreshCw, Search, X } from 'lucide-react';
import { Modal, PageHead } from '../components/ui.jsx';
import { isGalaxyAdmin } from '../lib/roles.js';
import { amlStatus, licensingStatus } from '../licensing.js';
import { fmtPhone } from '../lib/phone.js';
import { downloadCSV } from '../lib/format.js';
import { fetchDeskBoard, formatEin, maskEin, setDeskCarrier, setDeskTerms, updateDeskAgent } from '../data/desk.js';

const STATUS = {
  appointed: { label: 'Appointed', short: '✓' },
  requested: { label: 'Requested', short: 'R' },
  pending: { label: 'Pending', short: 'P' },
  declined: { label: 'Declined', short: '✕' },
  none: { label: 'Not started', short: '' },
};
// Suggestions for the office-only status (anything can be typed).
const OFFICE_STATUSES = ['Sent to agent to sign', 'Waiting on agent', 'Submitted to carrier', 'Waiting on carrier', 'Approved', 'Complete', 'On hold'];
const day = d => (d ? new Date(String(d).length === 10 ? `${d}T12:00:00` : d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '');
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const daysSince = at => (at ? Math.floor((Date.now() - new Date(at).getTime()) / 86400000) : null);

// One agent, worked out: their licensing, each carrier's status, where they stand.
function shape(row, system) {
  const carriers = (system && system.writing_carriers) || [];
  const numbers = row.numbers || {};
  const requests = row.requests || {};
  const terms = row.terms || {};
  const status = licensingStatus(row.progress, { solar_system_id: system && system.id, npn: row.npn, carrier_writing_numbers: numbers });
  const cells = carriers.map(c => {
    const t = terms[c] || {};
    const own = { pct: t.pct === null || t.pct === undefined ? '' : String(t.pct), level: t.level || '', office: t.office_status || '' };
    return numbers[c] ? { carrier: c, status: 'appointed', number: numbers[c], ...own }
      : requests[c] ? { carrier: c, status: requests[c].status, note: requests[c].note, at: requests[c].at, ...own } : { carrier: c, status: 'none', ...own };
  });
  const count = s => cells.filter(x => x.status === s).length;
  const p = row.progress || {};
  const dates = [p.course_started_on, p.course_completed_on, p.exam_on, p.exam_passed_on, p.profile_submitted_on, row.note_at, row.joined,
    ...Object.values(requests).map(r => r.at), ...Object.values(terms).map(t => t.at)].filter(Boolean).map(d => new Date(String(d).length === 10 ? `${d}T12:00:00` : d).getTime());
  const touched = dates.length ? new Date(Math.max(...dates)).toISOString() : null;
  const appointed = count('appointed');
  const submitted = !!p.profile_submitted_on || appointed > 0;
  const stage = !row.npn ? 'unlicensed' : !submitted ? 'ready' : appointed === carriers.length && carriers.length ? 'complete'
    : count('requested') + count('pending') > 0 ? 'waiting' : 'desk';
  const stalled = stage !== 'complete' && daysSince(touched) !== null && daysSince(touched) >= 7;
  // The AML course: once they're licensed, missing or due again (every 2 years) needs the desk.
  const aml = amlStatus(p.aml_completed_on);
  const amlFlag = !!row.npn && aml.state !== 'ok';
  return { ...row, status, aml, amlFlag, cells, appointed, requested: count('requested'), pending: count('pending'), declined: count('declined'), untouched: count('none'), stage, stalled, touched, total: carriers.length };
}

const FILTERS = [
  { id: 'all', label: 'Everyone', test: () => true },
  { id: 'desk', label: 'Needs the desk', test: a => a.stage === 'desk' || (a.stage === 'waiting' && a.untouched > 0) },
  { id: 'waiting', label: 'Waiting on carriers', test: a => a.requested + a.pending > 0 },
  { id: 'ready', label: 'Ready to submit', test: a => a.stage === 'ready' },
  { id: 'unlicensed', label: 'Not licensed yet', test: a => a.stage === 'unlicensed' },
  { id: 'stalled', label: 'Stalled 7+ days', test: a => a.stalled },
  { id: 'aml', label: 'AML missing or due', test: a => a.amlFlag },
  { id: 'complete', label: 'Fully appointed', test: a => a.stage === 'complete' },
];
const AML_WORDS = { none: 'No AML on file', due: 'AML due soon', expired: 'AML out of date' };
const yearDay = d => (d ? new Date(`${String(d).slice(0, 10)}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '');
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
    .filter(a => !needle || [a.name, a.email, a.manager, a.npn, a.corp_name].some(v => String(v || '').toLowerCase().includes(needle)));
  const open = openId ? agents.find(a => a.id === openId) : null;
  const replace = row => setRows(list => list.map(r => (r.id === row.id ? row : r)));
  // A leader's SureLC link reaches everyone under them: reload the board quietly.
  const refresh = () => fetchDeskBoard(systemId).then(r => { if (!r.error) setRows(r.rows); });

  // The contracting sheet: one row per agent per carrier that has anything
  // on it (an agent with none gets one row), in the office's column order.
  function exportCsv() {
    const rowsOut = [];
    for (const a of agents) {
      const who = [a.name, a.corp_name || '', a.phone ? fmtPhone(a.phone) : '', a.email || '', a.npn || '', a.ein || ''];
      const used = a.cells.filter(c => c.status !== 'none' || c.pct || c.level || c.office);
      for (const c of (used.length ? used : [null])) {
        rowsOut.push([...who, c ? c.carrier : '', a.manager || '', c && c.pct ? `${c.pct}%` : '', c ? c.level : '', c ? c.office : '',
          c ? STATUS[c.status].label : '', c && c.status === 'appointed' ? c.number : '', STAGE_WORDS[a.stage], (a.progress || {}).aml_completed_on || '']);
      }
    }
    downloadCSV(`contracting-${(system && system.short_name) || 'desk'}-${todayStr()}.csv`, [
      ["Agent's name", 'Corporation name', 'Phone number', 'Email', 'NPN', 'EIN', 'Carrier', 'Upline', '%', 'Level', 'Status (office use only)',
        'Carrier status (agent sees)', 'Writing number', 'Where they are', 'AML course passed'],
      ...rowsOut,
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
            <label className="tr-desk-search"><Search size={15} aria-hidden="true" /><input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Find an agent, corporation, upline or NPN" aria-label="Find an agent" /></label>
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
                      <small>{a.corp_name ? `${a.corp_name} · ` : ''}{a.manager ? `Under ${a.manager}` : 'No upline'} · joined {day(a.joined)}{a.stalled ? ' · ' : ''}{a.stalled ? <em>quiet {daysSince(a.touched)} days</em> : null}{a.amlFlag ? ' · ' : ''}{a.amlFlag ? <em className="tr-desk-aml-flag">{AML_WORDS[a.aml.state]}</em> : null}</small>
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
      {open ? <AgentPanel agent={open} onClose={() => setOpenId(null)} onSaved={replace} onTeamChanged={refresh} /> : null}
    </div>
  );
}

// One agent: contact, licensing, NPN, profile submitted, the team's note,
// and each carrier.
function AgentPanel({ agent: a, onClose, onSaved, onTeamChanged }) {
  const [npn, setNpn] = useState(a.npn || '');
  const [corp, setCorp] = useState(a.corp_name || '');
  const [note, setNote] = useState(a.note || '');
  const amlOn = (a.progress || {}).aml_completed_on || '';
  const [amlDate, setAmlDate] = useState(amlOn);
  const [link, setLink] = useState(a.surelc_link || '');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null);
  const submitted = (a.progress || {}).profile_submitted_on || '';
  async function save(key, changes) {
    setBusy(key); setMsg(null);
    const res = await updateDeskAgent(a.id, changes);
    setBusy('');
    if (!res.ok) { setMsg({ bad: true, text: res.error }); return; }
    onSaved(res.row); setMsg({ text: 'Saved.' });
    if (key === 'surelc') onTeamChanged();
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
        <form className="tr-desk-field" onSubmit={e => { e.preventDefault(); save('corp', { corp_name: corp }); }}>
          <label htmlFor="tr-desk-corp">Corporation name <small>(if they have one)</small></label>
          <input id="tr-desk-corp" value={corp} onChange={e => setCorp(e.target.value)} placeholder="None on file" maxLength={120} />
          <button type="submit" className="tr-btn tr-btn-ghost tr-btn-sm" disabled={busy === 'corp' || corp.trim() === (a.corp_name || '')}>Save</button>
        </form>
        <EinField key={a.ein || ''} ein={a.ein || ''} busy={busy === 'ein'} onSave={v => save('ein', { ein: v })} />
        <form className="tr-desk-field" onSubmit={e => { e.preventDefault(); save('aml', { aml_completed_on: amlDate || null }); }}>
          <label htmlFor="tr-desk-aml">AML course <small>{amlOn ? `(passed ${yearDay(amlOn)}${a.aml.state === 'ok' ? `, good until ${yearDay(a.aml.until)}` : a.aml.state === 'due' ? `, due again ${yearDay(a.aml.until)}` : `, ran out ${yearDay(a.aml.until)}`})` : '(not on file)'}</small></label>
          <input id="tr-desk-aml" type="date" value={amlDate} max={todayStr()} onChange={e => setAmlDate(e.target.value)} />
          <button type="submit" className="tr-btn tr-btn-ghost tr-btn-sm" disabled={busy === 'aml' || amlDate === amlOn}>Save</button>
        </form>
        <form className="tr-desk-field tr-desk-surelc" onSubmit={e => { e.preventDefault(); save('surelc', { surelc_link: link.trim() }); }}>
          <label htmlFor="tr-desk-surelc">SureLC link for their team <small>(everyone under them signs up to SureLC with it)</small></label>
          <input id="tr-desk-surelc" type="url" inputMode="url" value={link} onChange={e => setLink(e.target.value)} placeholder="https://surelc.surancebay.com/…" maxLength={500} />
          <button type="submit" className="tr-btn tr-btn-ghost tr-btn-sm" disabled={busy === 'surelc' || link.trim() === (a.surelc_link || '')}>Save</button>
          <small className="tr-desk-surelc-uses">
            {a.surelc ? <>{a.surelc_link ? 'They use their own link.' : `They use ${a.surelc.from_name}'s link.`} <a href={a.surelc.url} target="_blank" rel="noopener noreferrer"><ExternalLink size={11} aria-hidden="true" /> Open</a></> : 'No link above them yet: they see "Ask your upline for your team\'s SureLC link."'}
          </small>
        </form>
      </div>
      <form className="tr-desk-note" onSubmit={e => { e.preventDefault(); save('note', { note }); }}>
        <label htmlFor="tr-desk-note">Team note <small>(the agent doesn't see it)</small></label>
        <textarea id="tr-desk-note" rows={2} value={note} maxLength={2000} onChange={e => setNote(e.target.value)} placeholder="e.g. Waiting on E&O certificate" />
        <button type="submit" className="tr-btn tr-btn-ghost tr-btn-sm" disabled={busy === 'note' || note === (a.note || '')}>Save note</button>
      </form>
      {msg ? <p className={msg.bad ? 'tr-error' : 'tr-desk-saved'} role={msg.bad ? 'alert' : 'status'}>{msg.text}</p> : null}

      <h4 className="tr-h4">Carriers</h4>
      <p className="tr-desk-carrier-help">Status, writing number and note: the agent sees them. <span><Lock size={12} aria-hidden="true" /> %, level and office status: the office only.</span></p>
      <datalist id="tr-desk-office-statuses">{OFFICE_STATUSES.map(o => <option key={o} value={o} />)}</datalist>
      <ul className="tr-desk-carrier-list">
        {a.cells.map(c => <CarrierRow key={c.carrier} agentId={a.id} cell={c} onSaved={onSaved} />)}
      </ul>
    </Modal>
  );
}

// The EIN: masked until someone taps Show; Change to type a new one.
function EinField({ ein, busy, onSave }) {
  const [editing, setEditing] = useState(!ein);
  const [show, setShow] = useState(false);
  const [value, setValue] = useState(ein);
  const submit = e => { e.preventDefault(); onSave(value); };
  if (!editing) {
    return (
      <div className="tr-desk-field">
        <span>EIN <small>(for the corporation)</small></span>
        <strong className="tr-desk-ein">{show ? ein : maskEin(ein)}</strong>
        <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={() => setShow(v => !v)} aria-label={show ? 'Hide the EIN' : 'Show the EIN'}>
          {show ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />} {show ? 'Hide' : 'Show'}
        </button>
        <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={() => { setValue(ein); setEditing(true); }}><Pencil size={13} aria-hidden="true" /> Change</button>
      </div>
    );
  }
  return (
    <form className="tr-desk-field" onSubmit={submit}>
      <label htmlFor="tr-desk-ein">EIN <small>(for the corporation)</small></label>
      <input id="tr-desk-ein" inputMode="numeric" autoComplete="off" value={value} onChange={e => setValue(formatEin(e.target.value))} placeholder="12-3456789" />
      <button type="submit" className="tr-btn tr-btn-ghost tr-btn-sm" disabled={busy || value === ein}>Save</button>
      {ein ? <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={() => setEditing(false)}>Cancel</button> : null}
    </form>
  );
}

function CarrierRow({ agentId, cell, onSaved }) {
  const [status, setStatus] = useState(cell.status);
  const [number, setNumber] = useState(cell.number || '');
  const [note, setNote] = useState(cell.note || '');
  const [pct, setPct] = useState(cell.pct);
  const [level, setLevel] = useState(cell.level);
  const [office, setOffice] = useState(cell.office);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { setStatus(cell.status); setNumber(cell.number || ''); setNote(cell.note || ''); }, [cell.status, cell.number, cell.note]);
  useEffect(() => { setPct(cell.pct); setLevel(cell.level); setOffice(cell.office); }, [cell.pct, cell.level, cell.office]);
  const statusChanged = status !== cell.status || (status === 'appointed' && number !== (cell.number || '')) || (['requested', 'pending', 'declined'].includes(status) && note !== (cell.note || ''));
  const termsChanged = pct.trim().replace(/%$/, '') !== cell.pct || level.trim() !== cell.level || office.trim() !== cell.office;
  async function save(e) {
    e.preventDefault();
    setBusy(true); setErr('');
    let res = { ok: true };
    if (termsChanged) {
      res = await setDeskTerms(agentId, cell.carrier, { pct: pct.trim().replace(/%$/, ''), level: level.trim(), office_status: office.trim() });
      if (res.ok) onSaved(res.row);
    }
    if (res.ok && statusChanged) {
      res = await setDeskCarrier(agentId, cell.carrier, status, status === 'appointed' ? number : null, status === 'appointed' || status === 'none' ? null : note);
      if (res.ok) onSaved(res.row);
    }
    setBusy(false);
    if (!res.ok) setErr(res.error);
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
        <div className="tr-desk-terms">
          <label className="tr-desk-term tr-desk-term-pct"><span>%</span>
            <input inputMode="decimal" value={pct} onChange={e => setPct(e.target.value.replace(/[^0-9.%]/g, '').slice(0, 7))} placeholder="—" aria-label={`${cell.carrier} %`} />
          </label>
          <label className="tr-desk-term tr-desk-term-level"><span>Level</span>
            <input value={level} onChange={e => setLevel(e.target.value)} placeholder="—" maxLength={40} aria-label={`${cell.carrier} level`} />
          </label>
          <label className="tr-desk-term tr-desk-term-office"><span><Lock size={11} aria-hidden="true" /> Office status</span>
            <input list="tr-desk-office-statuses" value={office} onChange={e => setOffice(e.target.value)} placeholder="Office use only" maxLength={80} aria-label={`${cell.carrier} office status (office use only)`} />
          </label>
          <button type="submit" className="tr-btn tr-btn-brass tr-btn-sm" disabled={busy || !(statusChanged || termsChanged)}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
      {cell.at && cell.status !== 'appointed' && cell.status !== 'none' ? <small>{STATUS[cell.status].label} {day(cell.at)}{cell.note ? ` · ${cell.note}` : ''}</small> : null}
      {err ? <small className="tr-error" role="alert">{err}</small> : null}
    </li>
  );
}

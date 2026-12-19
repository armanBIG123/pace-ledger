// The Contracting desk: a solar system's contracting team sees every agent's
// licensing and where each carrier stands, and moves them along (carrier
// requested, pending, declined or appointed with the writing number; NPN;
// profile submitted; corporation name and EIN; each carrier's %, level and
// office-only status; the contracted date and commission level change
// requests, with when each carrier allows one; the team's own note; the AML
// course date; a leader's SureLC link, which everyone under them opens SureLC
// with). Import agents brings in a contracting spreadsheet, setting up
// accounts for agents who haven't signed up yet (they show "Hasn't signed
// in", with Send sign-in link). Agents see their carriers' statuses on their Contracting tab, never
// the office-only fields. Super admins pick the solar system.
import { useEffect, useMemo, useState } from 'react';
import { Check, Clock, Download, ExternalLink, Eye, EyeOff, Lock, Mail, MessageSquare, Pencil, Phone, Plus, RefreshCw, Search, Send, SlidersHorizontal, Trash2, Upload, X } from 'lucide-react';
import { Modal, PageHead } from '../components/ui.jsx';
import { AgentDocuments } from '../components/AgentDocuments.jsx';
import { isGalaxyAdmin } from '../lib/roles.js';
import { amlStatus, licensingStatus, pickCarriers } from '../licensing.js';
import { fmtPhone } from '../lib/phone.js';
import { downloadCSV } from '../lib/format.js';
import { deskIntakeSeen, fetchDeskBoard, fetchDeskRules, fetchNotSignedIn, formatEin, importDeskAgents, maskEin, saveLevelChange, sendSignInLink, setAgentCarriers, setDeskCarrier, setDeskLicensing, setDeskRule, setDeskTerms, updateDeskAgent } from '../data/desk.js';
import { parseCsv } from '../lib/leads.js';
import { rowsToDeskAgents } from '../lib/deskImport.js';
import { DEFAULT_MONTHS, LEVEL_STATUS, OPEN_LEVEL_STATUSES, levelChangeEligibility } from '../lib/levelChange.js';

export const STATUS = {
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
// Only the carriers the desk picked for them (all, unless it picked some).
export function shape(row, system, rules = {}) {
  const carriers = pickCarriers((system && system.writing_carriers) || [], row.carriers);
  const changes = row.level_changes || [];
  const numbers = row.numbers || {};
  const requests = row.requests || {};
  const terms = row.terms || {};
  const status = licensingStatus(row.progress, { solar_system_id: system && system.id, npn: row.npn, carrier_writing_numbers: numbers });
  const cells = carriers.map(c => {
    const t = terms[c] || {};
    const contracted = t.contracted_on || '';
    const own = { pct: t.pct === null || t.pct === undefined ? '' : String(t.pct), level: t.level || '', office: t.office_status || '', contracted,
      months: Number.isInteger(rules[c]) ? rules[c] : DEFAULT_MONTHS, elig: levelChangeEligibility(contracted, Number.isInteger(rules[c]) ? rules[c] : DEFAULT_MONTHS),
      changes: changes.filter(l => l.carrier === c) };
    return numbers[c] ? { carrier: c, status: 'appointed', number: numbers[c], ...own }
      : requests[c] ? { carrier: c, status: requests[c].status, note: requests[c].note, at: requests[c].at, ...own } : { carrier: c, status: 'none', ...own };
  });
  const count = s => cells.filter(x => x.status === s).length;
  const p = row.progress || {};
  const dates = [p.course_started_on, p.course_completed_on, p.exam_on, p.exam_passed_on, p.profile_submitted_on, row.note_at, row.joined,
    ...Object.values(requests).map(r => r.at), ...Object.values(terms).map(t => t.at), ...changes.map(l => l.at)].filter(Boolean).map(d => new Date(String(d).length === 10 ? `${d}T12:00:00` : d).getTime());
  const touched = dates.length ? new Date(Math.max(...dates)).toISOString() : null;
  const appointed = count('appointed');
  const submitted = !!p.profile_submitted_on || appointed > 0;
  const stage = !row.npn ? 'unlicensed' : !submitted ? 'ready' : appointed === carriers.length && carriers.length ? 'complete'
    : count('requested') + count('pending') > 0 ? 'waiting' : 'desk';
  const stalled = stage !== 'complete' && daysSince(touched) !== null && daysSince(touched) >= 7;
  // The AML course: once they're licensed, missing or due again (every 2 years) needs the desk.
  const aml = amlStatus(p.aml_completed_on);
  const amlFlag = !!row.npn && aml.state !== 'ok';
  const openChanges = changes.filter(l => OPEN_LEVEL_STATUSES.includes(l.status)).length;
  return { ...row, status, aml, amlFlag, openChanges, cells, appointed, requested: count('requested'), pending: count('pending'), declined: count('declined'), untouched: count('none'), stage, stalled, touched, total: carriers.length };
}

const FILTERS = [
  { id: 'all', label: 'Everyone', test: () => true },
  { id: 'new', label: 'New from a leader', test: a => !!(a.intake && !a.intake.seen_at) },
  { id: 'desk', label: 'Needs the desk', test: a => a.stage === 'desk' || (a.stage === 'waiting' && a.untouched > 0) },
  { id: 'waiting', label: 'Waiting on carriers', test: a => a.requested + a.pending > 0 },
  { id: 'ready', label: 'Ready to submit', test: a => a.stage === 'ready' },
  { id: 'unlicensed', label: 'Not licensed yet', test: a => a.stage === 'unlicensed' },
  { id: 'stalled', label: 'Stalled 7+ days', test: a => a.stalled },
  { id: 'aml', label: 'AML missing or due', test: a => a.amlFlag },
  { id: 'levels', label: 'Level changes open', test: a => a.openChanges > 0 },
  { id: 'complete', label: 'Fully appointed', test: a => a.stage === 'complete' },
];
const AML_WORDS = { none: 'No AML on file', due: 'AML due soon', expired: 'AML out of date' };
const yearDay = d => (d ? new Date(`${String(d).slice(0, 10)}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '');
const longDay = yearDay;
export const STAGE_WORDS = { unlicensed: 'Getting licensed', ready: 'Ready to submit', desk: 'Needs the desk', waiting: 'Waiting on carriers', complete: 'Fully appointed' };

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
  const [rules, setRules] = useState({});
  const [rulesOpen, setRulesOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const [notIn, setNotIn] = useState({});

  const load = () => {
    if (!systemId) return;
    setRows(null); setError('');
    fetchDeskBoard(systemId).then(r => { if (r.error) setError(r.error); else setRows(r.rows); });
    fetchDeskRules(systemId).then(setRules);
    fetchNotSignedIn(systemId).then(setNotIn);
  };
  useEffect(load, [systemId]); // eslint-disable-line react-hooks/exhaustive-deps

  const agents = useMemo(() => (rows || []).map(r => shape(r, system, rules)), [rows, system, rules]);
  const counts = Object.fromEntries(FILTERS.map(f => [f.id, agents.filter(f.test).length]));
  const needle = q.trim().toLowerCase();
  const shown = agents.filter(FILTERS.find(f => f.id === filter).test)
    .filter(a => !needle || [a.name, a.email, a.manager, a.npn, a.corp_name].some(v => String(v || '').toLowerCase().includes(needle)));
  const open = openId ? agents.find(a => a.id === openId) : null;
  const replace = row => setRows(list => list.map(r => (r.id === row.id ? row : r)));
  // How many people are under someone (in this solar system), at any depth.
  const under = id => {
    const kids = new Map();
    (rows || []).forEach(r => { if (r.manager_id) kids.set(r.manager_id, [...(kids.get(r.manager_id) || []), r.id]); });
    const seen = new Set([id]);
    const stack = [id];
    while (stack.length) (kids.get(stack.pop()) || []).forEach(k => { if (!seen.has(k)) { seen.add(k); stack.push(k); } });
    return seen.size - 1;
  };
  // A leader's SureLC link reaches everyone under them: reload the board quietly.
  const refresh = () => fetchDeskBoard(systemId).then(r => { if (!r.error) setRows(r.rows); });

  // The contracting sheet: one row per agent per carrier that has anything
  // on it (an agent with none gets one row), in the office's column order.
  function exportCsv() {
    const rowsOut = [];
    for (const a of agents) {
      const who = [a.name, a.corp_name || '', a.phone ? fmtPhone(a.phone) : '', a.email || '', a.npn || '', a.ein || ''];
      const used = a.cells.filter(c => c.status !== 'none' || c.pct || c.level || c.office || c.contracted || c.changes.length);
      for (const c of (used.length ? used : [null])) {
        const openChange = c ? c.changes.find(l => OPEN_LEVEL_STATUSES.includes(l.status)) : null;
        rowsOut.push([...who, c ? c.carrier : '', a.manager || '', c && c.pct ? `${c.pct}%` : '', c ? c.level : '', c ? c.office : '',
          c ? STATUS[c.status].label : '', c && c.status === 'appointed' ? c.number : '', STAGE_WORDS[a.stage], (a.progress || {}).aml_completed_on || '',
          c ? c.contracted : '', c && c.elig.from ? c.elig.from : '',
          openChange ? `${openChange.from_level ? `${openChange.from_level} to ` : ''}${openChange.to_level} (${LEVEL_STATUS[openChange.status]} ${openChange.requested_on})` : '']);
      }
    }
    downloadCSV(`contracting-${(system && system.short_name) || 'desk'}-${todayStr()}.csv`, [
      ["Agent's name", 'Corporation name', 'Phone number', 'Email', 'NPN', 'EIN', 'Carrier', 'Upline', '%', 'Level', 'Status (office use only)',
        'Carrier status (agent sees)', 'Writing number', 'Where they are', 'AML course passed', 'Contracted date', 'Level change allowed from', 'Open level change'],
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
        <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={() => setRulesOpen(true)} disabled={!system}><SlidersHorizontal size={14} aria-hidden="true" /> Carrier rules</button>
        <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={exportCsv} disabled={!agents.length}><Download size={14} aria-hidden="true" /> Export</button>
        <button type="button" className="tr-btn tr-btn-brass tr-btn-sm" onClick={() => setImporting(true)} disabled={!system}><Upload size={14} aria-hidden="true" /> Import agents</button>
      </PageHead>
      {galaxy && systems.length > 1 ? (
        <div className="tr-seg tr-desk-systems" role="tablist" aria-label="Solar system">
          {systems.map(s => <button key={s.id} type="button" role="tab" aria-selected={s.id === systemId} className={s.id === systemId ? 'tr-seg-on' : ''} onClick={() => { setSystemId(s.id); setOpenId(null); }}>{s.name}</button>)}
        </div>
      ) : null}
      {error ? <p className="tr-error" role="alert">{error}</p> : rows === null ? <p className="tr-empty">Loading…</p> : (
        <>
          <div className="tr-desk-tiles">
            {[['all', 'Agents'], ...(counts.new ? [['new', 'New from leaders']] : []), ['desk', 'Need the desk'], ['waiting', 'Waiting on carriers'], ['ready', 'Ready to submit'], ['unlicensed', 'Getting licensed'], ['stalled', 'Stalled 7+ days']].map(([id, label]) => (
              <button key={id} type="button" className={`tr-desk-tile ${filter === id ? 'tr-desk-tile-on' : ''} ${(id === 'stalled' && counts.stalled) || id === 'new' ? 'tr-desk-tile-warn' : ''}`} onClick={() => setFilter(id)} aria-pressed={filter === id}>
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
                      <strong>{a.name}{a.intake && !a.intake.seen_at ? <em className="tr-desk-new">New</em> : null}</strong>
                      <small>{a.corp_name ? `${a.corp_name} · ` : ''}{a.manager ? `Under ${a.manager}` : 'No upline'} · {notIn[a.id] ? <em className="tr-desk-notin">hasn't signed in</em> : `joined ${day(a.joined)}`}{a.stalled ? ' · ' : ''}{a.stalled ? <em>quiet {daysSince(a.touched)} days</em> : null}{a.amlFlag ? ' · ' : ''}{a.amlFlag ? <em className="tr-desk-aml-flag">{AML_WORDS[a.aml.state]}</em> : null}{a.openChanges ? ' · ' : ''}{a.openChanges ? <em className="tr-desk-level-flag">{a.openChanges === 1 ? '1 level change open' : `${a.openChanges} level changes open`}</em> : null}</small>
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
      {open ? <AgentPanel agent={open} me={user.id} system={system} under={under(open.id)} notSignedIn={!!notIn[open.id]} onClose={() => setOpenId(null)} onSaved={replace} onTeamChanged={refresh} /> : null}
      {importing && system ? <ImportPanel system={system} onClose={() => setImporting(false)} onDone={() => { setImporting(false); load(); }} /> : null}
      {rulesOpen && system ? <RulesPanel system={system} rules={rules} onSaved={setRules} onClose={() => setRulesOpen(false)} /> : null}
    </div>
  );
}

// One agent: contact, licensing, NPN, profile submitted, the team's note,
// and each carrier.
function AgentPanel({ agent: a, me, system, under = 0, notSignedIn, onClose, onSaved, onTeamChanged }) {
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
      {notSignedIn ? <SignInNudge email={a.email} /> : null}

      <IntakeNote agent={a} onSaved={onSaved} />
      <h4 className="tr-h4">Licensing</h4>
      <ol className="tr-desk-steps">
        {a.status.steps.map(s => <li key={s.key} className={a.status.done[s.key] ? 'tr-desk-step-done' : ''}>{a.status.done[s.key] ? <Check size={13} strokeWidth={3} aria-hidden="true" /> : <span aria-hidden="true" />}{s.leader || s.title}</li>)}
      </ol>
      <LicensingDates agent={a} onSaved={onSaved} />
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
      <CarrierPicker key={a.id} agent={a} system={system} under={under} onSaved={onSaved} onTeamChanged={onTeamChanged} />
      <p className="tr-desk-carrier-help">Status, writing number and note: the agent sees them. <span><Lock size={12} aria-hidden="true" /> %, level, office status, contracted date and level changes: the office only.</span></p>
      <datalist id="tr-desk-office-statuses">{OFFICE_STATUSES.map(o => <option key={o} value={o} />)}</datalist>
      <ul className="tr-desk-carrier-list">
        {a.cells.map(c => <CarrierRow key={c.carrier} agentId={a.id} cell={c} onSaved={onSaved} />)}
      </ul>
      <h4 className="tr-h4">Documents</h4>
      <p className="tr-desk-carrier-help">Contracts, welcome kits, screenshots, certificates. <span><Lock size={12} aria-hidden="true" /> Office only unless you share one with the agent.</span></p>
      <AgentDocuments key={`docs-${a.id}`} userId={a.id} me={me} desk carriers={(system && system.writing_carriers) || []} agentName={a.name} />
    </Modal>
  );
}

// What the leader asked for when they invited this agent (new agent intake).
function IntakeNote({ agent: a, onSaved }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const i = a.intake;
  if (!i) return null;
  async function seen() {
    setBusy(true); setErr('');
    const res = await deskIntakeSeen(a.id);
    setBusy(false);
    if (!res.ok) { setErr(res.error); return; }
    onSaved(res.row);
  }
  return (
    <div className={`tr-desk-intake ${i.seen_at ? '' : 'tr-desk-intake-new'}`}>
      <p className="tr-desk-intake-head"><strong>{i.seen_at ? 'From' : 'New from'} {i.by || 'their leader'}</strong> <small>{day(i.at)}{i.seen_at ? ` · seen by ${i.seen_by || 'the desk'} ${day(i.seen_at)}` : ''}</small></p>
      {Array.isArray(i.carriers) && i.carriers.length ? <p>Carriers to request: {i.carriers.join(', ')}</p> : null}
      {i.note ? <p className="tr-desk-intake-note">{i.note}</p> : null}
      {!i.seen_at ? <button type="button" className="tr-btn tr-btn-brass tr-btn-sm" onClick={seen} disabled={busy}><Check size={14} aria-hidden="true" /> {busy ? 'Saving…' : 'Got it'}</button> : null}
      {err ? <p className="tr-error" role="alert">{err}</p> : null}
    </div>
  );
}

// The licensing dates (course, exam): shown, and fixed with Edit dates.
const LIC_DATES = [['course_started_on', 'Course started'], ['course_completed_on', 'Course finished'], ['exam_on', 'Exam date'], ['exam_passed_on', 'Exam passed']];
function LicensingDates({ agent: a, onSaved }) {
  const p = a.progress || {};
  const [open, setOpen] = useState(false);
  const [vals, setVals] = useState({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const start = () => { setVals(Object.fromEntries(LIC_DATES.map(([k]) => [k, p[k] || '']))); setErr(''); setOpen(true); };
  const changed = LIC_DATES.filter(([k]) => (vals[k] || '') !== (p[k] || ''));
  async function save(e) {
    e.preventDefault();
    setBusy(true); setErr('');
    const res = await setDeskLicensing(a.id, Object.fromEntries(changed.map(([k]) => [k, vals[k] || ''])));
    setBusy(false);
    if (!res.ok) { setErr(res.error); return; }
    onSaved(res.row); setOpen(false);
  }
  if (!open) {
    const shown = LIC_DATES.filter(([k]) => p[k]);
    return (
      <p className="tr-desk-lic-dates">
        {shown.length ? shown.map(([k, label]) => <span key={k}>{label} {yearDay(p[k])}</span>) : <span>No course or exam dates on file.</span>}
        <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={start}><Pencil size={12} aria-hidden="true" /> Edit dates</button>
      </p>
    );
  }
  return (
    <form className="tr-desk-lic-form" onSubmit={save} aria-label="Licensing dates">
      {LIC_DATES.map(([k, label]) => (
        <label key={k} className="tr-desk-term tr-desk-term-date"><span>{label}</span>
          <input type="date" value={vals[k] || ''} max={k === 'exam_on' ? undefined : todayStr()} onChange={e => setVals(v => ({ ...v, [k]: e.target.value }))} aria-label={label} />
        </label>
      ))}
      <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={() => setOpen(false)}>Cancel</button>
      <button type="submit" className="tr-btn tr-btn-brass tr-btn-sm" disabled={busy || !changed.length}>{busy ? 'Saving…' : 'Save dates'}</button>
      {err ? <small className="tr-error" role="alert">{err}</small> : null}
    </form>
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
  const [contracted, setContracted] = useState(cell.contracted);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { setStatus(cell.status); setNumber(cell.number || ''); setNote(cell.note || ''); }, [cell.status, cell.number, cell.note]);
  useEffect(() => { setPct(cell.pct); setLevel(cell.level); setOffice(cell.office); setContracted(cell.contracted); }, [cell.pct, cell.level, cell.office, cell.contracted]);
  // Marking a carrier appointed: the contracted date starts as today.
  const pickStatus = v => { setStatus(v); if (v === 'appointed' && cell.status !== 'appointed' && !contracted) setContracted(todayStr()); };
  const statusChanged = status !== cell.status || (status === 'appointed' && number !== (cell.number || '')) || (['requested', 'pending', 'declined'].includes(status) && note !== (cell.note || ''));
  const termsChanged = pct.trim().replace(/%$/, '') !== cell.pct || level.trim() !== cell.level || office.trim() !== cell.office || contracted !== cell.contracted;
  async function save(e) {
    e.preventDefault();
    setBusy(true); setErr('');
    let res = { ok: true };
    if (termsChanged) {
      res = await setDeskTerms(agentId, cell.carrier, { pct: pct.trim().replace(/%$/, ''), level: level.trim(), office_status: office.trim(), contracted_on: contracted });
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
        <select id={id} value={status} onChange={e => pickStatus(e.target.value)}>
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
          <label className="tr-desk-term tr-desk-term-date"><span>Contracted</span>
            <input type="date" value={contracted} max={todayStr()} onChange={e => setContracted(e.target.value)} aria-label={`${cell.carrier} contracted date`} />
          </label>
          <label className="tr-desk-term tr-desk-term-office"><span><Lock size={11} aria-hidden="true" /> Office status</span>
            <input list="tr-desk-office-statuses" value={office} onChange={e => setOffice(e.target.value)} placeholder="Office use only" maxLength={80} aria-label={`${cell.carrier} office status (office use only)`} />
          </label>
          <button type="submit" className="tr-btn tr-btn-brass tr-btn-sm" disabled={busy || !(statusChanged || termsChanged)}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
      {cell.at && cell.status !== 'appointed' && cell.status !== 'none' ? <small>{STATUS[cell.status].label} {day(cell.at)}{cell.note ? ` · ${cell.note}` : ''}</small> : null}
      {err ? <small className="tr-error" role="alert">{err}</small> : null}
      {cell.status === 'appointed' || cell.contracted || cell.changes.length ? <LevelChanges agentId={agentId} cell={cell} onSaved={onSaved} /> : null}
    </li>
  );
}

// Which carriers an agent has, like deselecting carriers in SureLC: only
// these show on the desk and on their Contracting tab. Turn one on later
// when they're contracted with it. Can set the same for everyone under them.
function CarrierPicker({ agent: a, system, under, onSaved, onTeamChanged }) {
  const all = (system && system.writing_carriers) || [];
  const theirs = pickCarriers(all, a.carriers);
  const [editing, setEditing] = useState(false);
  const [picked, setPicked] = useState(theirs);
  const [team, setTeam] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  if (!all.length) return null;
  const first = String(a.name || '').split(' ')[0] || 'them';
  const same = picked.length === theirs.length && picked.every(c => theirs.includes(c));
  // Turned off, but something is on file for it: it stays saved, just hidden.
  const onFile = c => (a.numbers || {})[c] || (a.requests || {})[c] || (a.terms || {})[c];
  const hiding = all.filter(c => !picked.includes(c) && onFile(c));
  const toggle = c => setPicked(list => (list.includes(c) ? list.filter(x => x !== c) : all.filter(x => x === c || list.includes(x))));
  function start() { setPicked(theirs); setTeam(false); setMsg(null); setEditing(true); }
  async function save() {
    setBusy(true); setMsg(null);
    const res = await setAgentCarriers(a.id, picked.length === all.length ? null : picked, team && under > 0);
    setBusy(false);
    if (!res.ok) { setMsg({ bad: true, text: res.error }); return; }
    onSaved(res.row);
    if (res.alsoSet) onTeamChanged();
    setEditing(false);
    setMsg({ text: team && under > 0 ? `Saved for ${first} and ${res.alsoSet} ${res.alsoSet === 1 ? 'person' : 'people'} under them.` : 'Saved.' });
  }
  if (!editing) {
    return (
      <div className="tr-desk-pick">
        <p className="tr-desk-pick-sum">
          {theirs.length === all.length ? <>Has all {all.length} of {system.name}'s carriers.</> : <>Has {theirs.length} of {all.length} carriers: {theirs.join(', ')}.</>}
          {' '}<button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={start}><SlidersHorizontal size={13} aria-hidden="true" /> Choose carriers</button>
        </p>
        {msg ? <p className={msg.bad ? 'tr-error' : 'tr-desk-saved'} role={msg.bad ? 'alert' : 'status'}>{msg.text}</p> : null}
      </div>
    );
  }
  return (
    <fieldset className="tr-desk-pick tr-desk-pick-open">
      <legend>Carriers {first} has <small>(only these show on the desk and on their Contracting tab)</small></legend>
      <div className="tr-desk-pick-quick">
        <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={() => setPicked(all)}>All {all.length}</button>
        <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={() => setPicked([])}>Clear</button>
        <span className="tr-desk-pick-count" role="status">{picked.length} of {all.length} picked</span>
      </div>
      <ul className="tr-desk-pick-list">
        {all.map(c => (
          <li key={c}>
            <label className={picked.includes(c) ? 'tr-desk-pick-on' : ''}>
              <input type="checkbox" checked={picked.includes(c)} onChange={() => toggle(c)} />
              <span>{c}</span>
            </label>
          </li>
        ))}
      </ul>
      {hiding.length ? <p className="tr-desk-pick-warn">{hiding.join(', ')} {hiding.length === 1 ? 'has' : 'have'} a status, writing number or terms on file. {hiding.length === 1 ? 'It stays' : 'They stay'} saved, just hidden until you turn {hiding.length === 1 ? 'it' : 'them'} back on.</p> : null}
      {under > 0 ? (
        <label className="tr-desk-pick-team">
          <input type="checkbox" checked={team} onChange={e => setTeam(e.target.checked)} />
          <span>Same carriers for the {under} {under === 1 ? 'person' : 'people'} under {first}</span>
        </label>
      ) : null}
      {msg ? <p className={msg.bad ? 'tr-error' : 'tr-desk-saved'} role={msg.bad ? 'alert' : 'status'}>{msg.text}</p> : null}
      <div className="tr-desk-pick-acts">
        <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={() => { setEditing(false); setMsg(null); }}>Cancel</button>
        <button type="button" className="tr-btn tr-btn-brass tr-btn-sm" disabled={busy || !picked.length || (same && !team)} onClick={save}>{busy ? 'Saving…' : 'Save carriers'}</button>
      </div>
    </fieldset>
  );
}

// When the carrier allows a level change, and each request: log a new one,
// move it along (sent to carrier, approved, declined, withdrawn) or remove it.
function LevelChanges({ agentId, cell, onSaved }) {
  const { elig } = cell;
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [sure, setSure] = useState('');
  const blank = () => ({ requested_on: todayStr(), from_level: cell.level, to_level: '', to_pct: '', requested_by: '', note: '' });
  const [form, setForm] = useState(blank);
  const set = k => e => setForm(f => ({ ...f, [k]: e.target.value }));
  const early = on => !!(elig.from && on && on < elig.from);
  async function send(key, change) {
    setBusy(key); setErr('');
    const res = await saveLevelChange(agentId, cell.carrier, change);
    setBusy('');
    if (!res.ok) { setErr(res.error); return false; }
    onSaved(res.row);
    return true;
  }
  async function add(e) {
    e.preventDefault();
    if (await send('new', { ...form, to_pct: form.to_pct.trim().replace(/%$/, '') })) { setAdding(false); setForm(blank()); }
  }
  const head = elig.state === 'unknown'
    ? <span className="tr-desk-elig tr-desk-elig-unknown"><Clock size={12} aria-hidden="true" /> Add the contracted date to see when a level change is allowed.</span>
    : elig.state === 'wait'
      ? <span className="tr-desk-elig tr-desk-elig-wait"><Clock size={12} aria-hidden="true" /> Not eligible for a level change until <strong>{longDay(elig.from)}</strong> ({elig.daysLeft} {elig.daysLeft === 1 ? 'day' : 'days'}; {cell.months} months after contracting)</span>
      : <span className="tr-desk-elig tr-desk-elig-ok"><Check size={12} strokeWidth={3} aria-hidden="true" /> Eligible for a level change{cell.months ? ` since ${longDay(elig.from)} (${cell.months} months after contracting)` : ''}</span>;
  return (
    <div className="tr-desk-levels">
      <div className="tr-desk-levels-head">
        {head}
        {!adding ? <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={() => { setForm(blank()); setAdding(true); }}><Plus size={13} aria-hidden="true" /> Log level change request</button> : null}
      </div>
      {adding ? (
        <form className="tr-desk-level-form" onSubmit={add} aria-label={`${cell.carrier} level change request`}>
          <label className="tr-desk-term"><span>Requested on</span><input type="date" value={form.requested_on} max={todayStr()} onChange={set('requested_on')} aria-label={`${cell.carrier} level change requested on`} /></label>
          <label className="tr-desk-term"><span>From level</span><input value={form.from_level} onChange={set('from_level')} maxLength={40} placeholder="—" aria-label={`${cell.carrier} level change from`} /></label>
          <label className="tr-desk-term"><span>To level</span><input value={form.to_level} onChange={set('to_level')} maxLength={40} placeholder="e.g. Level 3" aria-label={`${cell.carrier} level change to`} /></label>
          <label className="tr-desk-term tr-desk-term-pct"><span>New %</span><input inputMode="decimal" value={form.to_pct} onChange={e => setForm(f => ({ ...f, to_pct: e.target.value.replace(/[^0-9.%]/g, '').slice(0, 7) }))} placeholder="—" aria-label={`${cell.carrier} level change new %`} /></label>
          <label className="tr-desk-term"><span>Requested by</span><input value={form.requested_by} onChange={set('requested_by')} maxLength={80} placeholder="e.g. their upline" aria-label={`${cell.carrier} level change requested by`} /></label>
          <label className="tr-desk-term tr-desk-term-office"><span>Note</span><input value={form.note} onChange={set('note')} maxLength={500} placeholder="Optional" aria-label={`${cell.carrier} level change note`} /></label>
          {early(form.requested_on) ? <p className="tr-desk-level-warn" role="status">That's before {longDay(elig.from)}, so {cell.carrier} may not process it yet. You can still log it.</p> : null}
          {elig.state === 'unknown' ? <p className="tr-desk-level-warn" role="status">No contracted date on file, so the desk can't check the {cell.months}-month rule.</p> : null}
          <div className="tr-desk-level-actions">
            <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={() => { setAdding(false); setErr(''); }}>Cancel</button>
            <button type="submit" className="tr-btn tr-btn-brass tr-btn-sm" disabled={busy === 'new' || !form.to_level.trim()}>{busy === 'new' ? 'Saving…' : 'Save request'}</button>
          </div>
        </form>
      ) : null}
      {cell.changes.length ? (
        <ul className="tr-desk-level-list">
          {cell.changes.map(l => (
            <li key={l.id} className={`tr-desk-level tr-desk-level-${l.status}`}>
              <span className="tr-desk-level-what">
                <strong>{l.from_level ? `${l.from_level} → ` : 'To '}{l.to_level}{l.to_pct !== null && l.to_pct !== undefined ? ` (${l.to_pct}%)` : ''}</strong>
                <small>Requested {longDay(l.requested_on)}{l.requested_by ? ` by ${l.requested_by}` : ''}{l.decided_on ? ` · ${LEVEL_STATUS[l.status].toLowerCase()} ${longDay(l.decided_on)}` : ''}{l.note ? ` · ${l.note}` : ''}</small>
                {early(l.requested_on) && OPEN_LEVEL_STATUSES.includes(l.status) ? <em className="tr-desk-level-early">Asked before {longDay(elig.from)}</em> : null}
              </span>
              <select value={l.status} disabled={!!busy} onChange={e => send(l.id, { id: l.id, status: e.target.value })} aria-label={`${cell.carrier} level change to ${l.to_level}: status`}>
                {Object.entries(LEVEL_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" disabled={!!busy} onClick={() => { if (sure === l.id) { setSure(''); send(l.id, { id: l.id, delete: true }); } else setSure(l.id); }}
                aria-label={sure === l.id ? 'Tap again to remove it' : `Remove the level change to ${l.to_level}`}>
                <Trash2 size={13} aria-hidden="true" />{sure === l.id ? ' Remove?' : ''}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {err ? <small className="tr-error" role="alert">{err}</small> : null}
    </div>
  );
}

// Months each carrier wants an agent contracted before a level change.
function RulesPanel({ system, rules, onSaved, onClose }) {
  const carriers = system.writing_carriers || [];
  const [vals, setVals] = useState(() => Object.fromEntries(carriers.map(c => [c, String(Number.isInteger(rules[c]) ? rules[c] : DEFAULT_MONTHS)])));
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null);
  const current = c => String(Number.isInteger(rules[c]) ? rules[c] : DEFAULT_MONTHS);
  async function save(c) {
    setBusy(c); setMsg(null);
    const v = vals[c].trim();
    const res = await setDeskRule(system.id, c, v === '' ? null : Number(v));
    setBusy('');
    if (!res.ok) { setMsg({ bad: true, text: res.error }); return; }
    onSaved(res.rules); setMsg({ text: `${c}: saved.` });
  }
  return (
    <Modal onClose={onClose} labelledBy="tr-desk-rules-h" className="tr-desk-rules">
      <div className="tr-row-head">
        <div>
          <h3 className="tr-h3" id="tr-desk-rules-h" style={{ margin: 0 }}>Carrier rules</h3>
          <p className="tr-subtitle">Months an agent must be contracted with a carrier before a commission level change. {DEFAULT_MONTHS} unless you change it; 0 means no wait.</p>
        </div>
        <button type="button" className="tr-icon-btn" onClick={onClose} aria-label="Close"><X size={16} /></button>
      </div>
      <ul className="tr-desk-rule-list">
        {carriers.map(c => (
          <li key={c}>
            <form onSubmit={e => { e.preventDefault(); save(c); }}>
              <label htmlFor={`tr-desk-rule-${c.replace(/\W+/g, '-')}`}>{c}</label>
              <input id={`tr-desk-rule-${c.replace(/\W+/g, '-')}`} inputMode="numeric" value={vals[c]} onChange={e => setVals(v => ({ ...v, [c]: e.target.value.replace(/\D/g, '').slice(0, 2) }))} aria-label={`${c} months before a level change`} />
              <span>months</span>
              <button type="submit" className="tr-btn tr-btn-ghost tr-btn-sm" disabled={busy === c || vals[c].trim() === current(c)}>Save</button>
            </form>
          </li>
        ))}
      </ul>
      {msg ? <p className={msg.bad ? 'tr-error' : 'tr-desk-saved'} role={msg.bad ? 'alert' : 'status'}>{msg.text}</p> : null}
    </Modal>
  );
}

// An agent the desk set up who hasn't signed in yet: email them a link to
// set their password. (They can also use "Forgot password?" with this email.)
function SignInNudge({ email }) {
  const [state, setState] = useState(null); // null | 'sending' | { ok, text }
  async function send() {
    setState('sending');
    const res = await sendSignInLink(email);
    setState({ ok: res.ok, text: res.ok ? `Sent to ${email}. The link lets them set a password and sign in.` : res.error });
  }
  return (
    <div className="tr-desk-notin-card">
      <p><strong>Hasn't signed in to PaceLedger yet.</strong> Their account is set up with {email || 'their email'}; they set a password with a sign-in link, or with "Forgot password?" on the sign-in page.</p>
      {email ? <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={send} disabled={state === 'sending'}><Send size={14} aria-hidden="true" /> {state === 'sending' ? 'Sending…' : 'Send sign-in link'}</button> : null}
      {state && state !== 'sending' ? <p className={state.ok ? 'tr-desk-ok' : 'tr-error'} role="status">{state.text}</p> : null}
    </div>
  );
}

// Import agents from a contracting spreadsheet (CSV): one row per agent per
// carrier. Shows what it found first, then sets everyone up.
function ImportPanel({ system, onClose, onDone }) {
  const [parsed, setParsed] = useState(null); // { agents, problems }
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(null);
  const [results, setResults] = useState(null);
  const [err, setErr] = useState('');
  async function pick(e) {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    setErr(''); setResults(null); setFileName(f.name);
    if (f.size > 5 * 1024 * 1024) { setErr('That file is too big. Save the sheet as CSV (under 5 MB).'); return; }
    const rows = parseCsv(await f.text());
    const out = rowsToDeskAgents(rows, system.writing_carriers || []);
    if (!out.agents.length) { setErr(out.problems[0] || 'No agents found. The first row needs column names, like Name, Email, NPN, Carrier.'); setParsed(null); return; }
    setParsed(out);
  }
  async function run() {
    setBusy(true); setErr('');
    const res = await importDeskAgents(system.id, parsed.agents, { onProgress: (d, t) => setProgress(`${d} of ${t}`) });
    setBusy(false); setProgress(null); setResults(res.results);
  }
  const withEmail = parsed ? parsed.agents.filter(a => a.email).length : 0;
  const lines = parsed ? parsed.agents.reduce((n, a) => n + a.carriers.length, 0) : 0;
  const count = k => (results || []).filter(r => r.result === k).length;
  return (
    <Modal onClose={busy ? () => {} : onClose} labelledBy="tr-desk-import-h" className="tr-desk-agent">
      <div className="tr-row-head">
        <h3 className="tr-h3" id="tr-desk-import-h" style={{ margin: 0 }}>Import agents into {system.name}</h3>
        <button type="button" className="tr-icon-btn" onClick={onClose} disabled={busy} aria-label="Close"><X size={16} /></button>
      </div>
      {!results ? (
        <>
          <p className="tr-subtitle">A contracting sheet saved as CSV, one row per agent per carrier, with columns like Name, Email, NPN, Phone, Upline, Corporation, EIN, Submitted, Carrier, Status, Writing number, Level, %. The desk's Export works too.</p>
          <p className="tr-subtitle">Agents already on PaceLedger get their desk details filled in. Anyone else gets an account set up with their email, with no email sent yet; they show here as "hasn't signed in" until they set a password.</p>
          <label className="tr-btn tr-btn-ghost tr-btn-sm tr-desk-file"><Upload size={14} aria-hidden="true" /> {fileName || 'Choose the CSV file'}<input type="file" accept=".csv,text/csv" onChange={pick} hidden /></label>
          {parsed ? (
            <div className="tr-desk-import-sum">
              <p><strong>{parsed.agents.length} agents</strong>, {lines} carrier lines. {withEmail} have an email{withEmail < parsed.agents.length ? `; ${parsed.agents.length - withEmail} without one will be skipped` : ''}.</p>
              {parsed.problems.length ? <details><summary>{parsed.problems.length} to check</summary><ul>{parsed.problems.map((p, i) => <li key={i}>{p}</li>)}</ul></details> : null}
            </div>
          ) : null}
          {err ? <p className="tr-error" role="alert">{err}</p> : null}
          <div className="tr-form-actions">
            <button type="button" className="tr-btn tr-btn-ghost" onClick={onClose} disabled={busy}>Cancel</button>
            <button type="button" className="tr-btn tr-btn-brass" onClick={run} disabled={!parsed || !withEmail || busy}>{busy ? `Importing ${progress || '…'}` : `Import ${withEmail} agents`}</button>
          </div>
        </>
      ) : (
        <>
          <p className="tr-desk-ok" role="status">{count('added')} set up, {count('updated')} updated, {count('skipped')} skipped.</p>
          <ul className="tr-desk-import-results">
            {results.map((r, i) => (
              <li key={i}><strong>{r.name}</strong> <span className={`tr-desk-import-${r.result}`}>{r.result === 'added' ? 'set up' : r.result}</span>
                {r.reason ? ` · ${r.reason}` : ''}{r.warnings && r.warnings.length ? ` · ${r.warnings.join('; ')}` : ''}</li>
            ))}
          </ul>
          <div className="tr-form-actions"><button type="button" className="tr-btn tr-btn-brass" onClick={onDone}>Done</button></div>
        </>
      )}
    </Modal>
  );
}

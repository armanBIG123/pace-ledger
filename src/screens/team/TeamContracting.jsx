// Team → Contracting (Fides): where everyone under you stands with each
// carrier, kept up to date by the contracting team on the Contracting desk,
// so nobody needs a spreadsheet by email. A Super Manager sees their whole
// solar system. Never the desk's %, levels, office status or team note.
import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, RefreshCw, Search } from 'lucide-react';
import { PageHead } from '../../components/ui.jsx';
import { systemCarriersFor } from '../../licensing.js';
import { fetchTeamContracting } from '../../data/desk.js';
import { STAGE_WORDS, STATUS, shape } from '../ContractingDesk.jsx';

const day = d => (d ? new Date(String(d).length === 10 ? `${d}T12:00:00` : d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '');
const TEAM_STAGE = { ...STAGE_WORDS, desk: 'With contracting', waiting: 'Waiting on carriers' };
const FILTERS = [
  { id: 'all', label: 'Everyone', test: () => true },
  { id: 'attention', label: 'Needs a check-in', test: a => a.stalled || a.declined > 0 },
  { id: 'unlicensed', label: 'Getting licensed', test: a => a.stage === 'unlicensed' },
  { id: 'ready', label: 'Ready to submit', test: a => a.stage === 'ready' },
  { id: 'working', label: 'With contracting', test: a => a.stage === 'desk' || a.stage === 'waiting' },
  { id: 'complete', label: 'Fully appointed', test: a => a.stage === 'complete' },
];

export function TeamContractingBody() {
  const [rows, setRows] = useState(undefined);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');
  const [openId, setOpenId] = useState(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let off = false;
    fetchTeamContracting().then(res => {
      if (off) return;
      if (!res.ok) { setErr(res.error); setRows([]); return; }
      setErr(''); setRows(res.rows);
    });
    return () => { off = true; };
  }, [tick]);
  const agents = useMemo(() => (rows || []).map(r => {
    const all = systemCarriersFor({ solar_system_id: r.solar_system_id }) || [];
    return shape(r, { id: r.solar_system_id, writing_carriers: all });
  }), [rows]);
  const counts = Object.fromEntries(FILTERS.map(f => [f.id, agents.filter(f.test).length]));
  const needle = q.trim().toLowerCase();
  const shown = agents.filter(a => (FILTERS.find(f => f.id === filter) || FILTERS[0]).test(a))
    .filter(a => !needle || [a.name, a.manager, a.npn].some(x => String(x || '').toLowerCase().includes(needle)));

  return (
    <div className="tr-team-ct">
      <PageHead title="Contracting" sub="Where everyone on your team stands with each carrier. The contracting team keeps it up to date." />
      {err ? <p className="tr-error" role="alert">{err}</p> : null}
      {rows === undefined ? <p className="tr-empty">Loading…</p> : rows === null ? (
        <div className="tr-card"><p className="tr-empty">This arrives with the next database update.</p></div>
      ) : (
        <>
          <div className="tr-desk-tiles">
            {[['all', 'On your team'], ['attention', 'Need a check-in'], ['working', 'With contracting'], ['complete', 'Fully appointed']].map(([id, label]) => (
              <button key={id} type="button" className={`tr-desk-tile ${filter === id ? 'tr-desk-tile-on' : ''} ${id === 'attention' && counts.attention ? 'tr-desk-tile-warn' : ''}`} onClick={() => setFilter(id)} aria-pressed={filter === id}>
                <strong>{counts[id]}</strong><span>{label}</span>
              </button>
            ))}
          </div>
          <div className="tr-desk-tools">
            <label className="tr-desk-search"><Search size={15} aria-hidden="true" /><input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Find someone" aria-label="Find someone" /></label>
            <div className="tr-desk-filters" role="group" aria-label="Show">
              {FILTERS.map(f => <button key={f.id} type="button" className={`tr-desk-chip ${filter === f.id ? 'tr-desk-chip-on' : ''}`} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>{f.label} <span>{counts[f.id]}</span></button>)}
              <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={() => setTick(t => t + 1)}><RefreshCw size={13} aria-hidden="true" /> Refresh</button>
            </div>
          </div>
          {!shown.length ? <div className="tr-card"><p className="tr-empty">{agents.length ? 'Nobody here right now.' : 'Nobody on your team yet.'}</p></div> : (
            <ul className="tr-desk-list tr-team-ct-list">
              {shown.map(a => {
                const open = openId === a.id;
                return (
                  <li key={a.id} className={open ? 'tr-team-ct-open' : ''}>
                    <button type="button" className="tr-desk-row" onClick={() => setOpenId(open ? null : a.id)} aria-expanded={open}
                      aria-label={`${a.name}: ${TEAM_STAGE[a.stage]}, ${a.appointed} of ${a.total} carriers`}>
                      <span className="tr-desk-who">
                        <strong>{a.name}</strong>
                        <small>{a.manager ? `Under ${a.manager}` : 'No upline'}{a.stalled ? ' · ' : ''}{a.stalled ? <em>nothing new in 7+ days</em> : null}{a.declined ? ' · ' : ''}{a.declined ? <em className="tr-desk-aml-flag">{a.declined} declined</em> : null}</small>
                      </span>
                      <span className={`tr-desk-stage tr-desk-stage-${a.stage}`}>{TEAM_STAGE[a.stage]}<small>{a.status.next ? `Next: ${a.status.next.leader || a.status.next.title}` : `${a.status.doneCount} of ${a.status.total} steps`}</small></span>
                      <span className="tr-desk-carriers">
                        <span className="tr-desk-count">{a.appointed}/{a.total}</span>
                        <span className="tr-desk-dots" aria-hidden="true">
                          {a.cells.map(c => <i key={c.carrier} className={`tr-desk-dot tr-desk-dot-${c.status}`} title={`${c.carrier}: ${STATUS[c.status].label}`} />)}
                        </span>
                        {open ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
                      </span>
                    </button>
                    {open ? (
                      <ul className="tr-team-ct-carriers">
                        {a.cells.map(c => (
                          <li key={c.carrier} className={`tr-team-ct-carrier tr-team-ct-${c.status}`}>
                            <span className="tr-team-ct-name"><i className={`tr-desk-dot tr-desk-dot-${c.status}`} aria-hidden="true" />{c.carrier}</span>
                            <span className="tr-team-ct-state">
                              {STATUS[c.status].label}
                              {c.number ? ` · #${c.number}` : ''}
                              {c.contracted ? ` · contracted ${day(c.contracted)}` : c.at && c.status !== 'appointed' ? ` · ${day(c.at)}` : ''}
                            </span>
                            {c.note && c.status !== 'appointed' ? <span className="tr-team-ct-note">{c.note}</span> : null}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

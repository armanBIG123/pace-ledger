// Clients → Leads: purchased leads. Upload a vendor's spreadsheet, hand the
// leads out to your team, and work your own with one tap per call. Sold
// and Appointment set put the person on your Clients list. Vendors shows
// what each vendor's leads cost and brought in. Helpers: lib/leads.js.
import { useMemo, useRef, useState } from 'react';
import { PhoneCall, Upload, Users } from 'lucide-react';
import { changed, useLive } from '../data/live.js';
import { assignLeads, fetchLeads, insertLeads, updateLead } from '../data/leads.js';
import { fetchTeamMembers, seesTeam } from '../data/team.js';
import { fetchSoldPolicies } from '../data/appointments.js';
import { insertProspect, prospectToAppointmentPrefill, updateClientDetails, updateProspectOutcome } from '../data/prospects.js';
import { ALL_CHARACTERISTICS } from '../data/prospects.js';
import { agentReport, callOrder, dealOut, guessColumns, LEAD_FIELDS, LEAD_FILTERS, LEAD_RESULTS, LEAD_STATUS_LABEL, LEAD_TYPES, leadAgeDays, leadTypeLabel, parseCsv, phoneDigits, rowsToLeads, vendorReport } from '../lib/leads.js';
import { fmtCurrency } from '../lib/format.js';
import { todayStr } from '../lib/dates.js';
import { Modal, SkeletonCards } from '../components/ui.jsx';

const NONE = [];
const pct = x => `${Math.round(x * 100)}%`;
const ago = n => (n === 0 ? 'today' : n === 1 ? '1 day old' : `${n} days old`);
const whenShort = iso => new Date(iso).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

async function loadAll(user) {
  const [res, team, policies] = await Promise.all([
    fetchLeads(), seesTeam(user) ? fetchTeamMembers(user).catch(() => []) : Promise.resolve([]), fetchSoldPolicies().catch(() => []),
  ]);
  // Your team, without you (Super Managers' and super admins' lists have you in them).
  return { ...res, team: (team || []).filter(p => p.id !== user.id), policies };
}

// onLogAppointment(prefill): the appointment form. onOpenClient(key, name):
// their profile on Clients.
export function LeadsBody({ user, onLogAppointment, onOpenClient }) {
  const live = useLive(['leads', user.id], () => loadAll(user), { topics: ['leads'] });
  const data = live.data;
  const leads = (data && data.leads) || NONE;
  const team = (data && data.team) || NONE;
  const [view, setView] = useState('mine');
  const [uploading, setUploading] = useState(false);
  const [flash, setFlash] = useState(null);
  const runsLeads = seesTeam(user) || leads.some(l => l.uploadedBy === user.id && l.ownerId !== user.id);

  if (!data) return <SkeletonCards count={3} />;
  if (data.ok === false && data.missing) return <div className="tr-card"><p className="tr-empty">Leads need the latest database update. Ask Claude to check the migrations ran.</p></div>;

  const mine = leads.filter(l => l.ownerId === user.id);
  const done = msg => { setFlash(msg); changed('leads'); live.reload(); };
  return (
    <div className="tr-leads">
      <div className="tr-row-head tr-leads-head">
        <h1 className="tr-h2">Leads</h1>
        <button type="button" className="tr-btn tr-btn-brass" onClick={() => setUploading(true)}><Upload size={15} aria-hidden="true" /> Upload leads</button>
      </div>
      {runsLeads ? (
        <div className="tr-seg tr-seg-view" role="group" aria-label="Show">
          <button type="button" className={view === 'mine' ? 'tr-seg-on' : ''} aria-pressed={view === 'mine'} onClick={() => setView('mine')}>My leads</button>
          <button type="button" className={view === 'team' ? 'tr-seg-on' : ''} aria-pressed={view === 'team'} onClick={() => setView('team')}>Hand out</button>
          <button type="button" className={view === 'vendors' ? 'tr-seg-on' : ''} aria-pressed={view === 'vendors'} onClick={() => setView('vendors')}>Vendors</button>
        </div>
      ) : null}
      {flash ? (
        <div className="tr-flash" role="status">
          {flash.text}
          {flash.open ? <> <button type="button" className="tr-link-btn tr-cl-inline" onClick={() => onOpenClient(flash.open.key, flash.open.name)}>Open {flash.open.name}</button></> : null}
        </div>
      ) : null}
      {view === 'mine' || !runsLeads ? <MyLeads user={user} leads={mine} onDone={done} onLogAppointment={onLogAppointment} />
        : view === 'team' ? <HandOut user={user} leads={leads.filter(l => l.uploadedBy === user.id || l.ownerId !== user.id)} team={team} onDone={done} />
        : <Vendors leads={leads} policies={data.policies || NONE} />}
      {uploading ? <UploadLeads user={user} team={team} existing={leads} onClose={() => setUploading(false)} onSaved={msg => { setUploading(false); done(msg); }} /> : null}
    </div>
  );
}

// ---- My leads: one tap per call ---------------------------------------------
function MyLeads({ user, leads, onDone, onLogAppointment }) {
  const [filter, setFilter] = useState('call');
  const [busy, setBusy] = useState('');
  const [callback, setCallback] = useState(null); // the lead asking for a time
  const counts = Object.fromEntries(LEAD_FILTERS.map(f => [f.key, leads.filter(f.has).length]));
  const f = LEAD_FILTERS.find(x => x.key === filter);
  const shown = callOrder(leads.filter(l => f.has(l) || (filter === 'call' && l.status === 'callback' && l.callbackAt && new Date(l.callbackAt) <= new Date())));

  // Put them on your Clients list (once), with what the lead says about them.
  async function toClient(l) {
    if (l.prospectId) return l.prospectId;
    const form = { firstName: l.firstName, lastName: l.lastName || '-', age: l.age || '', relationshipStrength: 0, notes: [l.vendor && `Lead from ${l.vendor}`, leadTypeLabel(l.leadType)].filter(Boolean).join(' · '),
      source: 'Purchased lead', email: l.email, phone: l.phone };
    ALL_CHARACTERISTICS.forEach(c => { form[c.key] = false; });
    const res = await insertProspect(user.id, form);
    if (!res.ok) throw new Error(res.error || 'not saved');
    if (l.dateOfBirth || l.state) await updateClientDetails(res.record.id, { dateOfBirth: l.dateOfBirth || null, state: l.state || null, beneficiaries: null }).catch(() => {});
    return res.record;
  }
  async function tap(l, result, extra = {}) {
    setBusy(l.id);
    try {
      const changes = { status: result, attempts: l.attempts + 1, lastAttemptAt: new Date().toISOString(), callbackAt: result === 'callback' ? extra.callbackAt : null };
      let prospect = null;
      if (result === 'appointment' || result === 'sold') {
        prospect = await toClient(l);
        if (typeof prospect === 'object') changes.prospectId = prospect.id;
        if (result === 'sold') await updateProspectOutcome(typeof prospect === 'object' ? prospect.id : prospect, { markedSold: true });
      }
      const res = await updateLead(l.id, changes);
      if (!res.ok) throw new Error(res.error);
      const name = `${l.firstName} ${l.lastName}`.trim();
      const key = `p:${changes.prospectId || l.prospectId}`;
      if (result === 'appointment' && typeof prospect === 'object' && onLogAppointment) {
        onDone({ text: `${name} is on your Clients list.` });
        onLogAppointment(prospectToAppointmentPrefill(prospect));
        return;
      }
      if (result === 'appointment') onDone({ text: `${name}: appointment set. Book it from their profile.`, open: { key, name } });
      else if (result === 'sold') onDone({ text: `Nice! ${name} is on your Clients list as sold. Log the appointment there so the premium counts.`, open: { key, name } });
      else onDone({ text: `${name}: ${LEAD_STATUS_LABEL[result].toLowerCase()}.` });
    } catch (e) {
      onDone({ text: `Couldn't save that. Check your connection and try again.` });
    } finally { setBusy(''); }
  }

  if (!leads.length) {
    return <div className="tr-card"><p className="tr-empty">No leads yet. When your leader hands you leads, or you upload your own, they show here, freshest first.</p></div>;
  }
  return (
    <>
      <div className="tr-cl-subbar tr-leads-filters">
        {LEAD_FILTERS.map(x => (
          <button key={x.key} type="button" className={`tr-cl-pill ${filter === x.key ? 'tr-cl-pill-on' : ''}`} aria-pressed={filter === x.key} onClick={() => setFilter(x.key)}>
            {x.label} <span className="tr-cl-count">{counts[x.key]}</span>
          </button>
        ))}
      </div>
      {shown.length ? (
        <ul className="tr-leads-list">
          {shown.map(l => {
            const age = leadAgeDays(l);
            const due = l.status === 'callback' && l.callbackAt;
            const dial = phoneDigits(l.phone);
            return (
              <li key={l.id} className="tr-card tr-lead">
                <div className="tr-lead-top">
                  <div className="tr-lead-who">
                    <strong>{l.firstName} {l.lastName}</strong>
                    <span className="tr-cl-muted">{[l.age ? `${l.age}` : '', [l.city, l.state].filter(Boolean).join(', '), leadTypeLabel(l.leadType), l.vendor].filter(Boolean).join(' · ')}</span>
                  </div>
                  <span className={`tr-lead-age ${age <= 2 ? 'tr-lead-fresh' : age >= 14 ? 'tr-lead-old' : ''}`}>{ago(age)}</span>
                </div>
                <div className="tr-lead-meta">
                  <span className={`tr-status tr-status-${l.status === 'sold' ? 'green' : l.status === 'appointment' ? 'violet' : l.status === 'callback' ? 'amber' : 'none'}`}>{LEAD_STATUS_LABEL[l.status]}</span>
                  {due ? <span className="tr-cl-muted">Call back {whenShort(l.callbackAt)}</span> : null}
                  {l.attempts ? <span className="tr-cl-muted">{l.attempts} call{l.attempts === 1 ? '' : 's'}</span> : null}
                  {dial ? <a className="tr-btn tr-btn-ghost tr-btn-sm" href={`tel:${dial}`}><PhoneCall size={13} aria-hidden="true" /> {l.phone}</a> : <span className="tr-cl-muted">No phone</span>}
                </div>
                {l.extra ? <details className="tr-lead-extra"><summary>More from the vendor</summary><pre>{l.extra}</pre></details> : null}
                {LEAD_FILTERS.find(x => x.key === 'closed').has(l) || l.status === 'sold' ? null : (
                  <div className="tr-lead-acts" role="group" aria-label={`How the call with ${l.firstName} went`}>
                    {LEAD_RESULTS.map(r => (
                      <button key={r.value} type="button" className={`tr-pill-btn ${r.value === 'appointment' || r.value === 'sold' ? 'tr-pill-good' : ''}`} disabled={busy === l.id}
                        onClick={() => (r.value === 'callback' ? setCallback(l) : tap(l, r.value))}>{r.label}</button>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : <div className="tr-card"><p className="tr-empty">Nothing here right now.</p></div>}
      {callback ? <CallbackModal lead={callback} onClose={() => setCallback(null)} onSave={at => { const l = callback; setCallback(null); tap(l, 'callback', { callbackAt: at }); }} /> : null}
    </>
  );
}

function CallbackModal({ lead, onClose, onSave }) {
  const tomorrow = new Date(Date.now() + 864e5);
  const [date, setDate] = useState(`${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`);
  const [time, setTime] = useState('10:00');
  return (
    <Modal onClose={onClose} labelledBy="lead-cb-h">
      <h3 className="tr-h3" id="lead-cb-h">When should you call {lead.firstName} back?</h3>
      <div className="tr-form-grid">
        <label className="tr-field"><span>Day</span><input type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
        <label className="tr-field"><span>Time</span><input type="time" value={time} onChange={e => setTime(e.target.value)} /></label>
      </div>
      <div className="tr-form-actions">
        <button type="button" className="tr-btn tr-btn-ghost" onClick={onClose}>Cancel</button>
        <button type="button" className="tr-btn tr-btn-brass" disabled={!date} onClick={() => onSave(new Date(`${date}T${time || '10:00'}:00`).toISOString())}>Save call back</button>
      </div>
    </Modal>
  );
}

// ---- Hand out: give leads to your team ------------------------------------
function HandOut({ user, leads, team, onDone }) {
  const [picked, setPicked] = useState(() => new Set());
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState('unassigned');
  const people = useMemo(() => [{ id: user.id, display_name: `${user.displayName} (me)` }, ...team.filter(p => p.id !== user.id)], [team, user.id, user.displayName]);
  const nameOf = id => (people.find(p => p.id === id) || {}).display_name || 'Someone';
  const rows = agentReport(leads).filter(r => r.ownerId).sort((a, b) => b.leads - a.leads);
  const list = leads.filter(l => (show === 'unassigned' ? !l.ownerId : show === 'untouched' ? l.status === 'new' && l.ownerId && l.ownerId !== user.id : true));
  const toggle = id => setPicked(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  async function give() {
    setBusy(true);
    const res = await assignLeads([...picked], to === '__none__' ? null : to);
    setBusy(false);
    if (!res.ok) { onDone({ text: res.error }); return; }
    const n = picked.size;
    setPicked(new Set());
    onDone({ text: to === '__none__' ? `Took back ${n} lead${n === 1 ? '' : 's'}.` : `Gave ${n} lead${n === 1 ? '' : 's'} to ${nameOf(to).replace(' (me)', '')}.` });
  }
  const unassigned = leads.filter(l => !l.ownerId).length;
  return (
    <>
      <section className="tr-card tr-cl-card">
        <h3 className="tr-cl-h">Who has leads</h3>
        {rows.length ? (
          <table className="tr-table tr-leads-table">
            <thead><tr><th>Agent</th><th>Leads</th><th>Not called yet</th><th>Appointments</th><th>Sold</th></tr></thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.ownerId}><td>{nameOf(r.ownerId)}</td><td>{r.leads}</td><td className={r.untouched > 10 ? 'tr-count-warn' : ''}>{r.untouched}</td><td>{r.appointments}</td><td>{r.sold}</td></tr>
              ))}
            </tbody>
          </table>
        ) : <p className="tr-empty">No one has leads yet.</p>}
        <p className="tr-cl-muted">{unassigned} lead{unassigned === 1 ? '' : 's'} not handed out yet.</p>
      </section>
      <div className="tr-cl-subbar">
        {[['unassigned', 'Not handed out'], ['untouched', 'Given, not called yet'], ['all', 'All']].map(([k, label]) => (
          <button key={k} type="button" className={`tr-cl-pill ${show === k ? 'tr-cl-pill-on' : ''}`} aria-pressed={show === k} onClick={() => { setShow(k); setPicked(new Set()); }}>{label}</button>
        ))}
      </div>
      {list.length ? (
        <section className="tr-card tr-cl-card">
          <div className="tr-leads-give">
            <label className="tr-checkbox-field">
              <input type="checkbox" checked={picked.size === list.length && list.length > 0} onChange={e => setPicked(e.target.checked ? new Set(list.map(l => l.id)) : new Set())} />
              <span>{picked.size ? `${picked.size} picked` : 'Pick all'}</span>
            </label>
            <select aria-label="Give the picked leads to" value={to} onChange={e => setTo(e.target.value)}>
              <option value="">Give to…</option>
              {people.map(p => <option key={p.id} value={p.id}>{p.display_name}</option>)}
              <option value="__none__">Take back (nobody)</option>
            </select>
            <button type="button" className="tr-btn tr-btn-brass tr-btn-sm" disabled={!picked.size || !to || busy} onClick={give}><Users size={14} aria-hidden="true" /> {busy ? 'Saving…' : 'Hand out'}</button>
          </div>
          <ul className="tr-leads-pick">
            {list.map(l => (
              <li key={l.id}>
                <label className="tr-checkbox-field">
                  <input type="checkbox" checked={picked.has(l.id)} onChange={() => toggle(l.id)} />
                  <span><strong>{l.firstName} {l.lastName}</strong> <span className="tr-cl-muted">{[l.state, leadTypeLabel(l.leadType), l.vendor, ago(leadAgeDays(l)), l.ownerId ? nameOf(l.ownerId) : 'not handed out', LEAD_STATUS_LABEL[l.status]].filter(Boolean).join(' · ')}</span></span>
                </label>
              </li>
            ))}
          </ul>
        </section>
      ) : <div className="tr-card"><p className="tr-empty">Nothing here right now.</p></div>}
    </>
  );
}

// ---- Vendors: what each vendor's leads cost and brought in ----------------
function Vendors({ leads, policies }) {
  const rows = vendorReport(leads, policies);
  if (!rows.length) return <div className="tr-card"><p className="tr-empty">Upload leads to see what each vendor brings in.</p></div>;
  return (
    <section className="tr-card tr-cl-card">
      <h3 className="tr-cl-h">Vendors</h3>
      <table className="tr-table tr-leads-table">
        <thead><tr><th>Vendor</th><th>Leads</th><th>Spent</th><th>Reached</th><th>Appointments</th><th>Sold</th><th>Cost per sale</th><th>Premium</th><th>Premium per $1</th></tr></thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.vendor}>
              <td>{r.vendor}</td><td>{r.leads}</td><td>{fmtCurrency(r.spent)}</td><td>{r.worked ? pct(r.contactRate) : '—'}</td><td>{r.appointments}</td><td>{r.sold}</td>
              <td>{r.costPerSale != null ? fmtCurrency(Math.round(r.costPerSale)) : '—'}</td><td>{fmtCurrency(r.premium)}</td>
              <td className={r.returnRatio != null && r.returnRatio >= 3 ? 'tr-leads-good' : ''}>{r.returnRatio != null ? `$${r.returnRatio.toFixed(2)}` : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="tr-cl-muted">Reached: of the leads called, how many picked up. Premium: what's been written for clients who came from these leads (declined and lapsed policies left out).</p>
    </section>
  );
}

// ---- Upload a vendor's spreadsheet ------------------------------------------
function UploadLeads({ user, team, existing, onClose, onSaved }) {
  const fileRef = useRef(null);
  const [rows, setRows] = useState(null);
  const [fileName, setFileName] = useState('');
  const [map, setMap] = useState({});
  const [vendor, setVendor] = useState('');
  const [leadType, setLeadType] = useState('final_expense');
  const [cost, setCost] = useState('');
  const [give, setGive] = useState('me'); // me | none | split | <person id>
  const [split, setSplit] = useState(() => new Set());
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const known = useMemo(() => new Set(existing.map(l => phoneDigits(l.phone)).filter(Boolean)), [existing]);
  const parsed = rows ? rowsToLeads(rows, map, { known, today: todayStr() }) : null;
  const vendors = [...new Set(existing.map(l => l.vendor).filter(Boolean))];

  async function pickFile(e) {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    setErr('');
    if (!/\.csv$/i.test(f.name) && f.type !== 'text/csv') { setErr('Pick a .csv file. In Excel or Google Sheets: File → Download (or Save as) → CSV.'); return; }
    const text = await f.text();
    const r = parseCsv(text);
    if (r.length < 2) { setErr("That file doesn't have any leads in it."); return; }
    setRows(r); setFileName(f.name); setMap(guessColumns(r[0]));
  }
  async function save() {
    if (!parsed || !parsed.leads.length) { setErr('No leads to save.'); return; }
    if (cost !== '' && !(Number(cost) >= 0 && Number(cost) <= 10000)) { setErr("That cost per lead doesn't look right."); return; }
    const owners = give === 'me' ? [user.id] : give === 'none' ? [] : give === 'split' ? [...split] : [give];
    if (give === 'split' && !owners.length) { setErr('Pick who to split them between.'); return; }
    setBusy(true);
    const res = await insertLeads(user.id, dealOut(parsed.leads, owners), { vendor: vendor.trim(), leadType, cost, batchName: fileName });
    setBusy(false);
    if (!res.ok) { setErr(res.saved ? `Saved ${res.saved}, then: ${res.error}` : res.error); return; }
    onSaved({ text: `Uploaded ${res.saved} lead${res.saved === 1 ? '' : 's'}${owners.length > 1 ? `, split between ${owners.length} people` : ''}.` });
  }
  const header = rows ? rows[0] : [];
  return (
    <Modal onClose={onClose} labelledBy="lead-up-h" className="tr-leads-upload">
      <h3 className="tr-h3" id="lead-up-h">Upload leads</h3>
      <p className="tr-cl-muted">Use the spreadsheet from your lead vendor, saved as CSV. Each row is one lead. Names and phone numbers already in your leads are skipped.</p>
      <input ref={fileRef} type="file" accept=".csv,text/csv" onChange={pickFile} aria-label="Spreadsheet (CSV)" />
      {rows ? (
        <>
          <h4 className="tr-h4">Columns</h4>
          <div className="tr-form-grid tr-leads-map">
            {LEAD_FIELDS.map(f => (
              <label key={f.key} className="tr-field">
                <span>{f.label}</span>
                <select value={map[f.key] ?? ''} onChange={e => setMap(m => { const n = { ...m }; if (e.target.value === '') delete n[f.key]; else n[f.key] = Number(e.target.value); return n; })}>
                  <option value="">— none —</option>
                  {header.map((h, i) => <option key={i} value={i}>{String(h).trim() || `Column ${i + 1}`}</option>)}
                </select>
              </label>
            ))}
          </div>
          <h4 className="tr-h4">About these leads</h4>
          <div className="tr-form-grid">
            <label className="tr-field"><span>Vendor</span><input list="lead-vendors" value={vendor} maxLength={80} onChange={e => setVendor(e.target.value)} placeholder="Who you bought them from" /></label>
            <datalist id="lead-vendors">{vendors.map(v => <option key={v} value={v} />)}</datalist>
            <label className="tr-field"><span>Lead type</span>
              <select value={leadType} onChange={e => setLeadType(e.target.value)}>{LEAD_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}</select>
            </label>
            <label className="tr-field"><span>Cost per lead</span><input type="text" inputMode="decimal" value={cost} onChange={e => setCost(e.target.value.replace(/[$,\s]/g, ''))} placeholder="e.g. 28" /></label>
            <label className="tr-field"><span>Give them to</span>
              <select value={give} onChange={e => setGive(e.target.value)}>
                <option value="me">Me</option>
                {team.length ? <option value="split">Split evenly between…</option> : null}
                {team.map(p => <option key={p.id} value={p.id}>{p.display_name}</option>)}
                {team.length ? <option value="none">Nobody yet (hand out later)</option> : null}
              </select>
            </label>
          </div>
          {give === 'split' ? (
            <div className="tr-leads-split" role="group" aria-label="Split between">
              {[{ id: user.id, display_name: 'Me' }, ...team].map(p => (
                <label key={p.id} className="tr-checkbox-field">
                  <input type="checkbox" checked={split.has(p.id)} onChange={() => setSplit(s => { const n = new Set(s); if (n.has(p.id)) n.delete(p.id); else n.add(p.id); return n; })} />
                  <span>{p.display_name}</span>
                </label>
              ))}
            </div>
          ) : null}
          <p className="tr-leads-sum" role="status">
            <strong>{parsed.leads.length}</strong> lead{parsed.leads.length === 1 ? '' : 's'} ready
            {cost !== '' && Number(cost) > 0 ? ` · ${fmtCurrency(Math.round(Number(cost) * parsed.leads.length * 100) / 100)} spent` : ''}
            {parsed.skipped.duplicate ? ` · ${parsed.skipped.duplicate} already in your leads` : ''}
            {parsed.skipped.noName ? ` · ${parsed.skipped.noName} without a name` : ''}
            {parsed.skipped.tooMany ? ` · ${parsed.skipped.tooMany} over the 2,000 limit (upload them next)` : ''}
          </p>
          {parsed.leads.length ? (
            <p className="tr-cl-muted">First one: {parsed.leads[0].firstName} {parsed.leads[0].lastName}{parsed.leads[0].phone ? `, ${parsed.leads[0].phone}` : ''}{parsed.leads[0].state ? `, ${parsed.leads[0].state}` : ''}</p>
          ) : null}
        </>
      ) : null}
      {err ? <div className="tr-error" role="alert">{err}</div> : null}
      <div className="tr-form-actions">
        <button type="button" className="tr-btn tr-btn-ghost" onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className="tr-btn tr-btn-brass" onClick={save} disabled={busy || !parsed || !parsed.leads.length}>{busy ? 'Saving…' : `Save ${parsed ? parsed.leads.length : ''} leads`}</button>
      </div>
    </Modal>
  );
}

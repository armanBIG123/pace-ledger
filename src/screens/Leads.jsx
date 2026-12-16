// Clients → Leads: purchased leads, where a solar system has leads on
// (Fides). Agents work their own with one tap per call and order more (no
// prices). Leaders hand leads out to their team. The office (Super
// Managers, super admins) uploads a vendor's spreadsheet, fills orders, and
// is the only one who sees the vendor and cost (Vendors). Sold and
// Appointment set put the person on your Clients list. Helpers: lib/leads.js.
import { useMemo, useRef, useState } from 'react';
import { PhoneCall, ShoppingCart, Upload, Users } from 'lucide-react';
import { changed, useLive } from '../data/live.js';
import { assignLeads, fetchBatches, fetchLeads, fetchOrders, insertLeads, isLeadsOffice, leadsSystemFor, placeOrder, updateLead, updateOrder } from '../data/leads.js';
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
  const office = isLeadsOffice(user);
  const [res, team, policies, batches, orders] = await Promise.all([
    fetchLeads(), seesTeam(user) ? fetchTeamMembers(user).catch(() => []) : Promise.resolve([]), office ? fetchSoldPolicies().catch(() => []) : Promise.resolve([]),
    office ? fetchBatches() : Promise.resolve({}), fetchOrders(),
  ]);
  // Your team, without you (Super Managers' and super admins' lists have you in them).
  return { ...res, team: (team || []).filter(p => p.id !== user.id), policies, batches, orders };
}
const NO_BATCHES = {};

// onLogAppointment(prefill): the appointment form. onOpenClient(key, name):
// their profile on Clients.
export function LeadsBody({ user, onLogAppointment, onOpenClient }) {
  const live = useLive(['leads', user.id], () => loadAll(user), { topics: ['leads'] });
  const data = live.data;
  const leads = (data && data.leads) || NONE;
  const team = (data && data.team) || NONE;
  const [view, setView] = useState('mine');
  const [uploading, setUploading] = useState(false);
  const [ordering, setOrdering] = useState(false);
  const [flash, setFlash] = useState(null);
  const office = isLeadsOffice(user);
  const handsOut = office || seesTeam(user);
  const batches = (data && data.batches) || NO_BATCHES;
  const orders = (data && data.orders) || NONE;
  const openOrders = orders.filter(o => o.status === 'open' && (office ? true : o.userId === user.id)).length;

  if (!data) return <SkeletonCards count={3} />;
  if (data.ok === false && data.missing) return <div className="tr-card"><p className="tr-empty">Leads need the latest database update. Ask Claude to check the migrations ran.</p></div>;

  const mine = leads.filter(l => l.ownerId === user.id);
  const done = msg => { setFlash(msg); changed('leads'); live.reload(); };
  return (
    <div className="tr-leads">
      <div className="tr-row-head tr-leads-head">
        <h1 className="tr-h2">Leads</h1>
        <div className="tr-leads-head-acts">
          <button type="button" className={`tr-btn ${office ? 'tr-btn-ghost' : 'tr-btn-brass'}`} onClick={() => setOrdering(true)}><ShoppingCart size={15} aria-hidden="true" /> Order leads</button>
          {office ? <button type="button" className="tr-btn tr-btn-brass" onClick={() => setUploading(true)}><Upload size={15} aria-hidden="true" /> Upload leads</button> : null}
        </div>
      </div>
      <div className="tr-seg tr-seg-view" role="group" aria-label="Show">
        {[['mine', 'My leads'], handsOut ? ['team', 'Hand out'] : null, ['orders', `${office ? 'Orders' : 'My orders'}${openOrders ? ` (${openOrders})` : ''}`], office ? ['vendors', 'Vendors'] : null].filter(Boolean).map(([k, label]) => (
          <button key={k} type="button" className={view === k ? 'tr-seg-on' : ''} aria-pressed={view === k} onClick={() => setView(k)}>{label}</button>
        ))}
      </div>
      {flash ? (
        <div className="tr-flash" role="status">
          {flash.text}
          {flash.open ? <> <button type="button" className="tr-link-btn tr-cl-inline" onClick={() => onOpenClient(flash.open.key, flash.open.name)}>Open {flash.open.name}</button></> : null}
        </div>
      ) : null}
      {view === 'team' && handsOut ? <HandOut user={user} leads={leads} team={team} batches={batches} onDone={done} />
        : view === 'orders' ? <Orders user={user} orders={orders} office={office} team={team} onDone={done} />
        : view === 'vendors' && office ? <Vendors leads={leads.map(l => ({ ...l, vendor: (batches[l.batchId] || {}).vendor || '', cost: (batches[l.batchId] || {}).cost ?? null }))} policies={data.policies || NONE} />
        : <MyLeads user={user} leads={mine} onDone={done} onLogAppointment={onLogAppointment} />}
      {uploading && office ? <UploadLeads user={user} team={team} existing={leads} batches={batches} onClose={() => setUploading(false)} onSaved={msg => { setUploading(false); done(msg); }} /> : null}
      {ordering ? <OrderLeads user={user} onClose={() => setOrdering(false)} onSaved={msg => { setOrdering(false); setView('orders'); done(msg); }} /> : null}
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
    const form = { firstName: l.firstName, lastName: l.lastName || '-', age: l.age || '', relationshipStrength: 0, notes: ['Purchased lead', leadTypeLabel(l.leadType)].filter(Boolean).join(' · '),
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
    return <div className="tr-card"><p className="tr-empty">No leads yet. Tap Order leads to ask the office for some. When leads are handed to you, they show here, freshest first.</p></div>;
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
                    <span className="tr-cl-muted">{[l.age ? `${l.age}` : '', [l.city, l.state].filter(Boolean).join(', '), leadTypeLabel(l.leadType)].filter(Boolean).join(' · ')}</span>
                  </div>
                  <span className={`tr-lead-age ${age <= 2 ? 'tr-lead-fresh' : age >= 14 ? 'tr-lead-old' : ''}`}>{ago(age)}</span>
                </div>
                <div className="tr-lead-meta">
                  <span className={`tr-status tr-status-${l.status === 'sold' ? 'green' : l.status === 'appointment' ? 'violet' : l.status === 'callback' ? 'amber' : 'none'}`}>{LEAD_STATUS_LABEL[l.status]}</span>
                  {due ? <span className="tr-cl-muted">Call back {whenShort(l.callbackAt)}</span> : null}
                  {l.attempts ? <span className="tr-cl-muted">{l.attempts} call{l.attempts === 1 ? '' : 's'}</span> : null}
                  {dial ? <a className="tr-btn tr-btn-ghost tr-btn-sm" href={`tel:${dial}`}><PhoneCall size={13} aria-hidden="true" /> {l.phone}</a> : <span className="tr-cl-muted">No phone</span>}
                </div>
                {l.extra ? <details className="tr-lead-extra"><summary>More details</summary><pre>{l.extra}</pre></details> : null}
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
function HandOut({ user, leads, team, batches, onDone }) {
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
                  <span><strong>{l.firstName} {l.lastName}</strong> <span className="tr-cl-muted">{[l.state, leadTypeLabel(l.leadType), (batches[l.batchId] || {}).vendor, ago(leadAgeDays(l)), l.ownerId ? nameOf(l.ownerId) : 'not handed out', LEAD_STATUS_LABEL[l.status]].filter(Boolean).join(' · ')}</span></span>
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
function UploadLeads({ user, team: allTeam, existing, batches, onClose, onSaved }) {
  const fileRef = useRef(null);
  const [rows, setRows] = useState(null);
  const [fileName, setFileName] = useState('');
  const [map, setMap] = useState({});
  const [vendor, setVendor] = useState('');
  const [leadType, setLeadType] = useState('final_expense');
  const [cost, setCost] = useState('');
  // The solar system these go into (Fides), and who in it can get them.
  const systemId = leadsSystemFor(user);
  const meToo = user.solarSystemId === systemId;
  const team = useMemo(() => allTeam.filter(p => p.solar_system_id === systemId), [allTeam, systemId]);
  const [give, setGive] = useState(meToo ? 'me' : 'none'); // me | none | split | <person id>
  const [split, setSplit] = useState(() => new Set());
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const known = useMemo(() => new Set(existing.map(l => phoneDigits(l.phone)).filter(Boolean)), [existing]);
  const parsed = rows ? rowsToLeads(rows, map, { known, today: todayStr(), hide: [vendor] }) : null;
  const vendors = [...new Set(Object.values(batches).map(b => b.vendor).filter(Boolean))];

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
    const res = await insertLeads(user.id, systemId, dealOut(parsed.leads, owners), { vendor: vendor.trim(), leadType, cost, batchName: fileName });
    setBusy(false);
    if (!res.ok) { setErr(res.saved ? `Saved ${res.saved}, then: ${res.error}` : res.error); return; }
    onSaved({ text: `Uploaded ${res.saved} lead${res.saved === 1 ? '' : 's'}${owners.length > 1 ? `, split between ${owners.length} people` : ''}.` });
  }
  const header = rows ? rows[0] : [];
  return (
    <Modal onClose={onClose} labelledBy="lead-up-h" className="tr-leads-upload">
      <h3 className="tr-h3" id="lead-up-h">Upload leads</h3>
      <p className="tr-cl-muted">Use the spreadsheet from your lead vendor, saved as CSV. Each row is one lead. Names and phone numbers already in your leads are skipped. Only the office sees the vendor and cost; columns about price or where a lead came from aren't kept with it.</p>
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
                {meToo ? <option value="me">Me</option> : null}
                {team.length ? <option value="split">Split evenly between…</option> : null}
                {team.map(p => <option key={p.id} value={p.id}>{p.display_name}</option>)}
                <option value="none">Nobody yet (hand out later)</option>
              </select>
            </label>
          </div>
          {give === 'split' ? (
            <div className="tr-leads-split" role="group" aria-label="Split between">
              {[...(meToo ? [{ id: user.id, display_name: 'Me' }] : []), ...team].map(p => (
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

// ---- Orders: agents ask the office for leads (no prices) -------------------
const STATES = ['AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'DC', 'FL', 'GA', 'HI', 'ID', 'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME', 'MD', 'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ', 'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC', 'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY'];
const ORDER_STATUS = { open: 'Waiting on the office', filled: 'Filled', cancelled: 'Cancelled' };
const dayShort = iso => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

function OrderLeads({ user, onClose, onSaved }) {
  const [leadType, setLeadType] = useState('final_expense');
  const [states, setStates] = useState(() => new Set());
  const [quantity, setQuantity] = useState('25');
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const toggle = st => setStates(s => { const n = new Set(s); if (n.has(st)) n.delete(st); else n.add(st); return n; });
  async function send() {
    const q = Number(quantity);
    if (!(Number.isInteger(q) && q >= 1 && q <= 1000)) { setErr('How many: a whole number from 1 to 1,000.'); return; }
    if (!states.size) { setErr('Pick at least one state you’re licensed in.'); return; }
    setBusy(true);
    const res = await placeOrder(user.id, { leadType, states: [...states], quantity: q, note });
    setBusy(false);
    if (!res.ok) { setErr(res.error); return; }
    onSaved({ text: `Order sent: ${q} ${leadTypeLabel(leadType).toLowerCase()} lead${q === 1 ? '' : 's'}. The office will let you know here.` });
  }
  return (
    <Modal onClose={onClose} labelledBy="lead-order-h" className="tr-leads-upload">
      <h3 className="tr-h3" id="lead-order-h">Order leads</h3>
      <p className="tr-cl-muted">Tell the office what you need. Your leader walks you through how the lead program works and what it costs; there’s nothing to pay here.</p>
      <div className="tr-form-grid">
        <label className="tr-field"><span>Lead type</span>
          <select value={leadType} onChange={e => setLeadType(e.target.value)}>{LEAD_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}</select>
        </label>
        <label className="tr-field"><span>How many</span><input type="text" inputMode="numeric" value={quantity} onChange={e => setQuantity(e.target.value.replace(/\D/g, '').slice(0, 4))} /></label>
      </div>
      <h4 className="tr-h4">States (only ones you’re licensed in)</h4>
      <div className="tr-leads-states" role="group" aria-label="States">
        {STATES.map(st => (
          <button key={st} type="button" className={`tr-cl-pill ${states.has(st) ? 'tr-cl-pill-on' : ''}`} aria-pressed={states.has(st)} onClick={() => toggle(st)}>{st}</button>
        ))}
      </div>
      <label className="tr-field"><span>Note for the office (optional)</span>
        <textarea rows={2} maxLength={500} value={note} onChange={e => setNote(e.target.value)} placeholder="e.g. Weekday leads, ages 50 to 80" />
      </label>
      {err ? <div className="tr-error" role="alert">{err}</div> : null}
      <div className="tr-form-actions">
        <button type="button" className="tr-btn tr-btn-ghost" onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className="tr-btn tr-btn-brass" onClick={send} disabled={busy}>{busy ? 'Sending…' : 'Send order'}</button>
      </div>
    </Modal>
  );
}

// The agent's own orders; for the office, every order in its solar system,
// open ones first, with Filled / Cancel and a note the agent sees.
function Orders({ user, orders, office, team, onDone }) {
  const [show, setShow] = useState('open');
  const [notes, setNotes] = useState({});
  const [busy, setBusy] = useState('');
  const nameOf = id => (id === user.id ? 'You' : (team.find(p => p.id === id) || {}).display_name || 'An agent');
  const list = orders.filter(o => (office ? true : o.userId === user.id)).filter(o => (show === 'open' ? o.status === 'open' : true));
  async function set(o, status) {
    setBusy(o.id);
    const res = await updateOrder(o.id, office ? { status, officeNote: notes[o.id] ?? o.officeNote } : { status });
    setBusy('');
    onDone({ text: res.ok ? (status === 'filled' ? `Marked ${nameOf(o.userId)}’s order filled.` : 'Order cancelled.') : res.error });
  }
  return (
    <>
      <div className="tr-cl-subbar">
        {[['open', 'Open'], ['all', 'All']].map(([k, label]) => (
          <button key={k} type="button" className={`tr-cl-pill ${show === k ? 'tr-cl-pill-on' : ''}`} aria-pressed={show === k} onClick={() => setShow(k)}>{label}</button>
        ))}
      </div>
      {list.length ? (
        <ul className="tr-leads-list">
          {list.map(o => (
            <li key={o.id} className="tr-card tr-lead">
              <div className="tr-lead-top">
                <div className="tr-lead-who">
                  <strong>{o.quantity} {leadTypeLabel(o.leadType).toLowerCase()} lead{o.quantity === 1 ? '' : 's'}</strong>
                  <span className="tr-cl-muted">{[office ? nameOf(o.userId) : '', o.states.join(', '), `asked ${dayShort(o.createdAt)}`].filter(Boolean).join(' · ')}</span>
                </div>
                <span className={`tr-status tr-status-${o.status === 'filled' ? 'green' : o.status === 'open' ? 'amber' : 'none'}`}>{ORDER_STATUS[o.status]}</span>
              </div>
              {o.note ? <p className="tr-cl-muted">“{o.note}”</p> : null}
              {o.officeNote && !(office && o.status === 'open') ? <p className="tr-lead-office-note">Office: {o.officeNote}</p> : null}
              {o.status === 'open' ? (
                office ? (
                  <div className="tr-leads-give">
                    <input type="text" maxLength={500} aria-label="Note for the agent" placeholder="Note for the agent (optional)" value={notes[o.id] ?? o.officeNote} onChange={e => setNotes(n => ({ ...n, [o.id]: e.target.value }))} />
                    <button type="button" className="tr-btn tr-btn-brass tr-btn-sm" disabled={busy === o.id} onClick={() => set(o, 'filled')}>Mark filled</button>
                    <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" disabled={busy === o.id} onClick={() => set(o, 'cancelled')}>Cancel</button>
                  </div>
                ) : o.userId === user.id ? (
                  <div className="tr-lead-acts"><button type="button" className="tr-pill-btn" disabled={busy === o.id} onClick={() => set(o, 'cancelled')}>Cancel order</button></div>
                ) : null
              ) : null}
            </li>
          ))}
        </ul>
      ) : <div className="tr-card"><p className="tr-empty">{show === 'open' ? (office ? 'No open orders.' : 'No open orders. Tap Order leads to ask for some.') : 'No orders yet.'}</p></div>}
      {office ? <p className="tr-cl-muted">To fill an order: Upload leads and give them to the agent, then Mark filled. The agent sees your note.</p> : null}
    </>
  );
}

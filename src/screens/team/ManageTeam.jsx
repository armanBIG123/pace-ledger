// Manage Team (super admins, and Super Managers for their own solar
// system): everyone's name, phone, role, reports-to and comp level, edited
// one person at a time (EditPerson.jsx), deleting accounts and the
// activity log. Super admins get a tab for each solar system, can move
// people between them, and make sign-up links for a solar system's Super
// Manager.
import { useCallback, useEffect, useState } from 'react';
import { ArrowRightLeft, CheckCircle2, Download, History, Pencil, SlidersHorizontal, Trash2, UserPlus, X } from 'lucide-react';
import { computeDownline, computeUpline, HIERARCHY_TIERS, hierarchyTierLabel, isLicensed } from '../../hierarchy.js';
import { joinedDate, todayStr } from '../../lib/dates.js';
import { downloadCSV } from '../../lib/format.js';
import { deleteUserProfile, fetchAllUsers, fetchAuditLog, fetchPhones, logAuditEvent } from '../../data/team.js';
import { SkeletonRows, SkeletonTable } from '../../components/ui.jsx';
import { fmtPhone, telHref } from '../../lib/phone.js';
import { auditAction } from '../../lib/personEdits.js';
import { EditPersonSheet, logTime } from './EditPerson.jsx';
import { InviteShare } from '../../components/invites.jsx';
import { createLeaderInvite, moveToSystem, setSystemTools } from '../../data/solarSystems.js';
import { ACTIVITY_TOOLS, isGalaxyAdmin, roleLabel, systemToolOn, toolLabel, toolOn, toolsFor, toolsOffered } from '../../lib/roles.js';
import { useSystemTabs } from '../../lib/systemScope.js';
import { SystemTabs } from '../../components/systemTabs.jsx';
import { NoMatches, PeopleToolbar, SortHeader, usePeopleRows, useSort } from '../../components/peopleList.jsx';

const ROLE_RANK = { super_admin: 0, super_manager: 1, manager: 2, advisor: 3, contracting: 4 };
const tierRank = key => { const i = HIERARCHY_TIERS.findIndex(t => t.key === key); return i < 0 ? -1 : i; };
import { askConfirm } from '../../components/confirm.jsx';

export function ManageUsersView({ user = null, currentUserId, currentUserName }) {
  const galaxy = isGalaxyAdmin(user);
  const systems = (user && user.solarSystems) || [];
  const tabs = useSystemTabs(user);
  const tabSystem = tabs.systems.find(x => x.id === tabs.current) || null;
  const systemName = id => (systems.find(x => x.id === id) || {}).short_name || '';
  // A solar system's tools saved here show right away (savedTools: id -> tool_defaults).
  const [savedTools, setSavedTools] = useState({});
  const withSaved = x => (x && savedTools[x.id] ? { ...x, tool_defaults: savedTools[x.id] } : x);
  const systemOf = u => withSaved(systems.find(x => x.id === u.solar_system_id) || null);
  // The solar system whose tools a super admin can set here: the tab that's open.
  const toolsSystem = galaxy ? withSaved(tabSystem || systems.find(x => x.id === (user && user.solarSystemId)) || null) : null;
  const [users, setUsers] = useState([]);
  const [phones, setPhones] = useState(null); // Map(id -> digits); null before the database update
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState(null);
  const [movingId, setMovingId] = useState(null);
  const [editing, setEditing] = useState(null); // the person whose Edit window is open
  const [saved, setSaved] = useState('');
  const [logOpen, setLogOpen] = useState(false);
  const [logKey, setLogKey] = useState(0);
  const [error, setError] = useState('');
  const nameById = id => (users.find(x => x.id === id) || {}).display_name || '';
  const sorter = useSort('manage', {
    name: { label: 'Name', value: u => u.display_name, dir: 'asc' },
    role: { label: 'Role', value: u => ROLE_RANK[u.role] ?? 9, dir: 'asc', options: [['asc', 'Role: admins first'], ['desc', 'Role: advisors first']] },
    reportsTo: { label: 'Reports to', value: u => nameById(u.manager_id) || '~', dir: 'asc', options: [['asc', 'Reports to: A–Z'], ['desc', 'Reports to: Z–A']] },
    tier: { label: 'Comp level', value: u => tierRank(u.hierarchy_tier), dir: 'desc', options: [['desc', 'Comp level: highest first'], ['asc', 'Comp level: lowest first']] },
    joined: { label: 'Joined', value: u => u.created_at || '', dir: 'desc', options: [['desc', 'Newest first'], ['asc', 'Oldest first']] },
  });
  // Phones ride along on each row so the search finds people by number.
  const rows = phones ? users.map(u => (phones.has(u.id) ? { ...u, phone: phones.get(u.id) } : u)) : users;
  const view = usePeopleRows(rows, { sorter });

  // Super admins: only the solar system whose tab is open.
  const refresh = useCallback(async () => {
    setLoading(true);
    const [all, ph] = await Promise.all([fetchAllUsers(), fetchPhones()]);
    setUsers(tabSystem ? all.filter(u => u.solar_system_id === tabSystem.id) : all);
    setPhones(ph);
    setLoading(false);
  }, [tabSystem && tabSystem.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { refresh(); }, [refresh]);
  // The "move to" list closes when the page scrolls.
  useEffect(() => {
    if (!movingId) return undefined;
    const close = () => setMovingId(null);
    window.addEventListener('scroll', close, { capture: true, once: true });
    return () => window.removeEventListener('scroll', close, { capture: true });
  }, [movingId]);

  // Anyone can lead people now, so anyone can be picked — except the person
  // themselves and anyone already under them (that would make a loop; the
  // database refuses it too).
  function uplineChoices(u) {
    const below = new Set(computeDownline(u.id, users).map(p => p.id));
    // Only people in the same solar system.
    // (Not the contracting team: nobody reports to them.)
    const ok = users.filter(p => !below.has(p.id) && p.role !== 'contracting' && (!u.solar_system_id || p.solar_system_id === u.solar_system_id));
    const label = p => `${p.display_name}${p.role === 'super_admin' || p.role === 'super_manager' ? ` (${roleLabel(p.role)})` : ''}`;
    const leaders = ok.filter(p => p.role !== 'advisor');
    const advisors = ok.filter(p => p.role === 'advisor');
    return (
      <>
        <option value="">— none —</option>
        {leaders.length > 0 && <optgroup label="Managers and admins">{leaders.map(p => <option key={p.id} value={p.id}>{label(p)}</option>)}</optgroup>}
        {advisors.length > 0 && <optgroup label="Advisors">{advisors.map(p => <option key={p.id} value={p.id}>{label(p)}</option>)}</optgroup>}
      </>
    );
  }

  function handleExportRoster() {
    const out = [['Name', 'Email', ...(phones ? ['Phone'] : []), 'Role', 'Comp Level', 'Reports To', 'Top-Level Team', 'Licensed', 'Member Since']];
    users.forEach(u => {
      const reportsTo = u.manager_id ? (users.find(m => m.id === u.manager_id)?.display_name || '') : '';
      // The root of the upline chain — whichever top-level manager or
      // super admin this person's org ultimately rolls up to, regardless
      // of how many management layers sit in between. Lets a filter on
      // this one column show everyone under a given leader at any depth.
      const upline = computeUpline(u.id, users);
      const topLevelTeam = upline.length > 0 ? upline[upline.length - 1].display_name : u.display_name;
      out.push([
        u.display_name,
        u.email || '',
        ...(phones ? [phones.has(u.id) ? fmtPhone(phones.get(u.id)) : ''] : []),
        roleLabel(u.role),
        u.hierarchy_tier ? hierarchyTierLabel(u.hierarchy_tier) : '',
        reportsTo,
        topLevelTeam,
        isLicensed(u) ? 'Yes' : 'No',
        u.created_at ? new Date(u.created_at).toLocaleDateString('en-US') : '',
      ]);
    });
    downloadCSV(`team-roster-${tabSystem ? `${tabSystem.short_name}-` : ''}${todayStr()}.csv`, out);
  }

  // The Edit window saved: show it in the list and say what changed.
  function handleSaved(person, changes) {
    const id = editing.id;
    setEditing(null);
    setUsers(prev => prev.map(u => (u.id === id ? { ...u,
      display_name: person.display_name ?? u.display_name, role: person.role ?? u.role,
      manager_id: person.manager_id !== undefined ? person.manager_id : u.manager_id,
      hierarchy_tier: person.hierarchy_tier !== undefined ? person.hierarchy_tier : u.hierarchy_tier,
      activity_tools: person.activity_tools !== undefined ? person.activity_tools : u.activity_tools,
      tools: person.tools !== undefined ? person.tools : u.tools } : u)));
    if (changes.some(c => c.key === 'phone')) {
      setPhones(prev => { const m = new Map(prev || []); if (person.phone) m.set(id, person.phone); else m.delete(id); return m; });
    }
    const said = changes.map(c => (c.key === 'phone' ? `phone ${c.to === 'none' ? 'removed' : 'saved'}` : `${c.label.toLowerCase()} ${c.from} → ${c.to}`));
    setSaved(`Saved ${person.display_name || 'their account'}: ${said.join(', ')}.`);
    setLogKey(k => k + 1);
  }

  function roleOptionsFor(u) {
    const opts = [['advisor', 'Advisor'], ['manager', 'Manager']];
    // The contracting team: only where the solar system does its own contracting.
    const sys = systemOf(u);
    if (u.role === 'contracting' || (sys ? sys.contracting === false : !!(user && user.tools && user.tools.guides))) opts.push(['contracting', 'Contracting']);
    if ((galaxy && systems.length > 0) || u.role === 'super_manager') opts.push(['super_manager', 'Super Manager']);
    if (galaxy || u.role === 'super_admin') opts.push(['super_admin', 'Super Admin']);
    return opts;
  }

  async function handleSystemChange(id, systemId) {
    setMovingId(null);
    const target = users.find(u => u.id === id);
    const team = computeDownline(id, users).filter(p => p.id !== id).length;
    const to = systems.find(x => x.id === systemId);
    if (!target || !to) return;
    const ok = await askConfirm({
      title: `Move ${target.display_name}${team ? ` and the ${team} ${team === 1 ? 'person' : 'people'} under them` : ''} to ${to.name}?`,
      body: `They'll only see ${to.name} from now on, and ${target.display_name} will report to nobody until you pick someone in ${to.name}.`,
      confirmLabel: `Move to ${to.short_name || to.name}`,
    });
    if (!ok) return;
    setSavingId(id);
    setError('');
    const err = await moveToSystem(id, systemId);
    setSavingId(null);
    if (err) { setError(err); return; }
    logAuditEvent(currentUserId, currentUserName, 'Moved to solar system', target.display_name, `${systemName(target.solar_system_id)} → ${to.short_name}${team ? ` (with ${team} on their team)` : ''}`);
    setLogKey(k => k + 1);
    refresh();
  }

  // What this viewer may change for a row. Super Managers: not their own
  // role, level or upline, and not another Super Manager's role.
  const canEditRow = u => galaxy || u.id !== currentUserId;
  const canEditRole = u => galaxy || (u.id !== currentUserId && (u.role === 'advisor' || u.role === 'manager' || u.role === 'contracting'));

  async function handleDelete(id, name) {
    const target = users.find(u => u.id === id);
    const upline = target && target.manager_id ? users.find(u => u.id === target.manager_id) : null;
    const reports = users.filter(u => u.manager_id === id).length;
    const ok = await askConfirm({
      title: `Permanently delete ${name}'s account?`,
      body: "Their login, appointments, prospects, notes and Business Plan are deleted, and this can't be undone."
        + (reports ? `\n\nThe ${reports} ${reports === 1 ? 'person' : 'people'} who report to them will move up to report to ${upline ? upline.display_name : 'nobody (top level)'}.` : ''),
      confirmLabel: 'Delete account',
      danger: true,
    });
    if (!ok) return;
    setSavingId(id);
    setError('');
    const err = await deleteUserProfile(id);
    setSavingId(null);
    if (err) { setError(err); return; }
    logAuditEvent(currentUserId, currentUserName, 'Deleted account', name, reports ? `${reports} direct report(s) moved to ${upline ? upline.display_name : 'top level'}` : null);
    setLogKey(k => k + 1);
    refresh();
  }

  return (
    <>
    <div className="tr-row-head">
      <h2 className="tr-h2">Manage Team</h2>
      <div className="tr-mt-head-btns">
        <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={() => setLogOpen(v => !v)} aria-expanded={logOpen}>
          <History size={14} /> Activity log
        </button>
        <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={handleExportRoster} disabled={users.length === 0}>
          <Download size={14} /> Export CSV
        </button>
      </div>
    </div>
    <SystemTabs tabs={tabs} />
    {logOpen ? <AuditLogView key={`log-${tabs.current || 'own'}-${logKey}`} onClose={() => setLogOpen(false)} /> : null}
    {saved ? (
      <div className="tr-card tr-ph-saved" role="status">
        <CheckCircle2 size={16} aria-hidden="true" /><span>{saved}</span>
        <button type="button" className="tr-icon-btn" onClick={() => setSaved('')} aria-label="Dismiss"><X size={14} /></button>
      </div>
    ) : null}
    {toolsSystem && 'tool_defaults' in toolsSystem ? (
      <SystemToolsCard key={`tools-${toolsSystem.id}`} system={toolsSystem}
        onSaved={(defaults, said) => { setSavedTools(m => ({ ...m, [toolsSystem.id]: defaults })); setSaved(`Saved ${toolsSystem.name}'s tools: ${said}.`); setLogKey(k => k + 1); }} />
    ) : null}
    {tabs.other && tabSystem ? <LeaderInviteCard key={`invite-${tabSystem.id}`} user={user} system={tabSystem} hasLeader={users.some(u => u.role === 'super_manager')} /> : null}
    {!loading && users.length > 0 ? <PeopleToolbar total={view.total} matched={view.matched} sorter={sorter} placeholder={phones ? "Find someone by name, email or phone…" : "Find someone by name or email…"} /> : null}
    <div className="tr-card tr-summary-card">
      {error && <div className="tr-error" style={{ margin: 16 }}>{error}</div>}
      {loading ? <SkeletonTable rows={6} cols={5} /> : users.length === 0 ? (
        <p className="tr-empty" style={{ margin: 16 }}>No one in {tabSystem ? tabSystem.name : 'the team'} yet.{tabs.other ? ' Invite its Super Manager to start.' : ''}</p>
      ) : view.matched === 0 ? <NoMatches /> : (
        <div className="tr-table-wrap">
          <table className="tr-table tr-table-summary tr-table-stack tr-manage-table">
            <thead><tr>
              <SortHeader label="Name" sortKey="name" sorter={sorter} />
              <th>Contact</th>
              <SortHeader label="Role" sortKey="role" sorter={sorter} />
              <SortHeader label="Reports To" sortKey="reportsTo" sorter={sorter} />
              <SortHeader label="Comp level" sortKey="tier" sorter={sorter} />
              <th><span className="tr-sr-only">Actions</span></th>
            </tr></thead>
            <tbody>
              {view.shown.map(u => (
                <tr key={u.id}>
                  <td className="tr-mt-name">
                    <button type="button" className="tr-mt-name-btn" onClick={() => { setSaved(''); setEditing(u); }}>{u.display_name}</button>{u.id === currentUserId ? ' (you)' : ''}
                    <div className="tr-tenure">Joined {joinedDate(u.created_at)}</div>
                    <ToolsNote person={u} system={systemOf(u)} />
                  </td>
                  <td className="tr-mt-email">
                    <div className="tr-mt-contact">{u.email || '—'}</div>
                    {phones ? (u.phone
                      ? <a className="tr-mt-phone" href={telHref(u.phone)}>{fmtPhone(u.phone)}</a>
                      : <span className="tr-mt-phone tr-mt-none">No phone yet</span>) : null}
                  </td>
                  <td className="tr-mt-role" data-label="Role">{roleLabel(u.role)}</td>
                  <td className="tr-mt-mgr" data-label="Reports to">
                    {u.role === 'advisor' || u.role === 'manager' || u.role === 'super_manager' ? (nameById(u.manager_id) || 'Nobody') : '—'}
                  </td>
                  <td className="tr-mt-tier" data-label="Comp level">
                    {u.hierarchy_tier ? <span title={hierarchyTierLabel(u.hierarchy_tier)}><span className="tr-org-tier">{u.hierarchy_tier}</span> {(HIERARCHY_TIERS.find(t => t.key === u.hierarchy_tier) || {}).name}</span> : <span className="tr-mt-none">Not set</span>}
                  </td>
                  <td className="tr-mt-del">
                    <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm tr-mt-edit" onClick={() => { setSaved(''); setEditing(u); }} aria-label={`Edit ${u.display_name}`}>
                      <Pencil size={13} aria-hidden="true" /> Edit
                    </button>
                    {tabSystem && u.id !== currentUserId ? (() => {
                      // Two solar systems: straight to "Move them to the other
                      // one?". More: a short list to pick from.
                      const others = tabs.systems.filter(x => x.id !== tabSystem.id);
                      const only = others.length === 1 ? others[0] : null;
                      return (
                        <span className="tr-mt-move">
                          <button className="tr-icon-btn" disabled={savingId === u.id}
                            onClick={e => {
                              if (only) { handleSystemChange(u.id, only.id); return; }
                              const r = e.currentTarget.getBoundingClientRect();
                              setMovingId(movingId && movingId.id === u.id ? null : { id: u.id, top: r.bottom + 4, right: Math.max(8, window.innerWidth - r.right) });
                            }}
                            title={only ? `Move to ${only.name}` : 'Move to another solar system'} aria-label={`Move ${u.display_name} to ${only ? only.name : 'another solar system'}`}>
                            <ArrowRightLeft size={14} />
                          </button>
                          {movingId && movingId.id === u.id ? (
                            <span className="tr-mt-move-menu" role="menu" style={{ top: movingId.top, right: movingId.right }}>
                              <span>Move {u.display_name.split(' ')[0]}{computeDownline(u.id, users).length > 1 ? ' and their team' : ''} to</span>
                              {others.map(x => (
                                <button key={x.id} type="button" role="menuitem" onClick={() => handleSystemChange(u.id, x.id)}>{x.name}</button>
                              ))}
                              <button type="button" role="menuitem" onClick={() => setMovingId(null)}>Cancel</button>
                            </span>
                          ) : null}
                        </span>
                      );
                    })() : null}
                    {u.id !== currentUserId && (galaxy || u.role === 'advisor' || u.role === 'manager') && (
                      <button className="tr-icon-btn" onClick={() => handleDelete(u.id, u.display_name)} disabled={savingId === u.id} title="Delete account" aria-label={`Delete ${u.display_name}'s account`}>
                        <Trash2 size={14} />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
    {editing ? (
      <EditPersonSheet
        key={editing.id}
        person={editing}
        phone={phones ? phones.get(editing.id) || '' : ''}
        phonesOn={!!phones}
        nameOf={nameById}
        roleOptions={roleOptionsFor(editing)}
        roleLocked={!canEditRole(editing)}
        uplineOptions={uplineChoices(editing)}
        lockOwn={!canEditRow(editing)}
        tools={'tools' in editing || 'activity_tools' in editing ? (() => {
          const sys = systemOf(editing);
          const offered = toolsOffered(sys);
          return { values: Object.fromEntries(offered.map(t => [t.key, toolOn(editing, sys, t.key)])), offered, canChange: galaxy, systemName: sys ? sys.name : '' };
        })() : null}
        onClose={() => setEditing(null)}
        onSaved={handleSaved}
      />
    ) : null}
    </>
  );
}

// Who changed what, newest first, with the reason when one was given.
// Opened from the Activity log button at the top of Manage Team.
export function AuditLogView({ onClose = null }) {
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    fetchAuditLog().then(({ rows, more: m }) => { if (!alive) return; setEntries(rows); setMore(m); setLoading(false); });
    return () => { alive = false; };
  }, []);
  async function showMore() {
    setBusy(true);
    const { rows, more: m } = await fetchAuditLog({ offset: entries.length });
    setEntries(prev => { const seen = new Set(prev.map(e => e.id)); return [...prev, ...rows.filter(r => !seen.has(r.id))]; });
    setMore(m); setBusy(false);
  }

  return (
    <div className="tr-card tr-mt-log">
      <div className="tr-row-head">
        <h3 className="tr-h3" style={{ margin: 0 }}><History size={15} aria-hidden="true" /> Activity log</h3>
        {onClose ? <button type="button" className="tr-icon-btn" onClick={onClose} aria-label="Close the activity log"><X size={15} /></button> : null}
      </div>
      <p className="tr-subtitle" style={{ margin: '2px 0 0' }}>Every change made in Manage Team: who made it, when, and why.</p>
      {loading ? <SkeletonRows count={4} /> : entries.length === 0 ? (
        <p className="tr-empty">No activity recorded yet.</p>
      ) : (
        <div className="tr-audit-list">
          {entries.map(e => (
            <div key={e.id} className="tr-audit-row">
              <span className="tr-audit-time">{logTime(e.created_at)}</span>
              <span>
                <strong>{e.actor_name}</strong> {auditAction(e.action).toLowerCase()}{e.target_name ? ` — ${e.target_name}` : ''}{e.details ? <span className="tr-note"> ({e.details})</span> : ''}
                {e.reason ? <span className="tr-audit-reason">“{e.reason}”</span> : null}
              </span>
            </div>
          ))}
        </div>
      )}
      {more ? <button type="button" className="tr-link-btn" style={{ marginTop: 8 }} onClick={showMore} disabled={busy}>{busy ? 'Loading…' : 'Show older'}</button> : null}
    </div>
  );
}

// Super admins, on another solar system's tab: a sign-up link for someone
// to lead it. They join as its Super Manager, reporting to no one, and
// everyone they invite after that joins it too.
function LeaderInviteCard({ user, system, hasLeader }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [invite, setInvite] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function make(e) {
    e.preventDefault();
    if (!name.trim()) { setErr('Enter their name.'); return; }
    setBusy(true); setErr('');
    const res = await createLeaderInvite({ creatorId: user.id, systemId: system.id, name });
    setBusy(false);
    if (!res.ok) { setErr("Couldn't make the link. Try again."); return; }
    setInvite(res.invite);
  }
  if (!open) {
    return (
      <div className="tr-card tr-leader-invite tr-leader-invite-closed">
        <div>
          <strong>{hasLeader ? `Invite another Super Manager for ${system.short_name}` : `${system.name} needs its Super Manager`}</strong>
          <p className="tr-empty" style={{ margin: '2px 0 0' }}>Send them a link. They join as {system.name}'s Super Manager, and everyone they invite joins {system.short_name} too.</p>
        </div>
        <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={() => setOpen(true)}><UserPlus size={14} /> Invite a Super Manager</button>
      </div>
    );
  }
  return (
    <div className="tr-card tr-leader-invite">
      <h3 className="tr-h3" style={{ margin: 0 }}>Invite a Super Manager for {system.name}</h3>
      {invite ? (
        <>
          <p className="tr-empty" style={{ margin: '6px 0 10px' }}>{name.trim().split(' ')[0]}'s link to lead {system.name}. It works once and expires in 30 days.</p>
          <InviteShare invite={invite} recruitName={name} leads={system.name} />
          <button type="button" className="tr-link-btn" style={{ marginTop: 10 }} onClick={() => { setInvite(null); setName(''); }}>Invite another</button>
        </>
      ) : (
        <form onSubmit={make} className="tr-leader-invite-form">
          <label className="tr-field"><span>Their name</span><input value={name} onChange={e => setName(e.target.value)} placeholder="First and last name" /></label>
          {err ? <div className="tr-error">{err}</div> : null}
          <div className="tr-form-actions">
            <button type="button" className="tr-btn tr-btn-ghost" onClick={() => setOpen(false)}>Cancel</button>
            <button type="submit" className="tr-btn tr-btn-brass" disabled={busy}>{busy ? 'Making…' : 'Make their link'}</button>
          </div>
        </form>
      )}
    </div>
  );
}

// Under someone's name in the list: which of their tools are off.
function ToolsNote({ person, system }) {
  const on = toolsFor(person, system);
  if (!ACTIVITY_TOOLS.some(k => on[k])) {
    return <span className="tr-mt-tools-off" title="Contracting, Resources and Chat only">Activity tools off{on.quoter ? ' · Quoter on' : ''}</span>;
  }
  const off = toolsOffered(system).filter(t => !t.personOnly && !on[t.key]).map(t => t.label);
  return off.length ? <span className="tr-mt-tools-off" title="Turned off in Manage Team">Off: {off.join(', ')}</span> : null;
}

// Super admins, at the top of Manage Team: the tools everyone in the open
// solar system gets, unless they have their own setting (Edit on their row).
function SystemToolsCard({ system, onSaved }) {
  const offered = toolsOffered(system).filter(t => !t.personOnly);
  const start = Object.fromEntries(offered.map(t => [t.key, systemToolOn(system, t.key)]));
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(start);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const changed = offered.filter(t => f[t.key] !== start[t.key]);
  const onList = offered.filter(t => start[t.key]).map(t => t.label);
  const offList = offered.filter(t => !start[t.key]).map(t => t.label);
  async function save(e) {
    e.preventDefault();
    if (!changed.length || busy) return;
    setBusy(true); setErr('');
    const res = await setSystemTools(system.id, Object.fromEntries(changed.map(t => [t.key, !!f[t.key]])));
    setBusy(false);
    if (!res.ok) { setErr(res.error); return; }
    setOpen(false);
    onSaved(res.toolDefaults, changed.map(t => `${toolLabel(t.key)} ${f[t.key] ? 'on' : 'off'}`).join(', '));
  }
  return (
    <form className="tr-card tr-sys-tools" onSubmit={save}>
      <div className="tr-sys-tools-head">
        <div style={{ minWidth: 0 }}>
          <h3 className="tr-h3" style={{ margin: 0 }}>Tools in {system.name}</h3>
          <p className="tr-empty">
            {onList.length ? `On for everyone: ${onList.join(', ')}.` : 'Everyone sees Home, Contracting, Resources and Chat.'}
            {onList.length && offList.length ? ` Off: ${offList.join(', ')}.` : ''}
            {' '}Someone with their own setting (Edit on their row) keeps it.
          </p>
        </div>
        {!open ? (
          <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={() => { setF(start); setErr(''); setOpen(true); }}>
            <SlidersHorizontal size={14} aria-hidden="true" /> Change
          </button>
        ) : null}
      </div>
      {open ? (
        <>
          <div className="tr-sys-tools-grid">
            {offered.map(t => (
              <div className="tr-ep-tool" key={t.key}>
                <div className="tr-ep-tools-text">
                  <span className="tr-ep-tool-name" id={`tr-sys-tool-${t.key}`}>{t.label}</span>
                  <small className="tr-field-hint">{t.sub}</small>
                </div>
                <label className="tr-switch">
                  <input type="checkbox" role="switch" checked={!!f[t.key]} aria-labelledby={`tr-sys-tool-${t.key}`}
                    onChange={e => { setF(x => ({ ...x, [t.key]: e.target.checked })); setErr(''); }} />
                  <span className="tr-switch-track" aria-hidden="true" />
                  <span>{f[t.key] ? 'On' : 'Off'}</span>
                </label>
              </div>
            ))}
          </div>
          {err ? <div className="tr-error" role="alert">{err}</div> : null}
          <div className="tr-form-actions">
            <button type="button" className="tr-btn tr-btn-ghost" onClick={() => setOpen(false)} disabled={busy}>Cancel</button>
            <button type="submit" className="tr-btn tr-btn-brass" disabled={busy || !changed.length}>{busy ? 'Saving…' : `Save for everyone in ${system.short_name || system.name}`}</button>
          </div>
        </>
      ) : null}
    </form>
  );
}

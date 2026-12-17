// Growth → Promotion guidelines and Comp schedule, for solar systems whose
// groups set their own (Fides). Each Group Leader's group sees theirs;
// everyone else sees the solar system's default. Group Leaders edit their
// own; super admins and Super Managers name Group Leaders and edit any.
import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, ExternalLink, Pencil, Plus, Trash2, Users, X } from 'lucide-react';
import { PageHead, SkelBlock } from '../components/ui.jsx';
import { askConfirm } from '../components/confirm.jsx';
import { isAdmin } from '../lib/roles.js';
import { fetchGroupLeaders, fetchGuideFor, fetchMyGuide, fetchSystemPeople, saveGuide, setGroupLeader } from '../data/guides.js';

const pctText = v => (v === null || v === undefined || v === '' ? '—' : `${v}%`);
const when = d => (d ? new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '');

export function GuideBody({ user, part }) {
  const [mine, setMine] = useState(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null); // { leaderId } | { systemId }, with a title
  const load = () => fetchMyGuide().then(r => { if (r.error) setError(r.error); else setMine(r.mine); });
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const system = (user.solarSystems || []).find(s => s.id === user.solarSystemId) || null;
  const admin = isAdmin(user);

  if (error) return <p className="tr-error" role="alert">{error}</p>;
  if (!mine) return <SkelBlock w="100%" h="220px" />;
  if (editing) {
    return <GuideEditor target={editing} system={system} onDone={() => { setEditing(null); load(); }} />;
  }
  const g = mine.guide;
  const who = mine.kind === 'group' ? `${mine.group_name} · led by ${mine.leader_name}` : mine.group_name;
  const mineTarget = mine.kind === 'group' ? { leaderId: mine.leader_id, title: mine.group_name } : { systemId: user.solarSystemId, title: `${mine.group_name} (default)` };
  return (
    <div className="tr-guide">
      <PageHead title={part === 'comp' ? 'Comp schedule' : 'Promotion guidelines'} sub={who}>
        {mine.can_edit ? <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={() => setEditing(mineTarget)}><Pencil size={14} aria-hidden="true" /> Edit</button> : null}
      </PageHead>
      {!g || (!g.levels.length && !g.comp.length && !g.intro && !g.link) ? (
        <div className="tr-card tr-guide-empty">
          <p>{mine.kind === 'group' ? `${mine.group_name} hasn't posted its ${part === 'comp' ? 'comp schedule' : 'promotion guidelines'} yet.` : `No ${part === 'comp' ? 'comp schedule' : 'promotion guidelines'} posted yet.`}</p>
          {mine.can_edit ? <button type="button" className="tr-btn tr-btn-brass" onClick={() => setEditing(mineTarget)}><Plus size={15} aria-hidden="true" /> Set them up</button>
            : <p className="tr-subtitle">Ask {mine.kind === 'group' ? mine.leader_name : 'your upline'} about them.</p>}
        </div>
      ) : part === 'comp' ? <CompTable guide={g} /> : <Ladder guide={g} />}
      {g && g.updated_at ? <p className="tr-guide-updated">Updated {when(g.updated_at)}</p> : null}
      {admin && part !== 'comp' ? <GroupLeaders user={user} system={system} onEdit={setEditing} onChanged={load} /> : null}
    </div>
  );
}

function Ladder({ guide }) {
  return (
    <>
      {guide.intro ? <div className="tr-card tr-guide-intro">{guide.intro.split(/\n{2,}/).map((p, i) => <p key={i}>{p}</p>)}</div> : null}
      {guide.link ? <a className="tr-btn tr-btn-ghost tr-guide-link" href={guide.link} target="_blank" rel="noopener noreferrer"><ExternalLink size={14} aria-hidden="true" /> Open the full guidelines</a> : null}
      {guide.levels.length ? (
        <ol className="tr-card tr-guide-levels" aria-label="Levels">
          {guide.levels.map((l, i) => (
            <li key={i}>
              <span className="tr-guide-step" aria-hidden="true">{i + 1}</span>
              <div>
                <div className="tr-guide-level-head"><strong>{l.name}</strong><span className="tr-guide-pct">{pctText(l.pct)}</span></div>
                {l.requirements ? <div className="tr-guide-reqs">{l.requirements.split('\n').filter(Boolean).map((r, k) => <p key={k}>{r}</p>)}</div> : null}
              </div>
            </li>
          ))}
        </ol>
      ) : null}
    </>
  );
}

function CompTable({ guide }) {
  if (!guide.comp.length || !guide.levels.length) return <div className="tr-card tr-guide-empty"><p>No comp schedule posted yet.</p></div>;
  return (
    <div className="tr-card tr-guide-comp-wrap">
      <table className="tr-guide-comp">
        <thead><tr><th scope="col">Carrier</th>{guide.levels.map((l, i) => <th key={i} scope="col">{l.name}</th>)}</tr></thead>
        <tbody>
          {guide.comp.map((r, i) => (
            <tr key={i}><th scope="row">{r.carrier}</th>{guide.levels.map((_, k) => <td key={k}>{pctText(r.pcts[k])}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Super admins and Super Managers: who leads a group, and their guidelines.
function GroupLeaders({ user, system, onEdit, onChanged }) {
  const [leaders, setLeaders] = useState(null);
  const [people, setPeople] = useState([]);
  const [pick, setPick] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  useEffect(() => {
    if (!system) return;
    fetchGroupLeaders(system.id).then(r => { if (r.error) setMsg({ bad: true, text: r.error }); else setLeaders(r.leaders); });
    fetchSystemPeople(system.id).then(setPeople);
  }, [system]);
  if (!system) return null;
  async function apply(userId, groupName, done) {
    setBusy(true); setMsg(null);
    const res = await setGroupLeader(userId, groupName);
    setBusy(false);
    if (!res.ok) { setMsg({ bad: true, text: res.error }); return false; }
    setLeaders(res.leaders); onChanged(); setMsg({ text: done });
    return true;
  }
  async function remove(l) {
    const ok = await askConfirm({ title: `Remove ${l.name} as Group Leader?`, body: `${l.group_name}'s promotion guidelines and comp schedule will be deleted, and everyone in it will see ${system.name}'s instead.`, confirmLabel: 'Remove', danger: true });
    if (ok) apply(l.user_id, null, `${l.name} is no longer a Group Leader.`);
  }
  const taken = new Set((leaders || []).map(l => l.user_id));
  return (
    <section className="tr-card tr-guide-leaders" aria-labelledby="tr-guide-leaders-h">
      <div className="tr-row-head">
        <h3 className="tr-h3" id="tr-guide-leaders-h" style={{ margin: 0 }}><Users size={16} aria-hidden="true" /> Group Leaders</h3>
        <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={() => onEdit({ systemId: system.id, title: `${system.name} (default)` })}><Pencil size={13} aria-hidden="true" /> Edit {system.name}'s default</button>
      </div>
      <p className="tr-subtitle">Each Group Leader sets their group's promotion guidelines and comp schedule. Everyone under them sees their group's; everyone else sees {system.name}'s default.</p>
      {leaders === null ? <SkelBlock w="100%" h="60px" /> : !leaders.length ? <p className="tr-empty">No Group Leaders yet.</p> : (
        <ul className="tr-guide-leader-list">
          {leaders.map(l => (
            <li key={l.user_id}>
              <span><strong>{l.group_name}</strong><small>{l.name} · {l.members} {l.members === 1 ? 'person' : 'people'} under them · {l.has_guide ? 'guidelines posted' : 'nothing posted yet'}</small></span>
              <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={() => onEdit({ leaderId: l.user_id, title: l.group_name })}><Pencil size={13} aria-hidden="true" /> Edit guidelines</button>
              <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" disabled={busy} onClick={() => remove(l)} aria-label={`Remove ${l.name} as Group Leader`}><Trash2 size={13} aria-hidden="true" /></button>
            </li>
          ))}
        </ul>
      )}
      <form className="tr-guide-name" onSubmit={e => { e.preventDefault(); const p = people.find(x => x.id === pick); apply(pick, name, `${p ? p.name : 'They'} ${taken.has(pick) ? 'now leads' : 'is now Group Leader of'} ${name.trim()}.`).then(ok => { if (ok) { setPick(''); setName(''); } }); }}>
        <label className="tr-guide-field"><span>Name a Group Leader</span>
          <select value={pick} onChange={e => { setPick(e.target.value); const l = (leaders || []).find(x => x.user_id === e.target.value); setName(l ? l.group_name : ''); }} aria-label="Group Leader">
            <option value="">Pick a leader…</option>
            {people.map(p => <option key={p.id} value={p.id}>{p.name}{taken.has(p.id) ? ' (Group Leader)' : ''}</option>)}
          </select>
        </label>
        <label className="tr-guide-field"><span>Group name</span>
          <input value={name} onChange={e => setName(e.target.value)} maxLength={60} placeholder="e.g. Brooks Group" aria-label="Group name" />
        </label>
        <button type="submit" className="tr-btn tr-btn-brass tr-btn-sm" disabled={busy || !pick || name.trim().length < 2}>{taken.has(pick) ? 'Rename group' : 'Make Group Leader'}</button>
      </form>
      {msg ? <p className={msg.bad ? 'tr-error' : 'tr-desk-saved'} role={msg.bad ? 'alert' : 'status'}>{msg.text}</p> : null}
    </section>
  );
}

// The editor: intro, link, levels (name, %, what it takes) and the comp
// schedule (a row per carrier, a % per level).
const blankLevel = () => ({ name: '', pct: '', requirements: '' });
const str = v => (v === null || v === undefined ? '' : String(v));
function GuideEditor({ target, system, onDone }) {
  const [form, setForm] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    fetchGuideFor(target).then(r => {
      if (!r.ok) { setError(r.error); return; }
      const g = r.guide || { intro: '', link: '', levels: [], comp: [] };
      setForm({
        intro: str(g.intro), link: str(g.link),
        levels: g.levels.length ? g.levels.map(l => ({ name: l.name, pct: str(l.pct), requirements: str(l.requirements) })) : [blankLevel()],
        comp: g.comp.map(c => ({ carrier: c.carrier, pcts: c.pcts.map(str) })),
      });
    });
  }, [target.leaderId, target.systemId]); // eslint-disable-line react-hooks/exhaustive-deps
  if (error && !form) return <p className="tr-error" role="alert">{error} <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={onDone}>Back</button></p>;
  if (!form) return <SkelBlock w="100%" h="260px" />;
  const setLevel = (i, k, v) => setForm(f => ({ ...f, levels: f.levels.map((l, j) => (j === i ? { ...l, [k]: v } : l)) }));
  // Moving or removing a level moves its column in the comp schedule too.
  const moveLevel = (i, d) => setForm(f => {
    const j = i + d;
    if (j < 0 || j >= f.levels.length) return f;
    const swap = list => { const out = [...list]; [out[i], out[j]] = [out[j], out[i]]; return out; };
    return { ...f, levels: swap(f.levels), comp: f.comp.map(c => ({ ...c, pcts: swap(Array.from({ length: f.levels.length }, (_, k) => c.pcts[k] || '')) })) };
  });
  const removeLevel = i => setForm(f => ({ ...f, levels: f.levels.filter((_, j) => j !== i), comp: f.comp.map(c => ({ ...c, pcts: c.pcts.filter((_, j) => j !== i) })) }));
  const setCell = (r, k, v) => setForm(f => ({ ...f, comp: f.comp.map((c, j) => (j === r ? { ...c, pcts: Array.from({ length: f.levels.length }, (_, x) => (x === k ? v : c.pcts[x] || '')) } : c)) }));
  const carriers = (system && system.writing_carriers) || [];
  const missingCarriers = carriers.filter(c => !form.comp.some(r => r.carrier.trim().toLowerCase() === c.toLowerCase()));
  const num = v => v.replace(/[^0-9.%]/g, '').slice(0, 7);
  async function save(e) {
    e.preventDefault();
    setBusy(true); setError('');
    const res = await saveGuide(target, {
      intro: form.intro, link: form.link.trim(),
      levels: form.levels.map(l => ({ name: l.name, pct: l.pct.replace(/%$/, ''), requirements: l.requirements })),
      comp: form.comp.map(c => ({ carrier: c.carrier, pcts: form.levels.map((_, k) => (c.pcts[k] || '').replace(/%$/, '')) })),
    });
    setBusy(false);
    if (!res.ok) { setError(res.error); return; }
    onDone();
  }
  return (
    <form className="tr-guide-editor" onSubmit={save}>
      <PageHead title={`Edit: ${target.title}`} sub="Promotion guidelines and the comp schedule. Everyone in the group sees them in Growth.">
        <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={onDone}><X size={14} aria-hidden="true" /> Cancel</button>
      </PageHead>
      <section className="tr-card">
        <label className="tr-guide-field"><span>Intro <small>(optional)</small></span>
          <textarea rows={3} value={form.intro} maxLength={4000} onChange={e => setForm(f => ({ ...f, intro: e.target.value }))} placeholder="How promotions work in your group" aria-label="Intro" />
        </label>
        <label className="tr-guide-field"><span>Link to your full guidelines <small>(optional, e.g. a Google Drive PDF)</small></span>
          <input type="url" inputMode="url" value={form.link} maxLength={500} onChange={e => setForm(f => ({ ...f, link: e.target.value }))} placeholder="https://…" aria-label="Link to your full guidelines" />
        </label>
      </section>
      <section className="tr-card">
        <h3 className="tr-h3">Levels <small className="tr-subtitle">lowest first</small></h3>
        <ol className="tr-guide-edit-levels">
          {form.levels.map((l, i) => (
            <li key={i}>
              <div className="tr-guide-edit-row">
                <label className="tr-guide-field tr-guide-field-name"><span>Level {i + 1}</span>
                  <input value={l.name} maxLength={60} onChange={e => setLevel(i, 'name', e.target.value)} placeholder="e.g. Senior Agent" aria-label={`Level ${i + 1} name`} />
                </label>
                <label className="tr-guide-field tr-guide-field-pct"><span>Commission</span>
                  <input inputMode="decimal" value={l.pct} onChange={e => setLevel(i, 'pct', num(e.target.value))} placeholder="%" aria-label={`Level ${i + 1} commission %`} />
                </label>
                <span className="tr-guide-edit-tools">
                  <button type="button" className="tr-icon-btn" disabled={i === 0} onClick={() => moveLevel(i, -1)} aria-label={`Move level ${i + 1} up`}><ArrowUp size={14} /></button>
                  <button type="button" className="tr-icon-btn" disabled={i === form.levels.length - 1} onClick={() => moveLevel(i, 1)} aria-label={`Move level ${i + 1} down`}><ArrowDown size={14} /></button>
                  <button type="button" className="tr-icon-btn" onClick={() => removeLevel(i)} aria-label={`Remove level ${i + 1}`}><Trash2 size={14} /></button>
                </span>
              </div>
              <label className="tr-guide-field"><span>What it takes <small>(one per line)</small></span>
                <textarea rows={2} value={l.requirements} maxLength={1000} onChange={e => setLevel(i, 'requirements', e.target.value)} placeholder={'e.g. $10k personal premium in 30 days\n2 direct recruits'} aria-label={`Level ${i + 1} requirements`} />
              </label>
            </li>
          ))}
        </ol>
        <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" disabled={form.levels.length >= 20} onClick={() => setForm(f => ({ ...f, levels: [...f.levels, blankLevel()] }))}><Plus size={13} aria-hidden="true" /> Add level</button>
      </section>
      <section className="tr-card">
        <h3 className="tr-h3">Comp schedule <small className="tr-subtitle">% per carrier at each level</small></h3>
        {form.comp.length ? (
          <div className="tr-guide-comp-wrap">
            <table className="tr-guide-comp tr-guide-comp-edit">
              <thead><tr><th scope="col">Carrier</th>{form.levels.map((l, k) => <th key={k} scope="col">{l.name || `Level ${k + 1}`}</th>)}<th aria-label="Remove" /></tr></thead>
              <tbody>
                {form.comp.map((c, r) => (
                  <tr key={r}>
                    <th scope="row"><input value={c.carrier} maxLength={60} onChange={e => setForm(f => ({ ...f, comp: f.comp.map((x, j) => (j === r ? { ...x, carrier: e.target.value } : x)) }))} placeholder="Carrier" aria-label={`Row ${r + 1} carrier`} /></th>
                    {form.levels.map((l, k) => (
                      <td key={k}><input inputMode="decimal" value={c.pcts[k] || ''} onChange={e => setCell(r, k, num(e.target.value))} placeholder="—" aria-label={`${c.carrier || `Row ${r + 1}`} at ${l.name || `level ${k + 1}`} %`} /></td>
                    ))}
                    <td><button type="button" className="tr-icon-btn" onClick={() => setForm(f => ({ ...f, comp: f.comp.filter((_, j) => j !== r) }))} aria-label={`Remove ${c.carrier || `row ${r + 1}`}`}><Trash2 size={14} /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="tr-empty">No carriers yet.</p>}
        <div className="tr-guide-comp-add">
          <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={() => setForm(f => ({ ...f, comp: [...f.comp, { carrier: '', pcts: [] }] }))}><Plus size={13} aria-hidden="true" /> Add carrier</button>
          {missingCarriers.length ? <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={() => setForm(f => ({ ...f, comp: [...f.comp, ...missingCarriers.map(c => ({ carrier: c, pcts: [] }))] }))}><Plus size={13} aria-hidden="true" /> Add {system.name}'s carriers ({missingCarriers.length})</button> : null}
        </div>
      </section>
      {error ? <p className="tr-error" role="alert">{error}</p> : null}
      <div className="tr-guide-editor-actions">
        <button type="button" className="tr-btn tr-btn-ghost" onClick={onDone}>Cancel</button>
        <button type="submit" className="tr-btn tr-btn-brass" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
      </div>
    </form>
  );
}

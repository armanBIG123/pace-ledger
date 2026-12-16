// Recruiting through fidesinsurancegroup.com: your own link
// (fidesinsurancegroup.com/?ref=CODE), and the applications that came in
// through it, or your team's.
import { useEffect, useState } from 'react';
import { Copy, Globe, Mail, Phone } from 'lucide-react';
import { fetchApplications, fetchMyRefCode, setMyRefCode, updateApplication } from '../data/applications.js';
import { changed, useLive } from '../data/live.js';
import { APP_STATUSES, OPEN_APP_STATUSES, interestLabel, licenseLabel, refCodeError, refLink, sortApplications } from '../lib/applications.js';
import { fmtSentStamp } from '../lib/dates.js';
import { fmtPhone } from '../lib/phone.js';
import { isNativeApp, shareOrCopy } from '../native.js';

// Your link to the Fides website. Applications through it come to you and
// everyone above you.
export function WebsiteLink({ user, compact = false }) {
  const [code, setCode] = useState(undefined);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState('');
  useEffect(() => { let on = true; fetchMyRefCode(user.id).then(c => { if (on) setCode(c); }); return () => { on = false; }; }, [user.id]);
  if (code === undefined || code === null || code === '') return null;
  const link = refLink(code);
  const message = `Thinking about a career in life insurance? Here's where to apply to join my team at Fides Insurance Group: ${link}`;
  async function copy(kind) {
    const res = await shareOrCopy(kind === 'link' ? { url: link, title: 'Join Fides Insurance Group' } : { text: message });
    if (res === 'copied') { setCopied(kind); setTimeout(() => setCopied(''), 2000); }
  }
  async function save(e) {
    e.preventDefault();
    const bad = refCodeError(draft);
    if (bad) { setErr(bad); return; }
    setBusy(true); setErr('');
    const res = await setMyRefCode(draft);
    setBusy(false);
    if (!res.ok) { setErr(res.error === 'taken' ? 'Someone already has that code. Try another.' : res.error === 'bad_code' ? refCodeError('!') : "Couldn't save it. Try again."); return; }
    setCode(res.code); setEditing(false);
  }
  return (
    <div className={`tr-invite-box tr-weblink ${compact ? 'tr-weblink-compact' : ''}`} style={{ marginBottom: 12 }}>
      <div className="tr-invite-title"><Globe size={15} aria-hidden="true" /> Your Fides website link</div>
      <p className="tr-note" style={{ margin: '2px 0 0' }}>Anyone who applies on the website through this link comes to you and your upline, on Team → Recruits.</p>
      <div className="tr-intake-link-row" style={{ marginTop: 8 }}>
        <span className="tr-intake-link-box" data-testid="weblink">{link}</span>
        <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={() => copy('link')}><Copy size={13} /> {copied === 'link' ? 'Copied!' : isNativeApp() ? 'Share link' : 'Copy link'}</button>
      </div>
      {editing ? (
        <form className="tr-weblink-edit" onSubmit={save} noValidate>
          <label className="tr-field">
            <span>Your code</span>
            <input value={draft} maxLength={40} autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={e => { setDraft(e.target.value); setErr(''); }} />
          </label>
          {err && <div className="tr-error">{err}</div>}
          <div className="tr-form-actions" style={{ marginTop: 6 }}>
            <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={() => { setEditing(false); setErr(''); }}>Cancel</button>
            <button type="submit" className="tr-btn tr-btn-brass tr-btn-sm" disabled={busy}>{busy ? 'Saving…' : 'Save code'}</button>
          </div>
          <p className="tr-note" style={{ fontSize: 12.5, margin: '4px 0 0' }}>Links you already shared with the old code stop crediting you.</p>
        </form>
      ) : (
        <div className="tr-form-actions" style={{ marginTop: 8, justifyContent: 'flex-start' }}>
          <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={() => copy('message')}>{copied === 'message' ? 'Copied!' : isNativeApp() ? 'Send as a message' : 'Copy as a text message'}</button>
          <button type="button" className="tr-link-btn" onClick={() => { setDraft(code); setEditing(true); }}>Change code</button>
        </div>
      )}
    </div>
  );
}

// The applications you can see, with a status for each.
export function WebsiteApplications({ user, members = [] }) {
  const live = useLive(['website-applications', user.id], fetchApplications, { topics: ['applications'] });
  const [showAll, setShowAll] = useState(false);
  const [open, setOpen] = useState(null);
  const [busy, setBusy] = useState('');
  const data = live.data || { rows: [] };
  if (data.missingSetup || !data.rows.length) return null;
  const nameOf = id => (members.find(m => m.id === id) || {}).display_name || (id === user.id ? 'you' : '');
  const rows = sortApplications(data.rows);
  const openCount = rows.filter(r => OPEN_APP_STATUSES.includes(r.status)).length;
  const shown = showAll ? rows : rows.filter(r => OPEN_APP_STATUSES.includes(r.status)).slice(0, 20);

  async function setStatus(r, status) {
    setBusy(r.id);
    const ok = await updateApplication(r.id, { status });
    setBusy('');
    if (ok) changed('applications');
  }

  return (
    <section className="tr-card tr-apps" aria-label="Website applications" style={{ marginBottom: 12 }}>
      <div className="tr-apps-head">
        <h3 className="tr-h4" style={{ margin: 0 }}><Globe size={15} aria-hidden="true" /> Website applications</h3>
        <span className="tr-note">{openCount} open · {rows.length} in all</span>
      </div>
      {shown.length === 0 ? <p className="tr-empty">No open applications. 🎉</p> : (
        <ul className="tr-apps-list">
          {shown.map(r => {
            const by = r.referrerId ? nameOf(r.referrerId) : '';
            const facts = [r.state, licenseLabel(r.licenseStatus), interestLabel(r.interest), by ? `through ${by === 'you' ? 'your' : `${by}'s`} link` : r.refCode ? `code ${r.refCode}` : 'no link', r.source && `from ${r.source}`].filter(Boolean);
            const expanded = open === r.id;
            return (
              <li key={r.id} className={`tr-apps-row tr-apps-${r.status}`}>
                <div className="tr-apps-main">
                  <button type="button" className="tr-link-btn tr-apps-name" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : r.id)}><strong>{r.name}</strong></button>
                  <span className="tr-apps-when">{fmtSentStamp(r.createdAt)}</span>
                  <div className="tr-apps-facts">{facts.join(' · ')}</div>
                  {expanded && (
                    <div className="tr-apps-more">
                      {r.phone && <a className="tr-btn tr-btn-ghost tr-btn-sm" href={`tel:${r.phone.replace(/[^\d+]/g, '')}`}><Phone size={13} /> {fmtPhone(r.phone) || r.phone}</a>}
                      {r.email && <a className="tr-btn tr-btn-ghost tr-btn-sm" href={`mailto:${r.email}`}><Mail size={13} /> {r.email}</a>}
                      {r.message && <p className="tr-apps-msg">“{r.message}”</p>}
                      {!r.consent && <p className="tr-note" style={{ fontSize: 12.5 }}>Didn't agree to texts or calls on the form: email first.</p>}
                    </div>
                  )}
                </div>
                <label className="tr-apps-status">
                  <span className="tr-sr-only">Status for {r.name}</span>
                  <select className="tr-toolbar-select" value={r.status} disabled={busy === r.id} onChange={e => setStatus(r, e.target.value)}>
                    {APP_STATUSES.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
                  </select>
                </label>
              </li>
            );
          })}
        </ul>
      )}
      {rows.length > shown.length || showAll ? (
        <button type="button" className="tr-link-btn" onClick={() => setShowAll(!showAll)}>{showAll ? 'Show open ones only' : `Show all ${rows.length}`}</button>
      ) : null}
    </section>
  );
}


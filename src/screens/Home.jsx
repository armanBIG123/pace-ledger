// Home: the landing screen for people without Today (Fides and Elite
// Financial Services start this way). Where their contracting stands and
// what's next, MegaPhone, and one tap to everything they have.
import { useEffect, useState } from 'react';
import { ArrowRight, Calculator, ClipboardList, FileSignature, FileText, FolderOpen, MessageCircle, MessageSquareText, Sparkles } from 'lucide-react';
import { AnnouncementToday } from '../components/announcements.jsx';
import { supabase } from '../supabaseClient.js';
import { fetchLicensingProgress, licensingStatus } from '../licensing.js';
import { fetchMyCarrierRequests } from '../data/desk.js';
import { fetchAgentDocs } from '../data/agentDocs.js';
import { whatsNext } from '../lib/whatsNext.js';
import { brand } from '../lib/brand.js';

const hello = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };

// A ring for how far along they are.
function Ring({ done, total }) {
  const r = 30, c = 2 * Math.PI * r, f = total ? done / total : 0;
  return (
    <svg className="tr-home-ring" viewBox="0 0 72 72" role="img" aria-label={`${done} of ${total} steps done`}>
      <circle cx="36" cy="36" r={r} className="tr-home-ring-track" />
      <circle cx="36" cy="36" r={r} className="tr-home-ring-fill" strokeDasharray={`${c * f} ${c}`} transform="rotate(-90 36 36)" />
      <text x="36" y="36" dominantBaseline="central" textAnchor="middle">{done}/{total}</text>
    </svg>
  );
}

const NEXT_ICON = { note: MessageSquareText, doc: FileText, step: ArrowRight, write: Sparkles };

function WhatsNext({ items, go }) {
  if (!items.length) return null;
  const [top, ...more] = items;
  const Icon = NEXT_ICON[top.kind] || ArrowRight;
  return (
    <section className="tr-card tr-home-next" aria-labelledby="tr-home-next-h">
      <h2 className="tr-home-label" id="tr-home-next-h">What's next</h2>
      <div className={`tr-home-next-top tr-home-next-${top.kind}`}>
        <span className="tr-home-next-icon"><Icon size={18} aria-hidden="true" /></span>
        <span className="tr-home-next-text">
          <strong>{top.title}</strong>
          {top.body ? <span>{top.body}</span> : null}
        </span>
        <button type="button" className="tr-btn tr-btn-brass tr-btn-sm" onClick={() => go(top.go)}>{top.label}</button>
      </div>
      {more.length ? (
        <ul className="tr-home-next-more">
          {more.slice(0, 3).map(m => (
            <li key={m.key}><button type="button" className="tr-link-btn" onClick={() => go(m.go)}>{m.title}{m.kind === 'doc' ? `: ${m.body}` : ''}</button></li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

export function HomeBody({ user, go }) {
  const [st, setSt] = useState(null);
  useEffect(() => {
    let off = false;
    Promise.all([
      fetchLicensingProgress(user.id),
      supabase.from('profiles').select('id, npn, fg_writing_number, carrier_writing_numbers, solar_system_id').eq('id', user.id).maybeSingle(),
      fetchMyCarrierRequests(user.id),
      user.tools && user.tools.guides ? fetchAgentDocs(user.id).catch(() => null) : Promise.resolve(null),
    ]).then(([progress, prof, requests, docs]) => {
      if (off) return;
      const profile = (prof && prof.data) || { id: user.id, solar_system_id: user.solarSystemId };
      setSt({ status: licensingStatus(progress && !progress.error ? progress : null, profile), requests, docs: docs && docs.ok ? docs.rows : [] });
    });
    return () => { off = true; };
  }, [user.id, user.solarSystemId]);
  const first = String(user.displayName || '').split(' ')[0];
  const b = brand();
  const t = user.tools || {};
  const s = st && st.status;
  const carriers = (s && s.carriers) || [];
  const got = carriers.filter(c => c.number).length;
  const waiting = st ? carriers.filter(c => !c.number && st.requests[c.carrier] && st.requests[c.carrier].status !== 'declined').length : 0;
  const actions = [
    t.quoter ? { id: 'quoter', label: 'Quote a client', sub: 'Final expense and term', Icon: Calculator } : null,
    { id: t.growth ? 'growth' : 'contracting', label: 'Contracting', sub: 'Licensing and carriers', Icon: FileSignature },
    t.desk ? { id: 'desk', label: 'Contracting desk', sub: 'Your team’s agents', Icon: ClipboardList } : null,
    { id: 'resources', label: 'Resources', sub: 'Guides, links, trainings', Icon: FolderOpen },
    { id: 'chat', label: 'Chat', sub: 'Your team', Icon: MessageCircle },
  ].filter(Boolean);
  return (
    <div className="tr-home">
      <section className="tr-home-hero">
        <p className="tr-home-kicker">{b ? b.title : user.solarSystemName || 'PaceLedger'}</p>
        <h1 className="tr-home-hello">{hello()}, {first}.</h1>
        <p className="tr-home-date">{new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</p>
      </section>

      {st ? <WhatsNext items={whatsNext({ status: s, requests: st.requests || {}, docs: st.docs, me: user.id, tools: t })} go={go} /> : null}

      <button type="button" className="tr-card tr-home-contracting" onClick={() => go(t.growth ? 'growth' : 'contracting')}>
        {s ? (
          <>
            <Ring done={s.doneCount} total={s.total} />
            <span className="tr-home-ct-text">
              <span className="tr-home-label">Your contracting</span>
              <strong>{s.next ? s.next.title : carriers.length && got < carriers.length ? 'Licensed and appointed. Keep adding carriers.' : "You're licensed and appointed."}</strong>
              {carriers.length ? (
                <span className="tr-home-carriers">
                  <span>{got} of {carriers.length} carriers appointed{waiting ? ` · ${waiting} in progress with the contracting team` : ''}</span>
                  <span className="tr-home-bar" aria-hidden="true"><span style={{ width: `${(got / carriers.length) * 100}%` }} /><span style={{ width: `${(waiting / carriers.length) * 100}%` }} className="tr-home-bar-wait" /></span>
                </span>
              ) : null}
            </span>
            <ArrowRight size={18} aria-hidden="true" className="tr-home-go" />
          </>
        ) : <span className="tr-empty">Loading your contracting…</span>}
      </button>

      <AnnouncementToday user={user} />

      <section aria-labelledby="tr-home-jump">
        <h2 className="tr-home-label" id="tr-home-jump">Jump to</h2>
        <div className="tr-home-actions">
          {actions.map(a => (
            <button key={a.id} type="button" className="tr-card tr-home-action" onClick={() => go(a.id)}>
              <span className="tr-home-action-icon"><a.Icon size={20} aria-hidden="true" /></span>
              <strong>{a.label}</strong>
              <small>{a.sub}</small>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

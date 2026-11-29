// The office TV (big-pace-ledger.com/tv): a full-screen live board for the
// office TV or a meeting screen. The challenge standings, this week's top 3
// and Team wins, all updating on their own, with a celebration on screen
// the moment a new win posts, a note each time someone books an
// appointment, and how many were booked today. It keeps the screen awake
// while it's open. Shows what the person who opened it can see.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Award, BadgeCheck, CalendarPlus, DollarSign, GraduationCap, Maximize2, Medal, Minimize2, ShieldCheck, Sparkles, Star, Target, Trophy, UserPlus } from 'lucide-react';
import bigMark from '../assets/big-logo-mark.png';
import { fetchWeeklyTop3, fetchWins, postDueWins, subscribeWins } from '../data/wins.js';
import { fetchChallengeBoard, fetchChallenges } from '../data/challenges.js';
import { countAppointmentsBookedSince, fetchAppointmentsBookedSince } from '../data/appointments.js';
import { clearSharedPeople, fetchOrgDirectoryShared } from '../data/team.js';
import { centralDay, centralMidnight, countdown, dayLabel, groupBoard, lastDayOf, METRICS, phaseOf, pickChallenge, winnersDayOf } from '../lib/challenges.js';
import { addDays, fmtDate, parseDate, todayStr, weekStartOf } from '../lib/dates.js';
import { personInitials } from '../lib/format.js';
import { Avatar, useAvatars } from '../components/avatar.jsx';
import { winText } from '../components/wins.jsx';

const KIND_ICON = { sale: DollarSign, first_sale: Star, recruit: UserPlus, joined: Sparkles, licensed: GraduationCap, promotion: Award, pace: Target, issued: ShieldCheck, exam: BadgeCheck, winners: Trophy, badge: Medal };
const KIND_HEAD = { sale: 'Sale!', first_sale: 'First sale!', recruit: 'New recruit!', joined: 'Welcome!', licensed: 'Licensed!', promotion: 'Promotion!', pace: '33 this week!', issued: 'Policy issued!', exam: 'Exam passed!', badge: 'New badge!' };
const TOP3 = [['pace', 'Appointments set', CalendarPlus], ['sales', 'Sales', DollarSign], ['recruits', 'Recruits', UserPlus]];
const CELEBRATE_MS = 9000;
const BOOKED_MS = 6000; // each "just booked an appointment" note
const FRESH_MS = 30 * 60000; // only wins from the last half hour get a celebration
const MIN = 60000;

function ago(iso, now) {
  const min = Math.round((now - new Date(iso).getTime()) / MIN);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} hr ago`;
  const d = Math.round(h / 24);
  return d === 1 ? 'yesterday' : `${d} days ago`;
}

// Keeps the screen on while the board is showing (when the browser can).
function useWakeLock() {
  useEffect(() => {
    let lock = null, stopped = false;
    const get = async () => {
      if (stopped || document.visibilityState !== 'visible' || !navigator.wakeLock) return;
      try { lock = await navigator.wakeLock.request('screen'); } catch { /* not allowed: the TV's own settings decide */ }
    };
    get();
    const again = () => { if (document.visibilityState === 'visible') get(); };
    document.addEventListener('visibilitychange', again);
    return () => { stopped = true; document.removeEventListener('visibilitychange', again); if (lock) lock.release().catch(() => {}); };
  }, []);
}

// Hides the pointer and the buttons after a few still seconds.
function useIdle(ms = 4000) {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    let t = setTimeout(() => setIdle(true), ms);
    const wake = () => { setIdle(false); clearTimeout(t); t = setTimeout(() => setIdle(true), ms); };
    ['pointermove', 'pointerdown', 'keydown'].forEach(e => window.addEventListener(e, wake));
    return () => { clearTimeout(t); ['pointermove', 'pointerdown', 'keydown'].forEach(e => window.removeEventListener(e, wake)); };
  }, [ms]);
  return idle;
}

// Reloads early each morning so the board picks up PaceLedger updates.
function useMorningReload() {
  useEffect(() => {
    const next = new Date();
    next.setHours(4, 0, 0, 0);
    if (next.getTime() <= Date.now()) next.setDate(next.getDate() + 1);
    const t = setTimeout(() => window.location.reload(), next.getTime() - Date.now());
    return () => clearTimeout(t);
  }, []);
}

export function TvScreen({ user }) {
  const [now, setNow] = useState(() => Date.now());
  const [names, setNames] = useState(() => new Map());
  const [wins, setWins] = useState(null);
  const [top3, setTop3] = useState(null);
  const [challenges, setChallenges] = useState(null);
  const [board, setBoard] = useState(null);
  const [queue, setQueue] = useState([]); // wins waiting for their moment on screen
  const [full, setFull] = useState(false);
  const [bookedToday, setBookedToday] = useState(null);
  const [booked, setBooked] = useState([]); // "just booked" notes waiting their turn
  const [boardTick, setBoardTick] = useState(0); // asks the challenge board to refresh now
  const seen = useRef(null); // win ids already on the board
  const bookedSince = useRef(new Date().toISOString());
  const bookedSeen = useRef(new Set());
  const avatars = useAvatars();
  const idle = useIdle();
  useWakeLock();
  useMorningReload();

  const weekStart = weekStartOf(todayStr());
  const ch = pickChallenge(challenges, now);
  const phase = phaseOf(ch, now);

  // Clock, every 15 seconds.
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 15000); return () => clearInterval(t); }, []);
  useEffect(() => { document.title = 'PaceLedger · Office TV'; }, []);

  const loadNames = useCallback(() => fetchOrgDirectoryShared().then(dir => setNames(new Map((dir || []).map(p => [p.id, p.display_name])))), []);
  const loadTop3 = useCallback(() => fetchWeeklyTop3(weekStart).then(t => { if (t) setTop3(t); }), [weekStart]);
  const loadChallenges = useCallback(() => fetchChallenges().then(setChallenges), []);
  // New wins (from the live feed or the once-a-minute check): onto the
  // board, and recent ones get their moment.
  const addWins = useCallback(rows => {
    const fresh = [];
    setWins(prev => {
      const list = Array.isArray(prev) ? [...prev] : [];
      rows.forEach(w => { if (!list.some(x => x.id === w.id)) list.push(w); });
      return list.sort((a, b) => (a.occurred_at < b.occurred_at ? 1 : -1)).slice(0, 20);
    });
    if (seen.current) {
      rows.forEach(w => {
        if (seen.current.has(w.id)) return;
        seen.current.add(w.id);
        if (w.kind !== 'winners' && Date.now() - Date.parse(w.occurred_at) < FRESH_MS) fresh.push(w);
      });
      if (fresh.length) setQueue(q => [...q, ...fresh.reverse()]);
    }
  }, []);
  // Appointments booked: today's count, and a note for each new one.
  const loadBooked = useCallback(async () => {
    const today = centralMidnight(centralDay(new Date().toISOString()));
    const [n, rows] = await Promise.all([countAppointmentsBookedSince(today), fetchAppointmentsBookedSince(bookedSince.current)]);
    if (n != null) setBookedToday(n);
    const fresh = (rows || []).filter(r => !bookedSeen.current.has(r.id));
    if (!fresh.length) return;
    fresh.forEach(r => bookedSeen.current.add(r.id));
    bookedSince.current = fresh[fresh.length - 1].created_at;
    setBooked(q => [...q, fresh.map(r => r.user_id)]);
    setBoardTick(t => t + 1);
  }, []);
  const loadWins = useCallback(async () => {
    const w = await fetchWins(12);
    if (w.unavailable) { setWins(prev => prev || []); return; }
    if (!seen.current) { seen.current = new Set(w.rows.map(x => x.id)); setWins(w.rows); return; }
    addWins(w.rows);
  }, [addWins]);

  // First load, then on their own: wins live (and checked each minute in
  // case the live feed drops), the top 3 every two minutes, challenges
  // every five.
  useEffect(() => {
    postDueWins().finally(loadWins);
    loadNames(); loadTop3(); loadChallenges(); loadBooked();
    const a = setInterval(() => { loadWins(); loadBooked(); }, MIN);
    const b = setInterval(loadTop3, 2 * MIN);
    const c = setInterval(loadChallenges, 5 * MIN);
    const stop = subscribeWins({
      onWin: (type, row) => {
        if (type === 'INSERT') { addWins([row]); setTimeout(loadTop3, 1500); }
        else if (type === 'DELETE') setWins(prev => (Array.isArray(prev) ? prev.filter(w => w.id !== row.id) : prev));
      },
      onReaction: () => {},
    });
    return () => { clearInterval(a); clearInterval(b); clearInterval(c); stop(); };
  }, [loadWins, loadNames, loadTop3, loadChallenges, loadBooked, addWins]);

  // The challenge board, every minute while it's on.
  useEffect(() => {
    if (!ch || (phase !== 'live' && phase !== 'winners')) { setBoard(null); return undefined; }
    const load = () => fetchChallengeBoard(ch.id).then(setBoard);
    load();
    if (phase !== 'live') return undefined;
    const t = setInterval(load, MIN);
    return () => clearInterval(t);
  }, [ch && ch.id, phase, boardTick]); // eslint-disable-line react-hooks/exhaustive-deps

  // Someone new in a win (a recruit who just signed up): names again.
  useEffect(() => {
    if (!Array.isArray(wins) || !names.size) return;
    const missing = wins.some(w => [w.user_id, w.detail && w.detail.recruit_id].some(id => id && !names.has(id)));
    if (missing) { clearSharedPeople(); loadNames(); }
  }, [wins]); // eslint-disable-line react-hooks/exhaustive-deps

  // One "just booked" note at a time.
  const bookedNow = booked[0] || null;
  useEffect(() => {
    if (!bookedNow) return undefined;
    const t = setTimeout(() => setBooked(q => q.slice(1)), BOOKED_MS);
    return () => clearTimeout(t);
  }, [bookedNow]);

  // One celebration at a time.
  const showing = queue[0] || null;
  useEffect(() => {
    if (!showing) return undefined;
    const t = setTimeout(() => setQueue(q => q.slice(1)), CELEBRATE_MS);
    return () => clearTimeout(t);
  }, [showing && showing.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const sync = () => setFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);
  const toggleFull = () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {});
  };

  const nameOf = id => names.get(id) || '';
  const sys = (user.solarSystems || []).find(s => s.id === user.solarSystemId) || null;
  const isBig = !sys || sys.short_name === 'BIG';
  const clock = new Date(now);
  const showChallenge = !!ch && phase !== 'over';
  const fmtDay = d => parseDate(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

  return (
    <div className={`tv ${idle ? 'tv-idle' : ''} ${showChallenge ? 'tv-has-chal' : ''}`}>
      <header className="tv-top">
        <div className="tv-brand">
          {isBig ? <img className="tv-logo" src={bigMark} alt="" /> : null}
          <div>
            <div className="tv-org">{(sys && sys.name) || user.solarSystemName || 'PaceLedger'}</div>
            <div className="tv-app">Pace<em>Ledger</em> · live board</div>
          </div>
        </div>
        <div className="tv-clock" aria-live="off">
          <b>{clock.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</b>
          <span>{clock.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</span>
          {bookedToday != null ? <span className="tv-today-n"><CalendarPlus size={16} aria-hidden="true" /> {bookedToday} appointment{bookedToday === 1 ? '' : 's'} set today</span> : null}
        </div>
        <div className="tv-tools">
          <button type="button" className="tv-btn" onClick={toggleFull} aria-label={full ? 'Exit full screen' : 'Full screen'} title={full ? 'Exit full screen' : 'Full screen'}>
            {full ? <Minimize2 size={20} /> : <Maximize2 size={20} />}<span>{full ? 'Exit full screen' : 'Full screen'}</span>
          </button>
          <a className="tv-btn" href="/" aria-label="Back to PaceLedger"><ArrowLeft size={20} /><span>Back</span></a>
        </div>
      </header>

      <main className="tv-grid">
        <div className="tv-left">
          {showChallenge ? <ChallengePanel ch={ch} phase={phase} board={board} now={now} avatars={avatars} /> : null}
          <section className="tv-panel tv-top3" aria-labelledby="tv-top3-h">
            <div className="tv-panel-head">
              <h2 id="tv-top3-h">This week's top 3</h2>
              <span>{fmtDay(weekStart)} – {fmtDay(fmtDate(addDays(parseDate(weekStart), 6)))}</span>
            </div>
            <div className="tv-cols">
              {TOP3.map(([key, label, Icon]) => (
                <div key={key} className="tv-col">
                  <h3><Icon size={18} aria-hidden="true" /> {label}</h3>
                  {!top3 ? <p className="tv-empty">Loading…</p>
                    : top3[key].length === 0 ? <p className="tv-empty">Nobody yet this week. Who's first?</p>
                      : <Ranks rows={top3[key].slice(0, 3)} avatars={avatars} />}
                </div>
              ))}
            </div>
          </section>
        </div>

        <section className="tv-panel tv-wins" aria-labelledby="tv-wins-h">
          <div className="tv-panel-head">
            <h2 id="tv-wins-h"><Trophy size={20} aria-hidden="true" /> Team wins</h2>
            <span className="tv-live"><span className="tv-dot" aria-hidden="true" />Live</span>
          </div>
          {wins === null ? <p className="tv-empty">Loading…</p>
            : wins.length === 0 ? <p className="tv-empty">No wins yet. The next sale, recruit or license shows up here.</p> : (
              <ul className="tv-feed">
                {wins.slice(0, 9).map(w => {
                  const Icon = KIND_ICON[w.kind] || Award;
                  return (
                    <li key={w.id} className={`tv-win tv-win-${w.kind} ${showing && showing.id === w.id ? 'tv-win-now' : ''}`}>
                      <span className="tv-win-av" aria-hidden="true">
                        {w.kind === 'winners' ? <span className="tv-face tv-face-trophy"><Trophy size={22} /></span>
                          : <Avatar url={avatars.get(w.user_id)} className="tv-face">{personInitials(nameOf(w.user_id) || '?')}</Avatar>}
                        <span className={`tv-win-badge tr-win-badge-${w.kind}`}><Icon size={12} strokeWidth={2.5} /></span>
                      </span>
                      <span className="tv-win-text">{winText(w, nameOf, null)}</span>
                      <span className="tv-win-time">{ago(w.occurred_at, now)}</span>
                    </li>
                  );
                })}
              </ul>
            )}
        </section>
      </main>

      {bookedNow ? <BookedNote key={bookedNow.join()} ids={bookedNow} nameOf={nameOf} avatars={avatars} /> : null}
      {showing ? <Celebration key={showing.id} w={showing} nameOf={nameOf} avatars={avatars} more={queue.length - 1} /> : null}
    </div>
  );
}

function Ranks({ rows, avatars }) {
  return (
    <ol className="tv-ranks">
      {rows.map((r, i) => (
        <li key={r.user_id} className={`tv-rank tv-rank-${(r.place || i + 1)}`}>
          <span className="tv-place" aria-label={`Number ${r.place || i + 1}`}>{r.place || i + 1}</span>
          <Avatar url={avatars.get(r.user_id)} className="tv-face">{personInitials(r.display_name || '?')}</Avatar>
          <span className="tv-name">{r.display_name}</span>
          <span className="tv-n">{r.n}</span>
        </li>
      ))}
    </ol>
  );
}

function ChallengePanel({ ch, phase, board, now, avatars }) {
  const groups = groupBoard(board || [], ch.metrics, null);
  const left = countdown(ch.ends_at, now);
  return (
    <section className={`tv-panel tv-chal tv-chal-${phase} tv-chal-${ch.theme === 'thanksgiving' ? 'thanksgiving' : 'classic'}`} aria-labelledby="tv-chal-h">
      <div className="tv-panel-head">
        <h2 id="tv-chal-h">{ch.title}</h2>
        {phase === 'live' ? (
          <span className="tv-chal-left"><span className="tv-live"><span className="tv-dot" aria-hidden="true" />Live</span>
            <b>{left.days}</b>d <b>{left.hours}</b>h <b>{left.minutes}</b>m left</span>
        ) : phase === 'winners' ? <span className="tv-chal-left"><Trophy size={18} aria-hidden="true" /> Final results</span>
          : <span className="tv-chal-left">Starts {dayLabel(centralDay(ch.starts_at))}</span>}
      </div>
      {ch.tagline && phase !== 'winners' ? <p className="tv-chal-tag">{ch.tagline}</p> : null}
      {phase === 'winners' ? <p className="tv-chal-tag">That's a wrap. Congratulations to our winners!</p> : null}
      {phase === 'upcoming' ? (
        <p className="tv-empty">Runs through {dayLabel(lastDayOf(ch))}. {ch.metrics.map(m => METRICS[m].label).join(' and ')} count. The top 3 show here, live, once it starts.</p>
      ) : (
        <div className="tv-cols">
          {ch.metrics.map(m => (
            <div key={m} className="tv-col">
              <h3>{METRICS[m].label}<small>{groups[m].people ? ` · ${groups[m].people} on the board` : ''}</small></h3>
              {board === null ? <p className="tv-empty">Loading…</p>
                : groups[m].top.length === 0 ? <p className="tv-empty">Nobody on the board yet.</p>
                  : <Ranks rows={groups[m].top} avatars={avatars} />}
            </div>
          ))}
        </div>
      )}
      {phase === 'live' ? <p className="tv-chal-foot">Winners {dayLabel(winnersDayOf(ch))}</p> : null}
    </section>
  );
}

// "Jordan Ellis just set an appointment" (or "Jordan, Taylor and 2 others
// just set appointments"), along the bottom for a few seconds.
function BookedNote({ ids, nameOf, avatars }) {
  const people = [...new Set(ids)];
  const name = id => nameOf(id) || 'Someone';
  const first = id => name(id).split(/\s+/)[0];
  const many = ids.length > 1;
  const who = people.length === 1 ? <strong>{name(people[0])}</strong>
    : people.length === 2 ? <><strong>{first(people[0])}</strong> and <strong>{first(people[1])}</strong></>
      : <><strong>{first(people[0])}</strong>, <strong>{first(people[1])}</strong> and {people.length - 2} other{people.length === 3 ? '' : 's'}</>;
  return (
    <div className="tv-booked" role="status">
      <span className="tv-booked-faces" aria-hidden="true">
        {people.slice(0, 3).map(id => <Avatar key={id} url={avatars.get(id)} className="tv-face">{personInitials(name(id))}</Avatar>)}
      </span>
      <CalendarPlus size={22} aria-hidden="true" className="tv-booked-ic" />
      <span>{who} just set {many ? `${ids.length} appointments` : 'an appointment'}</span>
    </div>
  );
}

// A new win, big, for a few seconds, with confetti.
function Celebration({ w, nameOf, avatars, more }) {
  const Icon = KIND_ICON[w.kind] || Award;
  const pieces = Array.from({ length: 36 }, (_, i) => i);
  return (
    <div className="tv-cele" role="status" aria-live="polite">
      <div className="tv-confetti" aria-hidden="true">
        {pieces.map(i => <i key={i} className={`tv-c${i % 3}`} style={{ '--x': `${(i * 37) % 100}%`, '--d': `${(i % 9) * 0.22}s`, '--r': `${(i * 53) % 360}deg` }} />)}
      </div>
      <div className="tv-cele-card">
        <div className="tv-cele-kicker"><Icon size={22} aria-hidden="true" /> {KIND_HEAD[w.kind] || 'Team win!'}</div>
        <Avatar url={avatars.get(w.user_id)} className="tv-cele-face">{personInitials(nameOf(w.user_id) || '?')}</Avatar>
        <div className="tv-cele-text">{winText(w, nameOf, null)}</div>
        {more > 0 ? <div className="tv-cele-more">+{more} more</div> : null}
      </div>
    </div>
  );
}

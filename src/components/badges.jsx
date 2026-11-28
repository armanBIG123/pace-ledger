// Badges: the shelf on Growth → My path (every badge, earned or with how
// close you are), and a row of earned ones on someone's card in the Org
// Chart. Earned automatically (see data/badges.js); nobody claims one.
import { useEffect, useState } from 'react';
import { Award, CalendarCheck, DollarSign, Flame, GraduationCap, Rocket, Target, Trophy, UserPlus } from 'lucide-react';
import { fetchBadgeShelf } from '../data/badges.js';
import { useLive } from '../data/live.js';
import { HIERARCHY_TIERS } from '../hierarchy.js';

export const BADGES = [
  { key: 'first_appointment', name: 'First appointment', how: 'Set your first appointment.', Icon: CalendarCheck },
  { key: 'ten_in_30', name: '10 in 30', how: '10 appointments in your first 30 days.', Icon: Rocket },
  { key: 'first_recruit', name: 'First recruit', how: 'Someone joins with your invite link.', Icon: UserPlus },
  { key: 'licensed', name: 'Licensed', how: 'Get licensed and appointed.', Icon: GraduationCap },
  { key: 'first_sale', name: 'First sale', how: 'Make your first sale.', Icon: DollarSign },
  { key: 'club_33', name: '33 Club', how: '33 appointments in one week.', Icon: Target },
  { key: 'streak_4', name: '4-week streak', how: '33 or more, four weeks in a row.', Icon: Flame },
  { key: 'promotion', name: 'Promotion', how: 'Move up a level.', Icon: Award },
  { key: 'champion', name: 'Challenge champion', how: 'Finish 1st in a challenge.', Icon: Trophy },
];
export const BADGE_OF = Object.fromEntries(BADGES.map(b => [b.key, b]));
const TIER_ORDER = HIERARCHY_TIERS.map(t => t.key);
const tierName = k => (HIERARCHY_TIERS.find(t => t.key === k) || {}).name || k;
const day = iso => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: new Date(iso).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });

// One entry per badge: earned (newest promotion, champion count) or not.
export function shelfOf(earned) {
  return BADGES.map(b => {
    const mine = (earned || []).filter(e => e.badge === b.key);
    if (!mine.length) return { ...b, earned: false };
    if (b.key === 'promotion') {
      const top = mine.slice().sort((x, y) => TIER_ORDER.indexOf(y.ref) - TIER_ORDER.indexOf(x.ref))[0];
      return { ...b, earned: true, at: top.earned_at, label: tierName(top.ref), times: mine.length };
    }
    const latest = mine.slice().sort((x, y) => (x.earned_at < y.earned_at ? 1 : -1))[0];
    return { ...b, earned: true, at: mine.map(m => m.earned_at).sort()[0], times: mine.length, latest };
  });
}

// What a badge you don't have yet still needs: { text, value, max } (value/max for the bar).
export function progressOf(key, p) {
  if (!p) return null;
  switch (key) {
    case 'ten_in_30':
      return p.first30_days_left > 0
        ? { text: `${Math.min(p.first30, 10)} of 10 · ${p.first30_days_left} day${p.first30_days_left === 1 ? '' : 's'} left`, value: Math.min(p.first30, 10), max: 10 }
        : { text: 'For your first 30 days', closed: true };
    case 'club_33': return { text: `Best week: ${Math.min(p.best_week, 33)} of 33 · this week ${p.this_week}`, value: Math.min(p.best_week, 33), max: 33 };
    case 'streak_4': return { text: `${Math.min(p.streak, 4)} of 4 weeks in a row`, value: Math.min(p.streak, 4), max: 4 };
    default: return null;
  }
}

function Medal({ b, small }) {
  const Icon = b.Icon;
  return (
    <span className={`tr-badge-medal tr-badge-${b.key} ${b.earned ? 'tr-badge-earned' : 'tr-badge-locked'} ${small ? 'tr-badge-medal-sm' : ''}`} aria-hidden="true">
      <Icon size={small ? 14 : 20} strokeWidth={2.2} />
    </span>
  );
}

// Growth → My path.
export function BadgeShelf({ user }) {
  const live = useLive(['badges', user.id], () => fetchBadgeShelf(), { topics: ['appointments'] });
  const data = live.data;
  if (data === null) return null; // not available yet
  const shelf = shelfOf(data ? data.earned : []);
  const got = shelf.filter(b => b.earned).length;
  return (
    <section className="tr-card tr-badges" aria-labelledby="tr-badges-title">
      <div className="tr-row-head">
        <h3 className="tr-h3" id="tr-badges-title" style={{ margin: 0 }}>Badges</h3>
        <span className="tr-badges-count">{data === undefined ? '' : `${got} of ${BADGES.length}`}</span>
      </div>
      <p className="tr-badges-sub">Earned automatically from what you log. Each new one shows up in Team wins or on your phone.</p>
      <ul className="tr-badges-grid">
        {shelf.map(b => {
          const prog = b.earned ? null : progressOf(b.key, data && data.progress);
          return (
            <li key={b.key} className={`tr-badge ${b.earned ? 'tr-badge-on' : ''} ${prog && prog.closed ? 'tr-badge-closed' : ''}`}>
              <Medal b={b} />
              <div className="tr-badge-text">
                <div className="tr-badge-name">{b.earned && b.label ? b.label : b.name}{b.earned && b.key === 'champion' && b.times > 1 ? <span className="tr-badge-times"> ×{b.times}</span> : null}</div>
                <div className="tr-badge-sub">
                  {b.earned
                    ? (b.key === 'champion' && b.latest && b.latest.detail && b.latest.detail.challenge
                      ? `${b.latest.detail.challenge} · ${day(b.latest.earned_at)}`
                      : b.key === 'promotion' ? `Promotion · ${day(b.at)}` : `Earned ${day(b.at)}`)
                    : prog ? prog.text : b.how}
                </div>
                {prog && prog.max ? <span className="tr-badge-bar" aria-hidden="true"><i style={{ width: `${Math.round((prog.value / prog.max) * 100)}%` }} /></span> : null}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// Someone's card in the Org Chart: the badges they've earned.
export function BadgeRow({ personId }) {
  const [data, setData] = useState(undefined);
  useEffect(() => {
    let alive = true;
    setData(undefined);
    fetchBadgeShelf(personId).then(d => { if (alive) setData(d); });
    return () => { alive = false; };
  }, [personId]);
  if (!data) return null;
  const earned = shelfOf(data.earned).filter(b => b.earned);
  return (
    <div className="tr-badge-row" aria-label="Badges">
      {earned.length === 0 ? <span className="tr-badge-none">No badges yet</span> : earned.map(b => (
        <span key={b.key} className="tr-badge-chip" title={`${b.label || b.name}${b.times > 1 && b.key === 'champion' ? ` ×${b.times}` : ''} · ${day(b.at)}`}>
          <Medal b={b} small /><span>{b.label || b.name}{b.key === 'champion' && b.times > 1 ? ` ×${b.times}` : ''}</span>
        </span>
      ))}
    </div>
  );
}

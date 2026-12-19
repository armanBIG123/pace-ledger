// Pieces of Growth (My work → Growth): your level and path, progress to the next level, the promotion ladder, licensing tracker and incentives.
import { useCallback, useEffect, useState } from 'react';
import { Check, Eye, EyeOff, Pencil } from 'lucide-react';
import { addBusinessDays, AML_COURSE_URL, amlStatus, carrierNumbersOf, carriersFor, contractingInApp, ownContractingOf, daysBetween, examWhen, fetchLicensingProgress, licensingStatus, saveLicensingProgress, US_STATES, WRITING_NUMBER_BUSINESS_DAYS } from '../licensing.js';
import { computeDownline, computeReadiness, computeTierProgress, HIERARCHY_TIER_WINDOW_LABELS, HIERARCHY_TIERS, isLicensed, nextTierAfter } from '../hierarchy.js';
import { fmtShortDate, todayStr, weekStartOf } from '../lib/dates.js';
import { DATE_SET_OPTIONS, getStatus, WEEKLY_TOTAL_TARGET } from '../lib/pace.js';
import { closestDirect, milestoneSummary, progressPct, tierInfo } from '../lib/milestones.js';
import { bodyName, bodyScale, CelestialBody, CelestialDefs, JourneyStrip, makeStars, PaceRing, ringRadius } from '../components/CelestialBody.jsx';
import { GapCallout, NextLevel } from '../components/milestones.jsx';
import { lowerFirst } from '../lib/format.js';
import { fetchAppointmentsAsTrainee, fetchAppointmentsForUserIds, fetchAppointmentsImPresenting, fetchMyAppointments } from '../data/appointments.js';
import { fetchHierarchyPeople, fetchMyLicensing, saveLicensing } from '../data/team.js';
import { PageHead, SkeletonCards } from '../components/ui.jsx';
import { useLive } from '../data/live.js';
import { AgreementHistory, AgreementSheet, ContractingFormSheet, contractingChanged, useMyContracting } from '../components/contracting.jsx';
import { askConfirm } from '../components/confirm.jsx';
import { contractingWords, withdrawContractingInfo } from '../data/contracting.js';
import { agentStage, earlierContracting, fmtDay, fmtWhen } from '../lib/contracting.js';
import { creditRows } from '../lib/credit.js';
import { fetchMyBusiness, fetchMyCarrierRequests, fetchMySureLcLink, formatEin, maskEin, saveMyBusiness } from '../data/desk.js';

// The career ladder: one rung per tier, top of the ladder first. Rungs
// already reached are marked done, your current one is highlighted, and the
// rest show what it takes to get there.
export function TierLadder({ currentTierKey }) {
  const currentIdx = HIERARCHY_TIERS.findIndex(t => t.key === currentTierKey);
  const rungs = HIERARCHY_TIERS.map((tier, i) => ({ tier, i })).reverse();
  return (
    <ol className="tr-card tr-ladder" aria-label="Promotion ladder">
      {rungs.map(({ tier, i }) => {
        const state = currentIdx === -1 ? 'ahead' : i < currentIdx ? 'done' : i === currentIdx ? 'current' : i === currentIdx + 1 ? 'next' : 'ahead';
        return (
          <li key={tier.key} className={`tr-rung tr-rung-${state}`} aria-current={state === 'current' ? 'step' : undefined}>
            <span className="tr-rung-node" aria-hidden="true">{state === 'done' ? <Check size={13} strokeWidth={3} /> : null}</span>
            <div className="tr-rung-body">
              <div className="tr-rung-head">
                <span className="tr-rung-name">{tier.name} <span className="tr-rung-abbr">{tier.key}</span></span>
                {state === 'current' ? <span className="tr-status tr-status-amber">You are here</span> : state === 'next' ? <span className="tr-status tr-status-none">Next</span> : null}
                <span className="tr-rung-pct">{tier.commission}%</span>
              </div>
              {tier.criteria.length === 0 ? (
                <div className="tr-rung-meta">Automatically assigned at sign-up.</div>
              ) : state !== 'done' ? (
                <>
                  <div className="tr-rung-meta">{HIERARCHY_TIER_WINDOW_LABELS[tier.window]}</div>
                  <ul className="tr-rung-criteria">{tier.criteria.map((c, k) => <li key={k}>{c}</li>)}</ul>
                </>
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function RequirementRow({ req }) {
  if (req.kind === 'status') {
    return (
      <div className="tr-req-row">
        <span className="tr-req-label">{req.label}</span>
        <span className={`tr-type-badge ${req.met ? 'tr-type-badge-both' : ''}`}>{req.met ? '✓ Done' : 'Not yet'}</span>
      </div>
    );
  }
  if (req.kind === 'count' || req.kind === 'money') {
    const isMoney = req.kind === 'money';
    const pct = Math.min(100, (req.current / req.target) * 100);
    return (
      <div className="tr-req-row tr-req-row-bar">
        <div className="tr-req-head">
          <span className="tr-req-label">{req.label}</span>
          <span className="tr-req-nums">{isMoney ? `$${req.current.toLocaleString()} / $${req.target.toLocaleString()}` : `${req.current} / ${req.target}`}</span>
        </div>
        <div className="tr-req-track"><div className={`tr-req-bar ${req.met ? 'tr-req-bar-met' : ''}`} style={{ width: `${Math.max(pct, req.current > 0 ? 4 : 0)}%` }} /></div>
      </div>
    );
  }
  if (req.kind === 'money-consecutive') {
    return (
      <div className="tr-req-row tr-req-row-bar">
        <div className="tr-req-head">
          <span className="tr-req-label">{req.label} — 2 consecutive months at ${req.target.toLocaleString()}+</span>
        </div>
        <div className="tr-req-months">
          {req.months.map(m => (
            <div key={`${m.year}-${m.month}`} className={`tr-req-month ${m.met ? 'tr-req-month-met' : ''} ${m.applicable === false ? 'tr-req-month-na' : ''}`}>
              <span className="tr-req-month-label">{m.label}{m.isCurrent ? ' (so far)' : ''}</span>
              <span className="tr-req-month-sum">{m.applicable === false ? 'Before promotion' : `$${m.sum.toLocaleString()}`}</span>
            </div>
          ))}
        </div>
      </div>
    );
  }
  return null;
}

// My path: your own level drawn as its body, this week's pace ring, the
// people in your orbit, and the whole journey from comet to galaxy.
const HERO_STARS = makeStars(46, 400, 170, 3);
const LEVEL_KEYS = HIERARCHY_TIERS.map(t => t.key);
export function MyPathHero({ tierKey, pace, moons }) {
  const tier = tierInfo(tierKey);
  if (!tier) return null;
  const r = 30 * bodyScale(tier.key);
  const ringR = ringRadius(tier.key, r);
  const article = /^[AEIOU]/.test(tier.name) ? 'an' : 'a';
  return (
    <div className="tr-path-hero">
      <CelestialDefs />
      <svg className="tr-path-hero-stars" viewBox="0 0 400 170" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        {HERO_STARS.map((st, i) => <circle key={i} cx={st.x} cy={st.y} r={st.r * 0.8} fill="#fff" opacity={st.o * 0.8} />)}
      </svg>
      <div className="tr-path-hero-top">
        <svg className="tr-path-hero-body" viewBox="-62 -62 124 124" aria-hidden="true">
          <CelestialBody tier={tier.key} r={r} />
          <PaceRing r={ringR} done={pace.total} target={WEEKLY_TOTAL_TARGET} status={pace.status} width={3.4} />
          {Array.from({ length: Math.min(6, moons) }, (_, m) => {
            const a = (m / Math.min(6, moons)) * Math.PI * 2 - Math.PI / 4;
            return <circle key={m} cx={Math.cos(a) * (ringR + 9)} cy={Math.sin(a) * (ringR + 9)} r="3.4" fill="#C9D6E3" />;
          })}
        </svg>
        <div>
          <div className="tr-path-hero-k">You're {article}</div>
          <div className="tr-path-hero-h">{tier.name}</div>
          <div className="tr-path-hero-s">{bodyName(tier.key)} · {tier.commission}% commission</div>
          <div className={`tr-path-hero-p tr-path-hero-p-${pace.status}`}>{pace.total}/{WEEKLY_TOTAL_TARGET} this week{moons ? ` · ${moons} in your orbit` : ''}</div>
        </div>
      </div>
      <JourneyStrip tiers={LEVEL_KEYS} current={tier.key} />
    </div>
  );
}

export function MyProgressCard({ user }) {
  const live = useLive(['my-progress', user.id, user.hierarchyTier || ''], async () => {
    const [orgDirectory, licensing, myAppts, traineeAppts, licProgress, presenting] = await Promise.all([
      fetchHierarchyPeople(),
      fetchMyLicensing(user.id),
      fetchMyAppointments(user.id),
      fetchAppointmentsAsTrainee(user.id),
      fetchLicensingProgress(user.id),
      fetchAppointmentsImPresenting(user.id).catch(() => []),
    ]);
    const person = { ...(orgDirectory.find(p => p.id === user.id) || { id: user.id, manager_id: null }), hierarchy_tier: user.hierarchyTier, ...licensing };
    const week = weekStartOf(todayStr());
    const thisWeek = [...myAppts, ...presenting].filter(a => a.weekOf === week && !a.isFollowUp);
    const counts = DATE_SET_OPTIONS.map(opt => thisWeek.filter(a => a.dateSetOption === opt.value).length);
    const directs = orgDirectory.filter(p => p.manager_id === user.id);
    const hero = { pace: { total: counts.reduce((x, y) => x + y, 0), status: getStatus(counts, week) }, moons: directs.length };
    if (!person.hierarchy_tier) return { hero, notSet: true };
    if (!nextTierAfter(person.hierarchy_tier)) return { hero, atTop: true };
    const downline = computeDownline(user.id, orgDirectory).filter(p => p.id !== user.id);
    const downlineAppts = await fetchAppointmentsForUserIds(downline.map(p => p.id));
    const downIds = new Set(downline.map(p => p.id));
    const credited = creditRows([...myAppts, ...presenting, ...downlineAppts]);
    const myCredit = credited.filter(a => a.userId === user.id);
    const downCredit = credited.filter(a => downIds.has(a.userId));
    const mine = computeTierProgress(person, orgDirectory, myCredit, downCredit, traineeAppts);
    const sold = [...myAppts, ...presenting, ...downlineAppts].filter(a => a.officiallySold);
    const directPct = new Map(computeReadiness(orgDirectory, sold, directs.map(d => d.id)).map(x => [x.member.id, progressPct(x.progress)]));
    return {
      hero,
      progress: mine,
      summary: milestoneSummary(person, mine, {
        licensing: licProgress && licProgress.error ? null : licensingStatus(licProgress, person),
        closestFor: tierKey => closestDirect(directs, tierKey, id => directPct.get(id) ?? null),
      }),
    };
  }, { topics: ['appointments', 'people', 'licensing'] });
  const loading = live.loading;
  const { hero = null, notSet = false, atTop = false, progress = null, summary = null } = live.data || {};

  if (loading) return <SkeletonCards count={2} />;
  const heroEl = hero && user.hierarchyTier ? <MyPathHero tierKey={user.hierarchyTier} pace={hero.pace} moons={hero.moons} /> : null;
  if (notSet) {
    return <div className="tr-card"><p className="tr-empty">Your comp level hasn't been set yet. Ask a super admin to set it in Manage Team.</p></div>;
  }
  if (atTop) {
    return <>{heroEl}<div className="tr-card"><p className="tr-empty">You've reached the top of the ladder — Executive Vice Chairman.</p></div></>;
  }
  if (!progress) return heroEl;

  return (
    <>
      {heroEl}
      <div className="tr-card tr-progress-card">
        <div className="tr-row-head" style={{ marginBottom: 2 }}>
          <h3 className="tr-h3" style={{ margin: 0 }}>Your progress toward {progress.nextTier.name} ({progress.nextTier.key})</h3>
        </div>
        <p className="tr-subtitle" style={{ margin: '2px 0 12px' }}>{HIERARCHY_TIER_WINDOW_LABELS[progress.nextTier.window]}</p>
        {summary ? <div className="tr-progress-summary"><NextLevel summary={summary} /></div> : null}
        {progress.results.map((req, i) => <RequirementRow key={i} req={req} />)}
        <GapCallout summary={summary} />
      </div>
    </>
  );
}

export function IncentivesBody() {
  return (
    <>
      <PageHead title="Incentives" />
      <div className="tr-card"><p className="tr-empty">Coming soon.</p></div>
    </>
  );
}

// A solar system with its own carriers (Elite Financial Services): one
// writing number from each, ticked off as they're added.
// Where the contracting team has each carrier (Contracting desk), so the agent sees it moving.
const DESK_WORDS = { requested: 'requested', pending: 'pending', declined: 'declined' };
function CarrierChecklist({ carriers, userId }) {
  const [requests, setRequests] = useState({});
  useEffect(() => { if (userId) fetchMyCarrierRequests(userId).then(setRequests); }, [userId]);
  const got = carriers.filter(c => c.number).length;
  // The contracting team's notes, written out (not hidden behind a hover).
  const noted = carriers.filter(c => !c.number && requests[c.carrier] && requests[c.carrier].note);
  return (
    <span className="tr-lic-carriers">
      <span>{got === 0 ? 'One from each carrier. Add each one below as it arrives.'
        : got === carriers.length ? 'All on file.' : `${got} of ${carriers.length} on file. Add the rest below as they arrive.`}</span>
      <span className="tr-lic-carrier-list">
        {carriers.map(c => (
          <span key={c.carrier} className={`tr-lic-carrier ${c.number ? 'tr-lic-carrier-on' : ''} ${!c.number && requests[c.carrier] ? `tr-lic-carrier-${requests[c.carrier].status}` : ''}`}>
            {c.number ? <Check size={12} strokeWidth={3} aria-hidden="true" /> : null}{c.carrier}{c.number ? <span className="tr-sr-only"> (on file)</span> : null}
            {!c.number && requests[c.carrier] ? <small> · {DESK_WORDS[requests[c.carrier].status]}</small> : null}
          </span>
        ))}
      </span>
      {noted.length ? (
        <span className="tr-lic-notes" role="list" aria-label="Notes from the contracting team">
          <span className="tr-lic-notes-title">From the contracting team</span>
          {noted.map(c => (
            <span key={c.carrier} role="listitem" className={`tr-lic-note tr-lic-note-${requests[c.carrier].status}`}>
              <strong>{c.carrier} · {DESK_WORDS[requests[c.carrier].status]}</strong>
              <span>{requests[c.carrier].note}</span>
            </span>
          ))}
        </span>
      ) : null}
    </span>
  );
}

// "Dec 1, 2026"
const fmtYear = d => (d ? new Date(`${String(d).slice(0, 10)}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '');

export function LicensingTracker({ user, profile }) {
  const inApp = contractingInApp();
  const [ct, reloadCt] = useMyContracting(user, inApp);
  const [sheet, setSheet] = useState(null); // 'agreement' | 'form'
  const [progress, setProgress] = useState(undefined);
  const [provider, setProvider] = useState('');
  const [examDate, setExamDate] = useState('');
  const [amlDate, setAmlDate] = useState('');
  // Fides and EFS: the SureLC link from their leader (undefined while loading).
  const own = ownContractingOf(profile);
  const [surelc, setSurelc] = useState(undefined);
  useEffect(() => { if (own) fetchMySureLcLink().then(setSurelc); }, [own, user.id]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const loadProgress = useCallback(() => fetchLicensingProgress(user.id).then(r => {
    const row = r && !r.error ? r : null;
    setProgress(row);
    setProvider((row && row.course_provider) || '');
    setExamDate((row && row.exam_on) || '');
  }), [user.id]);
  useEffect(() => {
    loadProgress();
    window.addEventListener('paceledger:contracting-changed', loadProgress);
    return () => window.removeEventListener('paceledger:contracting-changed', loadProgress);
  }, [loadProgress]);
  if (progress === undefined || (inApp && !ct)) return <SkeletonCards count={1} />;
  const stage = inApp ? agentStage({ agreements: ct.agreements, kase: ct.kase, settings: ct.settings, writingNumber: profile.fg_writing_number }) : '';
  const raw = progress || {};
  const earlier = inApp ? earlierContracting({ stage, kase: ct.kase, progress: raw, writingNumber: profile.fg_writing_number }) : null;
  const outside = earlier === 'outside';
  // Got a contracting link but never submitted: the agreement step
  // starts over here, so it isn't shown as done.
  const movedHere = earlier === 'moved';
  const p = movedHere ? { ...raw, contracting_sent_on: null } : raw;
  const st = licensingStatus(p, profile);
  const today = todayStr();
  const joinedDays = user.createdAt ? daysBetween(user.createdAt, new Date()) + 1 : null;

  async function save(key, patch) {
    setBusy(key); setError('');
    const res = await saveLicensingProgress(user.id, patch);
    setBusy('');
    if (!res.ok) { setError("That didn't save. Check your connection and try again."); return; }
    setProgress(prev => ({ ...(prev || {}), ...res.row }));
    window.dispatchEvent(new Event('paceledger:onboarding-changed'));
  }
  function scrollToNumbers() {
    const el = document.getElementById('tr-license-numbers');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  const derived = k => ((k === 'course' || k === 'courseDone' || k === 'examBooked' || k === 'examPassed') && (st.done.npn || st.licensed))
    || ((k === 'insuracloud' || k === 'profileSubmitted') && (st.licensed || inApp))
    || (k === 'aml' && !p.aml_completed_on);
  const aml = amlStatus(p.aml_completed_on);
  const sureLcButton = (cls = 'tr-btn-ghost') => (surelc
    ? <a className={`tr-btn ${cls} tr-btn-sm`} href={surelc.url} target="_blank" rel="noopener noreferrer">Open SureLC</a> : null);
  const noLink = surelc === null ? <> Ask your upline for your team's SureLC link: the contracting team hasn't added one yet.</> : null;
  // Contracting in PaceLedger: where they are, from what they've actually done.
  const kase = (ct && ct.kase) || {};
  const signedAgreement = inApp ? (ct.agreements || []).find(a => a.status === 'completed') : null;
  async function withdraw() {
    if (!(await askConfirm({ title: 'Withdraw your contracting info?', body: "It's deleted from PaceLedger right away. You can send it again any time.", confirmLabel: 'Withdraw and delete', danger: true }))) return;
    setBusy('withdraw'); setError('');
    const res = await withdrawContractingInfo();
    setBusy('');
    if (!res.ok) { setError(contractingWords(res.error)); return; }
    contractingChanged();
  }
  function contractingDetail(key) {
    if (key === 'insuracloud') {
      if (signedAgreement) return <span>Signed {fmtDay(signedAgreement.agent_signed_at)} · countersigned {fmtDay(signedAgreement.countersigned_at)}</span>;
      if (stage === 'countersign') return <span><strong>Signed.</strong> Waiting for BIG to countersign; your contracting form opens right after.</span>;
      if (outside) return <span>{p.contracting_sent_on ? `Done ${fmtShortDate(p.contracting_sent_on)}` : 'Done'}</span>;
      if (movedHere) return <span>Contracting happens right here in PaceLedger now. Sign your producer agreement: about 3 minutes. Then you'll send your info here too.</span>;
      return <span>Sign it right here: about 3 minutes. Your name, email and today's date are filled in for you.</span>;
    }
    if (key === 'profileSubmitted') {
      if (outside) return <span>{p.profile_submitted_on ? `Submitted ${fmtShortDate(p.profile_submitted_on)}` : 'Done'}</span>;
      if (stage === 'waiting') return <span>Sent {fmtWhen(kase.info_sent_at)}. BIG is entering it in SureLC; it's deleted from PaceLedger by <strong>{fmtWhen(kase.expires_at)}</strong> at the latest.</span>;
      if (kase.entered_at && kase.delete_reason === 'entered') return <span>Sent {fmtDay(kase.info_sent_at)} · entered in SureLC and deleted from PaceLedger {fmtDay(kase.entered_at)}.</span>;
      if (kase.delete_reason === 'expired') return <span>Your info was deleted 72 hours after you sent it, before BIG got to it. Please send it again.</span>;
      if (!signedAgreement) return <span>Opens once BIG countersigns your producer agreement.</span>;
      if (ct.settings && ct.settings.paused) return <span>BIG paused the form for a moment. Check back soon.</span>;
      return <span>Social Security number, banking, driver's license, E&amp;O, AML and background questions. Encrypted on your device; deleted from PaceLedger once BIG enters it in SureLC, and after 72 hours at most.</span>;
    }
    if (key === 'appointed') {
      if (st.done.appointed) return <span>On file</span>;
      if (outside && numberDue) return <span>Usually arrives within {WRITING_NUMBER_BUSINESS_DAYS} business days of your profile, so by <strong>{fmtShortDate(numberDue)}</strong>. Add it below when it comes.</span>;
      if (stage === 'entered') return <span>BIG entered your info in SureLC. Watch your email for a link from SureLC to review and sign.</span>;
      if (stage === 'review') return <span><strong>Check your email:</strong> SureLC sent you a link to review and sign. Nothing goes to a carrier until you do.</span>;
      if (stage === 'carrier') return <span>You signed in SureLC. BIG is sending it to the carrier.</span>;
      if (stage === 'number') return <span>Sent to the carrier {fmtDay(kase.sent_to_carrier_at)}. Add your writing number below when it arrives.</span>;
      return <span>Comes after you review and sign in SureLC and BIG sends it to the carrier. Add it below.</span>;
    }
    return null;
  }
  function contractingAction(key, isNext) {
    if (key === 'insuracloud' && stage === 'sign' && isNext) {
      return <button type="button" className="tr-btn tr-btn-brass tr-btn-sm" onClick={() => setSheet('agreement')}>Sign your agreement</button>;
    }
    if (key === 'profileSubmitted' && stage === 'send' && isNext && !(ct.settings && ct.settings.paused)) {
      return <button type="button" className="tr-btn tr-btn-brass tr-btn-sm" onClick={() => setSheet('form')}>Fill out the form</button>;
    }
    if (key === 'profileSubmitted' && stage === 'waiting') {
      return <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm tr-ct-withdraw" disabled={busy === 'withdraw'} onClick={withdraw}>Withdraw my info</button>;
    }
    return null;
  }
  const numberDue = p.profile_submitted_on ? addBusinessDays(p.profile_submitted_on, WRITING_NUMBER_BUSINESS_DAYS) : null;

  function detail(step) {
    if (inApp && (step.key === 'insuracloud' || step.key === 'profileSubmitted' || step.key === 'appointed')) return contractingDetail(step.key);
    switch (step.key) {
      case 'course':
        return st.done.course
          ? <span>{p.course_started_on ? `Started ${fmtShortDate(p.course_started_on)}` : 'Done'}{p.course_provider ? ` · ${p.course_provider}` : ''}</span>
          : <span>Your state requires a pre-licensing course before the exam. Your upline can tell you which one the team uses.</span>;
      case 'courseDone':
        return st.done.courseDone
          ? <span>{p.course_completed_on ? `Finished ${fmtShortDate(p.course_completed_on)}` : 'Done'}</span>
          : <span>Keep your course certificate: you'll need it to book the exam.</span>;
      case 'examBooked':
        return p.exam_on && !st.done.examPassed
          ? <span><strong>Exam {fmtShortDate(p.exam_on)}</strong> · {examWhen(p.exam_on)}</span>
          : st.done.examBooked ? <span>{p.exam_on ? `Booked for ${fmtShortDate(p.exam_on)}` : 'Done'}</span>
          : <span>Book it with your state's testing provider, then add the date here.</span>;
      case 'examPassed':
        return st.done.examPassed
          ? <span>{p.exam_passed_on ? `Passed ${fmtShortDate(p.exam_passed_on)} 🎉` : 'Done'}{p.exam_attempts ? ` · after ${p.exam_attempts + 1} attempts` : ''}</span>
          : p.exam_attempts > 0 ? <span>Attempt {p.exam_attempts + 1}. Lots of people pass on a retake: book your next date above.</span>
          : <span>Mark it here as soon as you get your result.</span>;
      case 'npn':
        return st.done.npn ? <span>On file</span> : <span>Your state sends this once your license is issued. Add it in the form below.</span>;
      case 'aml':
        if (p.aml_completed_on) {
          return aml.state === 'ok'
            ? <span>Passed {fmtYear(p.aml_completed_on)}. Most carriers want it retaken every 2 years, so by {fmtYear(aml.until)}.</span>
            : <span><strong>Time to retake it.</strong> You passed it {fmtYear(p.aml_completed_on)}, and most carriers want it every 2 years ({aml.state === 'expired' ? 'it ran out' : 'it runs out'} {fmtYear(aml.until)}). Add the new date when you pass.</span>;
        }
        if (st.done.aml) return <span>Done. Add the date you passed it so the contracting team can keep track.</span>;
        return <span>Carriers need it before they'll appoint you. It's free with SuranceBay: open SureLC with your team's link and set up your profile, then take the AML course. Your certificate goes into SureLC by itself; add the date you pass here.{noLink}</span>;
      case 'insuracloud':
        return st.done.insuracloud
          ? <span>{p.contracting_sent_on ? `Sent ${fmtShortDate(p.contracting_sent_on)}` : 'Done'}</span>
          : <span>Once you have your NPN, your manager sends you a link to set up your contracting. Tell them when your NPN is in.</span>;
      case 'profileSubmitted':
        return st.done.profileSubmitted
          ? <span>{p.profile_submitted_on ? `Submitted ${fmtShortDate(p.profile_submitted_on)}` : 'Done'}</span>
          : st.ownContracting ? <span>Finish your contracting profile in SureLC (with your team's link, so you're under the right agency) and submit it. Then tap below.{noLink}</span>
          : <span>Open the contracting link, fill in your profile and submit it.</span>;
      case 'appointed':
        if (st.carriers) return <CarrierChecklist carriers={st.carriers} userId={user && user.id} />;
        return st.done.appointed ? <span>On file</span>
          : numberDue ? <span>Usually arrives within {WRITING_NUMBER_BUSINESS_DAYS} business days of your profile, so by <strong>{fmtShortDate(numberDue)}</strong>. Add it below when it comes.</span>
          : <span>Arrives within {WRITING_NUMBER_BUSINESS_DAYS} business days of submitting your contracting profile. Add it below.</span>;
      default: return null;
    }
  }
  function action(step, isNext) {
    const k = step.key;
    if (inApp && (k === 'insuracloud' || k === 'profileSubmitted')) return contractingAction(k, isNext);
    // The AML course: the two SuranceBay links and the date they passed (again
    // when it's due, or to add the date when it was done some other way).
    if (k === 'aml' && ((!st.done.aml && isNext) || (st.done.aml && (!p.aml_completed_on || aml.state !== 'ok')))) {
      return (
        <div className="tr-lic-inline tr-lic-aml">
          {sureLcButton()}
          <a className="tr-btn tr-btn-ghost tr-btn-sm" href={AML_COURSE_URL} target="_blank" rel="noopener noreferrer">Take the AML course</a>
          <input type="date" value={amlDate} max={today} onChange={e => setAmlDate(e.target.value)} aria-label="Date you passed the AML course" />
          <button type="button" className="tr-btn tr-btn-brass tr-btn-sm" disabled={!amlDate || amlDate > today || busy === k} onClick={() => save(k, { aml_completed_on: amlDate })}>I passed</button>
        </div>
      );
    }
    if (st.done[k]) {
      // Only the latest finished step can be undone (to fix a mis-tap).
      if (derived(k) || k === 'npn' || k === 'appointed' || st.steps.indexOf(step) !== st.nextIndex - 1) return null;
      const undo = {
        course: { course_started_on: null },
        courseDone: { course_completed_on: null },
        examBooked: { exam_on: null },
        examPassed: { exam_passed_on: null },
        aml: { aml_completed_on: null },
        insuracloud: { contracting_sent_on: null },
        profileSubmitted: { profile_submitted_on: null },
      }[k];
      return <button type="button" className="tr-link-btn" disabled={busy === k} onClick={() => { if (k === 'examBooked') setExamDate(''); save(k, undo); }}>Undo</button>;
    }
    if (!isNext && k !== 'examBooked') return null;
    switch (k) {
      case 'course':
        return (
          <div className="tr-lic-inline">
            <input value={provider} onChange={e => setProvider(e.target.value)} placeholder="Course provider (optional)" aria-label="Course provider" maxLength={80} />
            <button type="button" className="tr-btn tr-btn-brass tr-btn-sm" disabled={busy === k} onClick={() => save(k, { course_provider: provider.trim() || null, course_started_on: today })}>I've started</button>
          </div>
        );
      case 'courseDone':
        return <button type="button" className="tr-btn tr-btn-brass tr-btn-sm" disabled={busy === k} onClick={() => save(k, { course_completed_on: today, course_started_on: p.course_started_on || today })}>Mark finished</button>;
      case 'examBooked':
        if (!isNext && !(p.exam_attempts > 0 && !p.exam_on)) return null;
        return (
          <div className="tr-lic-inline">
            <input type="date" value={examDate} min={today} onChange={e => setExamDate(e.target.value)} aria-label="Exam date" />
            <button type="button" className="tr-btn tr-btn-brass tr-btn-sm" disabled={!examDate || busy === k} onClick={() => save(k, { exam_on: examDate })}>Save date</button>
          </div>
        );
      case 'examPassed':
        return (
          <div className="tr-lic-inline">
            <button type="button" className="tr-btn tr-btn-brass tr-btn-sm" disabled={busy === k} onClick={() => save(k, { exam_passed_on: today })}>I passed!</button>
            <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" disabled={busy === k} onClick={() => { setExamDate(''); save(k, { exam_attempts: (p.exam_attempts || 0) + 1, exam_on: null }); }}>Didn't pass this time</button>
          </div>
        );
      case 'insuracloud':
        return <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" disabled={busy === k} onClick={() => save(k, { contracting_sent_on: today })}>I got the link</button>;
      case 'profileSubmitted':
        return (
          <div className="tr-lic-inline">
            {st.ownContracting ? sureLcButton() : null}
            <button type="button" className="tr-btn tr-btn-brass tr-btn-sm" disabled={busy === k} onClick={() => save(k, { profile_submitted_on: today, contracting_sent_on: p.contracting_sent_on || today })}>I submitted it</button>
          </div>
        );
      case 'npn':
        return <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={scrollToNumbers}>Add it below</button>;
      case 'appointed':
        return <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={scrollToNumbers}>{st.carriers ? 'Add them below' : 'Add it below'}</button>;
      default: return null;
    }
  }

  return (
    <>
    <div className="tr-card tr-lic-card">
      <div className="tr-row-head" style={{ marginBottom: 4 }}>
        <h3 className="tr-h3" style={{ margin: 0 }}>Your path to licensed</h3>
        <span className={`tr-lic-count ${st.licensed ? 'tr-lic-count-done' : ''}`}>{st.doneCount} of {st.total}</span>
      </div>
      <div className="tr-lic-bar" aria-hidden="true"><div style={{ width: `${(st.doneCount / st.total) * 100}%` }} /></div>
      <p className="tr-subtitle" style={{ margin: '8px 0 12px' }}>
        {st.licensed
          ? <>You're licensed and appointed.{profile.licensed_at && user.createdAt ? ` It took ${daysBetween(user.createdAt, profile.licensed_at)} days from joining.` : ''} Promotion's next: see Promotion Guidelines.</>
          : <>{joinedDays ? `Day ${joinedDays} since you joined. ` : ''}Next: <strong>{lowerFirst(st.next.title)}</strong>. Your upline can see this, so they know when to help.</>}
      </p>
      <label className="tr-field tr-lic-state">
        <span>Your resident state</span>
        <select value={p.resident_state || ''} disabled={busy === 'state'} onChange={e => save('state', { resident_state: e.target.value || null })}>
          <option value="">Choose your state</option>
          {US_STATES.map(x => <option key={x} value={x}>{x}</option>)}
        </select>
      </label>
      <ol className="tr-lic-steps">
        {st.steps.map((step, i) => {
          const done = st.done[step.key];
          const isNext = !done && i === st.nextIndex;
          return (
            <li key={step.key} className={`tr-lic-step ${done ? 'tr-lic-done' : isNext ? 'tr-lic-next' : 'tr-lic-later'}`}>
              <span className="tr-lic-dot" aria-hidden="true">{done ? <Check size={13} strokeWidth={3} /> : i + 1}</span>
              <div className="tr-lic-main">
                <div className="tr-lic-title">{step.title}{done ? <span className="tr-sr-only"> (done)</span> : null}</div>
                <div className="tr-lic-detail">{detail(step)}</div>
                {action(step, isNext)}
              </div>
            </li>
          );
        })}
      </ol>
      {error && <div className="tr-error" style={{ marginTop: 8 }}>{error}</div>}
    </div>
    {inApp ? <AgreementHistory agreements={ct.agreements} /> : null}
    {sheet === 'agreement' ? <AgreementSheet name={user.displayName} onClose={() => { setSheet(null); reloadCt(); loadProgress(); }} /> : null}
    {sheet === 'form' ? <ContractingFormSheet user={user} settings={ct.settings} onClose={() => setSheet(null)} onSent={() => { setSheet(null); reloadCt(); loadProgress(); }} /> : null}
    </>
  );
}

// Contracting through a corporation (solar systems with their own carriers,
// like Fides): its name and EIN, for the contracting team, who can also add
// or fix them on the Contracting desk.
function BusinessCard({ userId }) {
  const [saved, setSaved] = useState(null);
  const [corp, setCorp] = useState('');
  const [ein, setEin] = useState('');
  const [editing, setEditing] = useState(false);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { fetchMyBusiness(userId).then(b => { setSaved(b); setCorp(b.corp_name || ''); setEin(b.ein || ''); }); }, [userId]);
  if (!saved) return null;
  const has = !!(saved.corp_name || saved.ein);
  async function save() {
    setBusy(true); setError('');
    const res = await saveMyBusiness({ corp_name: corp, ein });
    setBusy(false);
    if (!res.ok) { setError(res.error); return; }
    const b = { corp_name: res.business.corp_name || null, ein: res.business.ein || null };
    setSaved(b); setCorp(b.corp_name || ''); setEin(b.ein || ''); setEditing(false); setShow(false);
  }
  function cancel() { setCorp(saved.corp_name || ''); setEin(saved.ein || ''); setError(''); setEditing(false); }
  return (
    <div className="tr-card tr-business" style={{ marginTop: 14 }}>
      <div className="tr-row-head" style={{ marginBottom: 8 }}>
        <h3 className="tr-h3" style={{ margin: 0 }}>Your corporation <small className="tr-business-opt">optional</small></h3>
      </div>
      <p className="tr-note" style={{ marginTop: 0 }}>Contracting through a corporation or LLC? Add its name and EIN so the contracting team sets up your carriers under it.</p>
      {editing ? (
        <>
          <div className="tr-form-grid">
            <label className="tr-field">
              <span>Corporation name</span>
              <input value={corp} onChange={e => setCorp(e.target.value)} placeholder="e.g. Rivera Insurance Agency LLC" maxLength={120} autoComplete="organization" />
            </label>
            <label className="tr-field">
              <span>EIN</span>
              <input value={ein} onChange={e => setEin(formatEin(e.target.value))} placeholder="12-3456789" inputMode="numeric" autoComplete="off" />
            </label>
          </div>
          {error ? <div className="tr-error">{error}</div> : null}
          <div className="tr-form-actions">
            <button type="button" className="tr-btn tr-btn-ghost" onClick={cancel}>Cancel</button>
            <button type="button" className="tr-btn tr-btn-brass" onClick={save} disabled={busy || (corp.trim() === (saved.corp_name || '') && ein === (saved.ein || ''))}>{busy ? 'Saving…' : 'Save'}</button>
          </div>
        </>
      ) : has ? (
        <>
          <div className="tr-form-grid">
            <div className="tr-field"><span>Corporation name</span><div className="tr-locked-value">{saved.corp_name || '—'}</div></div>
            <div className="tr-field"><span>EIN</span>
              <div className="tr-locked-value tr-business-ein">{saved.ein ? (show ? saved.ein : maskEin(saved.ein)) : '—'}
                {saved.ein ? <button type="button" className="tr-icon-btn" onClick={() => setShow(v => !v)} aria-label={show ? 'Hide my EIN' : 'Show my EIN'}>{show ? <EyeOff size={14} /> : <Eye size={14} />}</button> : null}
              </div>
            </div>
          </div>
          <div className="tr-form-actions">
            <button type="button" className="tr-btn tr-btn-ghost" onClick={() => setEditing(true)}><Pencil size={14} /> Edit</button>
          </div>
        </>
      ) : (
        <div className="tr-form-actions" style={{ justifyContent: 'flex-start' }}>
          <button type="button" className="tr-btn tr-btn-ghost" onClick={() => setEditing(true)}>Add my corporation</button>
        </div>
      )}
    </div>
  );
}

export function LicensingBody({ user }) {
  // A solar system with its own carriers (Elite Financial Services) gets a
  // writing number from each instead of the F&G one.
  const carriers = carriersFor(null);
  const [saved, setSaved] = useState({ npn: '', fg: '', carriers: {}, licensedAt: null });
  const [npn, setNpn] = useState('');
  const [fgNumber, setFgNumber] = useState('');
  const [carrierNums, setCarrierNums] = useState({});
  const [editing, setEditing] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const savedProfile = { id: user.id, npn: saved.npn, fg_writing_number: saved.fg, carrier_writing_numbers: saved.carriers, licensed_at: saved.licensedAt };
  // Locked once everything's in: their NPN and every writing number.
  const complete = v => !!(v.npn && (carriers ? carriers.every(c => v.carriers[c]) : v.fg));

  useEffect(() => {
    const load = () => fetchMyLicensing(user.id).then(data => {
      const next = { npn: data.npn || '', fg: data.fg_writing_number || '', carriers: carrierNumbersOf(data), licensedAt: data.licensed_at || null };
      setSaved(next);
      setNpn(next.npn); setFgNumber(next.fg); setCarrierNums(next.carriers);
      setEditing(!complete(next)); // only start locked if everything's in
      setLoaded(true);
    });
    load();
    // Numbers can also be changed from Your account (tap your name).
    window.addEventListener('paceledger:profile-changed', load);
    return () => window.removeEventListener('paceledger:profile-changed', load);
  }, [user.id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function save() {
    setSaving(true); setError('');
    const res = await saveLicensing(user.id, npn, fgNumber, carriers ? carrierNums : undefined);
    setSaving(false);
    if (!res.ok) { setError(res.error || 'Could not save. Try again.'); return; }
    const next = { npn: npn.trim(), fg: fgNumber.trim(), carriers: carriers ? carrierNumbersOf({ carrier_writing_numbers: carrierNums }) : saved.carriers, licensedAt: saved.licensedAt };
    if (!next.licensedAt && isLicensed({ npn: next.npn, fg_writing_number: next.fg, carrier_writing_numbers: next.carriers })) next.licensedAt = new Date().toISOString();
    setSaved(next);
    setEditing(!complete(next)); // lock once everything's saved
    window.dispatchEvent(new Event('paceledger:onboarding-changed'));
  }
  function cancelEdit() {
    setNpn(saved.npn); setFgNumber(saved.fg); setCarrierNums(saved.carriers);
    setError('');
    setEditing(!complete(saved));
  }
  function startEdit() {
    setError('');
    setEditing(true);
  }

  // Based on what's actually saved, not whatever's currently typed —
  // the badge shouldn't flip on before Save locks it in.
  const licensed = isLicensed(savedProfile);
  const typedLicensed = isLicensed({ npn, fg_writing_number: fgNumber, carrier_writing_numbers: carrierNums });
  const numberFields = carriers
    ? carriers.map(c => (
      <label key={c} className="tr-field">
        <span>{c} writing number</span>
        <input value={carrierNums[c] || ''} onChange={e => setCarrierNums(prev => ({ ...prev, [c]: e.target.value }))} placeholder="Add it when it arrives" maxLength={40} autoComplete="off" />
      </label>
    ))
    : [(
      <label key="fg" className="tr-field">
        <span>Fidelity &amp; Guaranty (F&amp;G) Writing Number</span>
        <input value={fgNumber} onChange={e => setFgNumber(e.target.value)} placeholder="Your F&G writing number" />
      </label>
    )];
  const lockedFields = carriers
    ? carriers.map(c => (
      <div key={c} className="tr-field">
        <span>{c} writing number</span>
        <div className="tr-locked-value">{saved.carriers[c]}</div>
      </div>
    ))
    : [(
      <div key="fg" className="tr-field">
        <span>Fidelity &amp; Guaranty (F&amp;G) Writing Number</span>
        <div className="tr-locked-value">{saved.fg}</div>
      </div>
    )];

  return (
    <>
      <PageHead title="Licensing" sub="You can start right away, even before you're licensed. Track each step here, and add your numbers once you have them." />
      {loaded && <LicensingTracker user={user} profile={savedProfile} />}
      {!loaded ? <SkeletonCards count={1} /> : (
        <div className="tr-card" id="tr-license-numbers" style={{ marginTop: 14 }}>
          <div className="tr-row-head" style={{ marginBottom: 14 }}>
            <h3 className="tr-h3" style={{ margin: 0 }}>Your license and writing numbers</h3>
            {licensed && <span className="tr-type-badge tr-type-badge-both">✓ Licensed</span>}
          </div>
          {editing ? (
            <>
              <div className="tr-form-grid">
                <label className="tr-field">
                  <span>National Producer Number (NPN)</span>
                  <input value={npn} onChange={e => setNpn(e.target.value)} placeholder="e.g. 1234567" />
                </label>
                {numberFields}
              </div>
              {!typedLicensed && (
                <p className="tr-note" style={{ marginTop: 4 }}>{carriers
                  ? 'Your NPN and at least one writing number count you as licensed. Add the rest as they arrive.'
                  : 'Both fields need to be filled in to count as licensed.'}</p>
              )}
              {error && <div className="tr-error">{error}</div>}
              <div className="tr-form-actions">
                {complete(saved) && (
                  <button type="button" className="tr-btn tr-btn-ghost" onClick={cancelEdit}>Cancel</button>
                )}
                <button type="button" className="tr-btn tr-btn-brass" onClick={save} disabled={saving}>
                  {saving ? 'Saving…' : 'Save'}
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="tr-form-grid">
                <div className="tr-field">
                  <span>National Producer Number (NPN)</span>
                  <div className="tr-locked-value">{saved.npn}</div>
                </div>
                {lockedFields}
              </div>
              <div className="tr-form-actions">
                <button type="button" className="tr-btn tr-btn-ghost" onClick={startEdit}><Pencil size={14} /> Edit</button>
              </div>
            </>
          )}
        </div>
      )}
      {loaded && carriers ? <BusinessCard userId={user.id} /> : null}
    </>
  );
}

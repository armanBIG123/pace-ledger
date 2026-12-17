// Growth: everything about moving up, in one tab. My path (where you are and
// the next level), Commissions (real pay from the commission system), Paycheck & plan (this month's paycheck and the Business
// Plan behind the goal), Licensing, Incentives and the full promotion guide.
// (Resources has its own tab, on computers and on the phone's bottom bar.)
import { useEffect, useState } from 'react';
import { fetchAppointmentsImOn, fetchMyAppointments } from '../data/appointments.js';
import { fetchBusinessPlan, rowToBusinessPlanFields } from '../businessPlan.js';
import { PageHead, SkelBlock } from '../components/ui.jsx';
import { PaycheckCard } from '../components/paycheck.jsx';
import { IncentivesBody, LicensingBody, MyProgressCard, TierLadder } from './Milestones.jsx';
import { BusinessPlanBody } from './BusinessPlan.jsx';
import { CommissionsBody } from './Commissions.jsx';
import { hierarchyTierLabel, HIERARCHY_TIERS } from '../hierarchy.js';
import { BadgeShelf } from '../components/badges.jsx';
import { GuideBody } from './GrowthGuide.jsx';

export const GROWTH_VIEWS = [
  { key: 'path', label: 'My path' },
  { key: 'pay', label: 'Commissions' },
  { key: 'plan', label: 'Paycheck & plan' },
  { key: 'licensing', label: 'Licensing' },
  { key: 'incentives', label: 'Incentives' },
  { key: 'guide', label: 'Promotion guide' },
];
// Solar systems whose groups set their own (Fides): just their promotion
// guidelines and comp schedule.
export const GROUP_GROWTH_VIEWS = [
  { key: 'guide', label: 'Promotion guidelines' },
  { key: 'comp', label: 'Comp schedule' },
];

// This month's paycheck, from your own sales and your Business Plan goal.
function Paycheck({ user, onPlan }) {
  const [data, setData] = useState(null);
  useEffect(() => {
    let alive = true;
    // Yours, plus sales split with you on ones you presented.
    Promise.all([fetchMyAppointments(user.id), fetchBusinessPlan(user.id), fetchAppointmentsImOn(user.id).catch(() => [])]).then(([mine, row, on]) => {
      const appointments = [...mine, ...on.filter(a => a.splitUserId === user.id)];
      if (alive) setData({ appointments, plan: row && !row.loadError ? rowToBusinessPlanFields(row) : null });
    });
    return () => { alive = false; };
  }, [user.id]);
  if (!data) return <SkelBlock w="100%" h="180px" />;
  return <PaycheckCard user={user} appointments={data.appointments} plan={data.plan} onNavigate={onPlan} />;
}

export function GrowthBody({ user, view, onView }) {
  const groups = !!(user.tools && user.tools.guides);
  const views = groups ? GROUP_GROWTH_VIEWS : GROWTH_VIEWS;
  const current = views.some(v => v.key === view) ? view : views[0].key;
  const tier = HIERARCHY_TIERS.find(t => t.key === user.hierarchyTier);
  return (
    <div className="tr-growth">
      <PageHead title="Growth" sub={groups ? "Your group's promotion guidelines and what each level pays." : "Where you are, where you're going, what it pays, and the plan to get there."} />
      <div className="tr-flat">
        <div className="tr-appts-shell">
          <nav className="tr-appts-sidebar" aria-label="Growth">
            {views.map(v => (
              <button key={v.key} type="button" className={`tr-sidebar-item tr-sidebar-item-week ${current === v.key ? 'tr-sidebar-item-active' : ''}`}
                aria-current={current === v.key ? 'page' : undefined} onClick={() => onView(v.key)}>
                <span>{v.label}</span>
              </button>
            ))}
          </nav>
          <div className="tr-appts-main">
            {current === 'path' && (
              <>
                <MyProgressCard user={user} />
                <BadgeShelf user={user} />
                <Paycheck user={user} onPlan={() => onView('plan')} />
              </>
            )}
            {current === 'plan' && (
              <>
                <Paycheck user={user} onPlan={() => onView('plan')} />
                <BusinessPlanBody user={user} />
              </>
            )}
            {current === 'pay' && <CommissionsBody user={user} />}
            {current === 'licensing' && <LicensingBody user={user} />}
            {current === 'incentives' && <IncentivesBody />}
            {groups && (current === 'guide' || current === 'comp') && <GuideBody user={user} part={current} />}
            {!groups && current === 'guide' && (
              <>
                <PageHead title="Promotion guide" sub={tier ? `Your level: ${hierarchyTierLabel(user.hierarchyTier)} · ${tier.commission}% commission` : "Your level hasn't been set yet. Ask a super admin to set it in Manage Team."} />
                <TierLadder currentTierKey={user.hierarchyTier} />
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

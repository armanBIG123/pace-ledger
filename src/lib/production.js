// Team → Track Production → Agency book: a leader's whole downline over a
// stretch of time. Submitted vs. issued premium, by agent and by carrier,
// placement rate, what's still waiting, who has gone quiet, and policies
// written with a carrier the agent has no writing number for (a "can-sell"
// check, like SureLC's). Pure functions; the screen is
// screens/team/AgencyBook.jsx.
import { creditRows } from './credit.js';
import { isPolicyClosed } from './policies.js';

export const QUIET_DAYS = 14;
export const PERIODS = [
  { key: 'month', label: 'This month' },
  { key: 'last', label: 'Last month' },
  { key: 'quarter', label: 'Last 90 days' },
  { key: 'ytd', label: 'Year to date' },
  { key: 'year', label: 'Last 12 months' },
];
const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
// { from, to } 'YYYY-MM-DD', both included.
export function periodRange(key, now = Date.now()) {
  const n = new Date(now);
  const today = ymd(n);
  if (key === 'last') return { from: ymd(new Date(n.getFullYear(), n.getMonth() - 1, 1)), to: ymd(new Date(n.getFullYear(), n.getMonth(), 0)) };
  if (key === 'quarter') return { from: ymd(new Date(n.getTime() - 89 * 864e5)), to: today };
  if (key === 'ytd') return { from: `${n.getFullYear()}-01-01`, to: today };
  if (key === 'year') return { from: ymd(new Date(n.getFullYear() - 1, n.getMonth(), n.getDate() + 1)), to: today };
  return { from: ymd(new Date(n.getFullYear(), n.getMonth(), 1)), to: today };
}

// isIssued(a): data/appointments.js isPolicyIssued (passed in, so this
// file needs no data layer).
const premiumOf = a => (Number(a.targetPremium) > 0 ? Number(a.targetPremium) : 0);
function bucket() { return { submitted: 0, submittedAp: 0, issued: 0, issuedAp: 0, pending: 0, pendingAp: 0, closed: 0, closedAp: 0 }; }
function add(b, a, isIssued) {
  const ap = premiumOf(a);
  b.submitted++; b.submittedAp += ap;
  if (isPolicyClosed(a)) { b.closed++; b.closedAp += ap; } else if (isIssued(a)) { b.issued++; b.issuedAp += ap; } else { b.pending++; b.pendingAp += ap; }
}
// Of the policies the carrier has decided (issued, or declined / withdrawn
// / lapsed / charged back), how many were issued. null until any are.
const placement = b => (b.issued + b.closed ? b.issued / (b.issued + b.closed) : null);

// policies: sold appointments you can see. members: your downline (with
// carrier_writing_numbers); you can be in it too. carriers: your solar
// system's writing carriers (the can-sell check only looks at those).
export function agencyBook({ policies = [], members = [], from, to, isIssued, carriers = [], now = Date.now() }) {
  const ids = new Set(members.map(m => m.id));
  const rows = creditRows(policies).filter(a => ids.has(a.userId));
  const inRange = rows.filter(a => a.appointmentDate >= from && a.appointmentDate <= to);
  const total = bucket();
  const byAgent = new Map(members.map(m => [m.id, { id: m.id, name: m.display_name || '', ...bucket(), lastSale: '' }]));
  const byCarrier = new Map();
  inRange.forEach(a => {
    add(total, a, isIssued);
    add(byAgent.get(a.userId), a, isIssued);
    const c = a.carrier || 'No carrier entered';
    if (!byCarrier.has(c)) byCarrier.set(c, { carrier: c, ...bucket() });
    add(byCarrier.get(c), a, isIssued);
  });
  // Last sale, whenever it was (for "gone quiet").
  rows.forEach(a => { const r = byAgent.get(a.userId); if (r && a.appointmentDate > r.lastSale) r.lastSale = a.appointmentDate; });
  const today = new Date(now); today.setHours(12, 0, 0, 0);
  const daysSince = d => (d ? Math.round((today - new Date(`${d}T12:00:00`)) / 864e5) : null);
  const agents = [...byAgent.values()].map(r => {
    const quietFor = daysSince(r.lastSale);
    return { ...r, placement: placement(r), quietFor, quiet: quietFor == null || quietFor >= QUIET_DAYS };
  }).sort((a, b) => b.submittedAp - a.submittedAp || b.submitted - a.submitted || a.name.localeCompare(b.name));
  const byCarrierList = [...byCarrier.values()].map(r => ({ ...r, placement: placement(r) }))
    .sort((a, b) => b.submittedAp - a.submittedAp || a.carrier.localeCompare(b.carrier));
  // Written with one of the solar system's carriers, but the agent has no
  // writing number for it.
  const known = new Set(carriers);
  const numbers = new Map(members.map(m => [m.id, m.carrier_writing_numbers || {}]));
  const canSell = inRange.filter(a => !a.splitCopy && a.carrier && known.has(a.carrier) && !isPolicyClosed(a)
    && !String((numbers.get(a.userId) || {})[a.carrier] || '').trim())
    .map(a => ({ id: a.id, agentId: a.userId, agent: (byAgent.get(a.userId) || {}).name || '', carrier: a.carrier, client: a.client, date: a.appointmentDate }));
  return {
    total: { ...total, placement: placement(total) },
    agents, carriers: byCarrierList, canSell,
    quiet: agents.filter(r => r.quiet),
  };
}

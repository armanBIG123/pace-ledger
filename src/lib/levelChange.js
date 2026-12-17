// Commission level changes (supabase/migrations/20261220170000_contract_dates_level_changes.sql):
// some carriers only change an agent's level once they've been contracted
// for a number of months (6 unless the contracting desk sets another).

export const DEFAULT_MONTHS = 6;
export const LEVEL_STATUS = {
  requested: 'Requested',
  submitted: 'Sent to carrier',
  approved: 'Approved',
  declined: 'Declined',
  withdrawn: 'Withdrawn',
};
export const OPEN_LEVEL_STATUSES = ['requested', 'submitted'];

const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const atNoon = s => new Date(`${String(s).slice(0, 10)}T12:00:00`);

// "2026-08-31" + 6 months → "2027-02-28" (the month's last day when it's
// shorter, the way the database adds months).
export function addMonths(dateStr, months) {
  const d = atNoon(dateStr);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + months);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0, 12).getDate();
  d.setDate(Math.min(day, last));
  return ymd(d);
}

// Can the agent have a level change with this carrier on a day (today unless
// given)? { state: 'unknown' } with no contracted date; otherwise
// { state: 'eligible' | 'wait', from: 'YYYY-MM-DD', daysLeft, months }.
export function levelChangeEligibility(contractedOn, months = DEFAULT_MONTHS, on = null) {
  const m = Number.isInteger(months) ? months : DEFAULT_MONTHS;
  if (!contractedOn) return { state: 'unknown', from: null, daysLeft: null, months: m };
  const from = addMonths(contractedOn, m);
  const day = on ? atNoon(on) : atNoon(ymd(new Date()));
  const daysLeft = Math.max(0, Math.round((atNoon(from).getTime() - day.getTime()) / 864e5));
  return { state: daysLeft > 0 ? 'wait' : 'eligible', from, daysLeft, months: m };
}

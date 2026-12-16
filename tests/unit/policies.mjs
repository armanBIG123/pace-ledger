// Book of business: policy statuses, birthdays and anniversaries, and what
// the details forms save (lib/policies.js), plus how a closed policy shows
// on Clients (lib/clients.js).
import { ageOn, cleanClientDetails, cleanPolicyDetails, isPolicyClosed, nextYearly, policySummary, upcomingDates } from '../../src/lib/policies.js';
import { isPolicyIssued, isPolicyPending, rowToRecord } from '../../src/data/appointments.js';
import { buildClients, pipelineCounts } from '../../src/lib/clients.js';
let f = 0; const ok = (c, m) => { if (c) console.log('ok', m); else { f++; console.log('FAIL', m); } };
const day = n => { const d = new Date(Date.now() + n * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const yearsAgo = (y, n = 0) => { const d = new Date(Date.now() + n * 864e5); d.setFullYear(d.getFullYear() - y); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

// Statuses.
const sold = extra => ({ officiallySold: true, effectiveDate: '', requirementsCompleted: false, policyStatus: '', ...extra });
ok(!isPolicyIssued(sold()) && isPolicyPending(sold()), 'no status, nothing done: pending');
ok(isPolicyIssued(sold({ effectiveDate: day(-1), requirementsCompleted: true })), 'no status: issued once effective and requirements done (as before)');
ok(isPolicyIssued(sold({ policyStatus: 'issued' })), 'Issued from the carrier: issued');
ok(isPolicyPending(sold({ policyStatus: 'underwriting' })), 'In underwriting: pending');
for (const st of ['declined', 'withdrawn', 'lapsed', 'chargeback']) {
  const p = sold({ policyStatus: st, effectiveDate: day(-30), requirementsCompleted: true });
  ok(isPolicyClosed(p) && !isPolicyIssued(p) && !isPolicyPending(p), `${st}: off the books, neither issued nor pending`);
}

// The database row.
const rec = rowToRecord({ id: 'a', date_set_option: 'monday', carrier: 'AFLAC', product_type: 'final_expense', face_amount: '15000.00', policy_number: 'FE-1', draft_date: '2026-12-20', policy_status: 'approved' });
ok(rec.policyReady && rec.carrier === 'AFLAC' && rec.faceAmount === 15000 && rec.productType === 'final_expense' && rec.policyStatus === 'approved', 'a row with the new columns reads them');
ok(!rowToRecord({ id: 'b', date_set_option: 'monday' }).policyReady, 'before the database update: not ready (the details card stays hidden)');
ok(policySummary(rec, n => `$${n}`) === 'AFLAC · Final expense · $15000 face · #FE-1', 'one line about a policy');

// Forms.
ok(cleanPolicyDetails({ carrier: ' AFLAC ', faceAmount: '$15,000', productType: 'term' }).fields.faceAmount === 15000, 'face amount: $ and commas are fine');
ok(!cleanPolicyDetails({ faceAmount: 'lots' }).ok, 'face amount: not a number is refused');
ok(!cleanPolicyDetails({ policyStatus: 'sold' }).ok, 'an unknown status is refused');
ok(cleanPolicyDetails({}).fields.carrier === null, 'blanks save as empty');
ok(cleanClientDetails({ state: 'tx', dateOfBirth: '1960-04-02' }).fields.state === 'TX', 'state is upper-cased');
ok(!cleanClientDetails({ dateOfBirth: day(3) }).ok, 'a date of birth in the future is refused');
ok(!cleanClientDetails({ state: 'Texas' }).ok, 'a state must be two letters');

// Ages and yearly dates.
ok(ageOn(yearsAgo(70)) === 70 && ageOn(yearsAgo(70, 1)) === 69, 'age turns on the birthday');
ok(nextYearly(yearsAgo(70)).inDays === 0 && nextYearly(yearsAgo(70)).years === 70, 'a birthday today is in 0 days');
ok(nextYearly(yearsAgo(70, -1)).inDays >= 364, 'yesterday’s birthday comes round next year');
const leap = nextYearly('2024-02-29', new Date('2027-02-01T12:00:00').getTime());
ok(leap.on === '2027-02-28', 'Feb 29 falls on Feb 28 in other years');

// Birthdays and anniversaries on Clients.
const ME = 'me';
const prospects = [
  { id: 'p1', userId: ME, firstName: 'Ruth', lastName: 'Ames', createdAt: day(-400), dateOfBirth: yearsAgo(72, 5) },
  { id: 'p2', userId: ME, firstName: 'Carl', lastName: 'Ng', createdAt: day(-400), dateOfBirth: yearsAgo(60, 90) },
  { id: 'p3', userId: ME, firstName: 'Ida', lastName: 'Park', createdAt: day(-400) },
  { id: 'p4', userId: ME, firstName: 'Lou', lastName: 'Diaz', createdAt: day(-90) },
];
const a = (id, pid, name, extra) => ({ id, userId: ME, prospectId: pid, client: name, appointmentDate: day(-380), appointmentTime: '18:00', durationMinutes: 60, presenter: '', createdAt: day(-385),
  followUpCompletedAt: new Date(Date.now() - 379 * 864e5).toISOString(), outcome: 'went_well', status: 'completed', officiallySold: true, targetPremium: 900, ...extra });
const appointments = [
  a('x1', 'p3', 'Ida Park', { effectiveDate: yearsAgo(1, 3), requirementsCompleted: true, carrier: 'CICA', productType: 'final_expense' }),
  a('x2', 'p4', 'Lou Diaz', { appointmentDate: day(-60), effectiveDate: '', policyStatus: 'declined' }),
];
const clients = buildClients({ prospects, appointments, userId: ME });
const dates = upcomingDates(clients);
ok(dates.length === 2, 'two dates in the next 30 days (Carl’s birthday is too far off)');
ok(dates[0].kind === 'anniversary' && dates[0].name === 'Ida Park' && /1 year · CICA Final expense/.test(dates[0].detail), 'Ida’s first policy anniversary, soonest first');
ok(dates[1].kind === 'birthday' && dates[1].name === 'Ruth Ames' && dates[1].detail === 'turns 72', 'Ruth turns 72');
const lou = clients.find(c => c.name === 'Lou Diaz');
ok(lou.stage !== 'pending' && lou.policies[0].closed, 'a declined policy isn’t waiting on the carrier');
ok(pipelineCounts(clients).pending.n === 0, 'and isn’t counted in Waiting on carrier');
ok(lou.timeline.some(t => /sold · declined/.test(t.title)), 'the timeline says it was declined');

if (f) { console.log(`${f} FAILED`); process.exit(1); }

// Track Production → Agency book (lib/production.js).
import { agencyBook, periodRange } from '../../src/lib/production.js';
let f = 0; const ok = (c, m) => { if (c) console.log('ok', m); else { f++; console.log('FAIL', m); } };
const NOW = new Date('2026-12-16T15:00:00').getTime();
const isIssued = a => a.policyStatus === 'issued' || (a.requirementsCompleted && a.effectiveDate && a.effectiveDate <= '2026-12-16');
const members = [
  { id: 'pat', display_name: 'Pat Quinn', carrier_writing_numbers: { AFLAC: 'AF-1' } },
  { id: 'riley', display_name: 'Riley Park', carrier_writing_numbers: {} },
  { id: 'sam', display_name: 'Sam Ortiz' },
];
let n = 0;
const P = (userId, date, prem, extra = {}) => ({ id: `a${++n}`, userId, appointmentDate: date, targetPremium: prem, officiallySold: true, client: `Client ${n}`, carrier: 'AFLAC', policyStatus: '', ...extra });
const policies = [
  P('pat', '2026-12-02', 1200, { policyStatus: 'issued' }),
  P('pat', '2026-12-09', 800),
  P('pat', '2026-12-10', 600, { carrier: 'CICA', policyStatus: 'declined' }),
  P('riley', '2026-12-12', 900, { carrier: 'CICA' }),
  P('riley', '2026-11-20', 500, { policyStatus: 'issued' }),
  P('pat', '2026-12-14', 1000, { carrier: 'CICA', splitUserId: 'riley', splitPercent: 50 }),
  P('outsider', '2026-12-05', 9999),
];
const { from, to } = periodRange('month', NOW);
ok(from === '2026-12-01' && to === '2026-12-16', 'this month: Dec 1 to today');
ok(periodRange('last', NOW).from === '2026-11-01' && periodRange('last', NOW).to === '2026-11-30', 'last month');
ok(periodRange('ytd', NOW).from === '2026-01-01', 'year to date');
const b = agencyBook({ policies, members, from, to, isIssued, carriers: ['AFLAC', 'CICA'], now: NOW });
ok(b.total.submitted === 6 && b.total.submittedAp === 4500, `this month: 6 credited rows, $4,500 (outsider and November left out): ${b.total.submitted} ${b.total.submittedAp}`);
ok(b.total.issuedAp === 1200 && b.total.closedAp === 600 && b.total.pendingAp === 2700, 'issued $1,200, declined $600, waiting $2,700');
ok(Math.round(b.total.placement * 100) === 50, 'placement: 1 issued of 2 decided');
const pat = b.agents.find(r => r.id === 'pat'), riley = b.agents.find(r => r.id === 'riley'), sam = b.agents.find(r => r.id === 'sam');
ok(pat.submittedAp === 3100 && pat.submitted === 4, 'Pat: his own plus half the split ($3,100)');
ok(riley.submittedAp === 1400 && riley.lastSale === '2026-12-14', 'Riley: $900 plus half the split; last sale the split');
ok(b.agents[0].id === 'pat', 'most premium first');
ok(sam.quiet && sam.lastSale === '' && !pat.quiet, 'Sam has no sales: quiet; Pat is not');
const cica = b.carriers.find(r => r.carrier === 'CICA');
ok(cica.submittedAp === 2500 && cica.closedAp === 600 && cica.placement === 0, 'by carrier: CICA $2,500, $600 declined');
ok(b.carriers[0].carrier === 'CICA', 'carriers: most premium first');
const cs = b.canSell.map(x => `${x.agent}/${x.carrier}`).sort().join(',');
ok(cs === 'Pat Quinn/CICA,Riley Park/CICA', 'can-sell: CICA written without a writing number (declined one left out, split counted once): ' + cs);
ok(agencyBook({ policies, members, from, to, isIssued, carriers: [], now: NOW }).canSell.length === 0, 'no carrier list: no can-sell check');
if (f) { console.log(`${f} FAILED`); process.exit(1); }

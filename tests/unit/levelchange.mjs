// Commission level changes: when an agent can have one (lib/levelChange.js).
import { addMonths, levelChangeEligibility } from '../../src/lib/levelChange.js';
let f = 0; const ok = (c, m) => { if (c) console.log('ok', m); else { f++; console.log('FAIL', m); } };

ok(addMonths('2026-01-15', 6) === '2026-07-15', '6 months later');
ok(addMonths('2026-08-31', 6) === '2027-02-28', 'a short month: its last day');
ok(addMonths('2027-08-31', 6) === '2028-02-29', 'a leap year');
ok(addMonths('2026-11-30', 12) === '2027-11-30', '12 months');
ok(addMonths('2026-03-10', 0) === '2026-03-10', '0 months: the same day');

ok(levelChangeEligibility(null).state === 'unknown', 'no contracted date: unknown');
let e = levelChangeEligibility('2026-06-17', 6, '2026-12-17');
ok(e.state === 'eligible' && e.from === '2026-12-17' && e.daysLeft === 0, 'exactly 6 months: eligible that day');
e = levelChangeEligibility('2026-07-01', 6, '2026-12-17');
ok(e.state === 'wait' && e.from === '2027-01-01' && e.daysLeft === 15, 'contracted Jul 1: not until Jan 1, 15 days');
e = levelChangeEligibility('2026-07-01', 12, '2026-12-17');
ok(e.state === 'wait' && e.from === '2027-07-01' && e.months === 12, 'a 12-month carrier');
e = levelChangeEligibility('2026-12-01', 0, '2026-12-17');
ok(e.state === 'eligible', 'no wait');
ok(levelChangeEligibility('2026-07-01', undefined, '2026-12-17').months === 6, '6 months unless set');

if (f) process.exit(1);

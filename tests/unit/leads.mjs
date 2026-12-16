// Leads: reading vendors' spreadsheets, who to call next, and what each
// vendor brought in (lib/leads.js).
import { agentReport, callOrder, dealOut, guessColumns, leadAgeDays, parseCsv, rowsToLeads, stateCode, toDate, vendorReport } from '../../src/lib/leads.js';
let f = 0; const ok = (c, m) => { if (c) console.log('ok', m); else { f++; console.log('FAIL', m); } };
const day = n => { const d = new Date(Date.now() + n * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

// CSV.
const csv = 'First Name,Last Name,Phone Number,State,DOB,Age,Lead Date,Beneficiary\r\n"Ruth ""Ruthie""",Ames,(512) 555-0100,Texas,4/2/1954,72,12/14/2026,"Maria, daughter"\r\nIda,Park,1-512-555-0101,tx,1958-07-14,,,\r\n,,,,,,,\r\nLou,Diaz,512.555.0100,FL,,,,\r\n,NoFirst,5125550199,TX,,,,\n';
const rows = parseCsv(csv);
ok(rows.length === 5, 'rows read, blank row dropped: ' + rows.length);
ok(rows[1][0] === 'Ruth "Ruthie"' && rows[1][7] === 'Maria, daughter', 'quotes, doubled quotes and commas inside quotes');
const map = guessColumns(rows[0]);
ok(map.firstName === 0 && map.lastName === 1 && map.phone === 2 && map.state === 3 && map.dob === 4 && map.age === 5 && map.leadDate === 6, 'columns guessed from the header: ' + JSON.stringify(map));
ok(guessColumns(['Full_Name', 'Cell Phone', 'Zip Code', 'E-mail']).fullName === 0 && guessColumns(['Full_Name', 'Cell Phone', 'Zip Code', 'E-mail']).email === 3, 'other vendors’ names for columns');
const { leads, skipped } = rowsToLeads(rows, map, { today: day(0) });
ok(leads.length === 2, 'two leads (a duplicate phone and a row without a first name skipped): ' + leads.length);
ok(skipped.duplicate === 1 && skipped.noName === 1, 'skipped: ' + JSON.stringify(skipped));
ok(leads[0].phone === '(512) 555-0100' && leads[0].state === 'TX' && leads[0].dateOfBirth === '1954-04-02' && leads[0].age === 72 && leads[0].leadDate === '2026-12-14', 'a lead, tidied: ' + JSON.stringify(leads[0]));
ok(/Beneficiary: Maria, daughter/.test(leads[0].extra), 'other columns kept as extra');
ok(leads[1].phone === '(512) 555-0101' && leads[1].leadDate === day(0), 'a leading 1 is dropped; no lead date means today');
ok(rowsToLeads(rows, map, { known: new Set(['5125550100']) }).leads.length === 1, 'a phone already in your leads is skipped');
const full = rowsToLeads([['Name', 'Phone'], ['Gus Van Hale', '5125550000']], guessColumns(['Name', 'Phone'])).leads[0];
ok(full.firstName === 'Gus' && full.lastName === 'Van Hale', 'a full name is split');
ok(stateCode('new york') === 'NY' && stateCode('Nowhere') === '', 'state names and codes');
ok(toDate('02/30/2020') === '' && toDate('7/4/59') === '1959-07-04', 'dates: impossible ones refused, two-digit years');

// Handing out.
const dealt = dealOut([{}, {}, {}, {}, {}], ['a', 'b']);
ok(dealt.map(l => l.ownerId).join('') === 'ababa', 'split evenly, in turn');
ok(dealOut([{}], []).every(l => l.ownerId === null), 'nobody: left to hand out later');

// Who to call next.
const L = (id, extra) => ({ id, status: 'new', attempts: 0, createdAt: new Date().toISOString(), leadDate: day(0), ...extra });
const order = callOrder([
  L('old-new', { leadDate: day(-9) }), L('tried', { status: 'no_answer', attempts: 2 }), L('fresh', {}), L('due', { status: 'callback', callbackAt: new Date(Date.now() - 6e4).toISOString() }),
  L('tried-once', { status: 'no_answer', attempts: 1 }),
]).map(l => l.id);
ok(order.join(',') === 'due,fresh,old-new,tried-once,tried', 'call backs due, then freshest new, then fewest tries: ' + order.join(','));
ok(leadAgeDays(L('x', { leadDate: day(-3) })) === 3, 'lead age in days');

// Vendors.
const vl = [
  { vendor: 'A', cost: 25, status: 'sold', prospectId: 'p1' }, { vendor: 'A', cost: 25, status: 'no_answer' }, { vendor: 'A', cost: 25, status: 'not_interested' }, { vendor: 'A', cost: 25, status: 'new' },
  { vendor: 'B', cost: 10, status: 'appointment', prospectId: 'p2' }, { vendor: '', cost: null, status: 'new' },
];
const pol = [{ prospectId: 'p1', targetPremium: 1200 }, { prospectId: 'p1', targetPremium: 600, policyStatus: 'declined' }, { prospectId: 'p2', targetPremium: 900 }];
const vr = vendorReport(vl, pol);
const a = vr.find(r => r.vendor === 'A');
ok(a.leads === 4 && a.spent === 100 && a.worked === 3 && a.contacted === 2 && a.sold === 1 && a.premium === 1200, 'vendor A: ' + JSON.stringify(a));
ok(a.costPerSale === 100 && a.returnRatio === 12, 'cost per sale $100, $12 of premium per $1');
ok(vr.find(r => r.vendor === 'B').costPerSale === null && vr.find(r => r.vendor === 'B').premium === 900, 'B: no sale yet, but premium from the appointment’s client');
ok(vr[0].vendor === 'A' && vr.some(r => r.vendor === 'No vendor'), 'most spent first; no vendor grouped');
const ar = agentReport([{ ownerId: 'a', status: 'new' }, { ownerId: 'a', status: 'sold' }, { ownerId: '', status: 'new' }]);
ok(ar.find(r => r.ownerId === 'a').untouched === 1 && ar.find(r => r.ownerId === 'a').sold === 1, 'per agent');

// What only the office sees never ends up in a lead's details.
const hid = rowsToLeads([['First', 'Phone', 'Coverage', 'Lead Cost', 'Vendor', 'Source', 'Notes'], ['Ann', '5125550199', '10000', '$28', 'SwitchCX', 'TV', 'From SwitchCX campaign 7']],
  guessColumns(['First', 'Phone', 'Coverage', 'Lead Cost', 'Vendor', 'Source', 'Notes']), { hide: ['SwitchCX'] }).leads[0];
ok(/Coverage: 10000/.test(hid.extra) && !/Cost|28|Vendor|Source|SwitchCX/i.test(hid.extra), 'price, vendor and source columns, and the vendor\'s name, are dropped: ' + JSON.stringify(hid.extra));

if (f) { console.log(`${f} FAILED`); process.exit(1); }

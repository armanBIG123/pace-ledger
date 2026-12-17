// The Contracting desk's Import agents: a contracting sheet (CSV) turned
// into agents for the desk-import function (lib/deskImport.js).
import { parseCsv } from '../../src/lib/leads.js';
import { deskColumns, rowsToDeskAgents } from '../../src/lib/deskImport.js';
let f = 0; const ok = (c, m) => { if (c) console.log('ok', m); else { f++; console.log('FAIL', m); } };
const CARRIERS = ['Newbridge Final Expense', 'Newbridge Term', 'AFLAC', 'CICA'];

const csv = [
  'Name,Email,NPN,Phone,Upline,Corporation,EIN,Submitted,Carrier,Status,Writing number,Level,%',
  'Ann Lee,ANN@x.com,20441544,(704) 920-9196,,Lee LLC,82-3583739,12/8/2026,Newbridge Final Expense,,500419,145,',
  'Ann Lee,ann@x.com,,,,,,,Newbridge Term,Pending,,160,',
  'Bo Ray,bo@x.com,pending,,Ann Lee,,,,AFLAC,requested,,,90%',
  'Cy Dee,,collect,,ELITE,,,,cica,,,110,',
  'Dee Fox,dee@x.com,123,,,,,,Mountain Life,,,,',
  ',nobody@x.com,,,,,,,CICA,,,,',
].join('\n');
const out = rowsToDeskAgents(parseCsv(csv), CARRIERS);
ok(out.agents.length === 4, 'four agents (rows for the same email put together; no-name row dropped): ' + out.agents.length);
const ann = out.agents.find(a => a.name === 'Ann Lee');
ok(ann.email === 'ann@x.com' && ann.npn === '20441544' && ann.corp_name === 'Lee LLC' && ann.ein === '82-3583739' && ann.submitted_on === '2026-12-08', 'Ann: email, NPN, corporation, EIN, submitted date');
ok(ann.carriers.length === 2 && ann.carriers[0].status === 'appointed' && ann.carriers[0].number === '500419' && ann.carriers[0].level === '145', 'a writing number means appointed, with the level');
ok(ann.carriers[1].carrier === 'Newbridge Term' && ann.carriers[1].status === 'pending', 'Pending on her second row');
const bo = out.agents.find(a => a.name === 'Bo Ray');
ok(bo.npn === '' && bo.upline === 'Ann Lee' && bo.carriers[0].status === 'requested' && bo.carriers[0].pct === '90', '"pending" isn\'t an NPN; upline; requested; 90%');
const cy = out.agents.find(a => a.name === 'Cy Dee');
ok(cy.email === '' && cy.carriers[0].carrier === 'CICA', 'carrier names match whatever the case');
ok(out.problems.some(p => /Cy Dee: no email/.test(p)), 'no email is flagged');
ok(out.problems.some(p => /Mountain Life/.test(p)) && out.agents.find(a => a.name === 'Dee Fox').npn === '', "a carrier that isn't the solar system's is flagged; a 3-digit NPN is dropped");

// The desk's own Export reads back in.
const map = deskColumns(["Agent's name", 'Corporation name', 'Phone number', 'Email', 'NPN', 'EIN', 'Carrier', 'Upline', '%', 'Level', 'Status (office use only)', 'Carrier status (agent sees)', 'Writing number', 'Where they are', 'AML course passed', 'Contracted date']);
ok(map.name === 0 && map.corp_name === 1 && map.phone === 2 && map.carrier === 6 && map.upline === 7 && map.pct === 8 && map.level === 9 && map.office_status === 10 && map.status === 11 && map.number === 12 && map.contracted_on === 15, "the desk's Export columns: " + JSON.stringify(map));
ok(rowsToDeskAgents(parseCsv('Email,NPN\nx@y.com,1234')).problems[0] === "Couldn't find a Name column.", 'no Name column is explained');

if (f) { console.log(`${f} FAILED`); process.exit(1); }

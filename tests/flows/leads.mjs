// Leads: a Fides Super Manager uploads a vendor's spreadsheet, splits it
// between herself and an agent, hands out the rest; the agent works his
// leads with one tap per call (no answer, call back, sold, appointment
// set); Vendors shows what the vendor cost and brought in.
// Usage: node tests/flows/leads.mjs (after tests/tools/build-app.mjs; npm test runs it all)
import fs from 'node:fs';
import path from 'node:path';
import { serve, openApp, shot, closeBrowser, OUT, APP } from '../tools/browser.mjs';
const [dist = APP, shotsArg] = process.argv.slice(2);
const SHOTS = shotsArg || path.join(OUT, 'shots/leads');
fs.rmSync(SHOTS, { recursive: true, force: true });
const { srv, url } = await serve(dist);
let failures = 0;
const ok = (c, m) => { if (c) console.log('ok', m); else { failures++; console.log('FAIL', m); } };

const MORGAN = { id: '11111111-1111-1111-1111-111111111111', email: 'morgan@example.com' };
const DANA = { id: 'f1f1f1f1-0000-4000-8000-000000000001', email: 'dana@example.com' };
const PAT = { id: 'f1f1f1f1-0000-4000-8000-000000000002', email: 'pat@example.com' };
const RILEY = { id: 'f1f1f1f1-0000-4000-8000-000000000003', email: 'riley@example.com' };
const fides = { today: false, clients: true, calendar: false, growth: false, team: true };
const base = () => ({
  solar_systems: [
    { id: 's-big', short_name: 'BIG', name: 'Big Insurance Network', email_name: 'Big Insurance Network', activity_tools_default: true, contracting: true, quoter: false, tool_defaults: {}, created_at: '2025-01-01T00:00:00Z' },
    { id: 's-fides', short_name: 'FIDES', name: 'Fides Insurance Group', email_name: 'Fides Insurance Group', activity_tools_default: false, contracting: false, quoter: true, tool_defaults: fides,
      writing_carriers: ['AFLAC', 'CICA'], created_at: '2026-12-10T00:00:00Z' },
  ],
  profiles: [
    { id: MORGAN.id, email: MORGAN.email, display_name: 'Morgan Lee', role: 'super_admin', solar_system_id: 's-big', created_at: '2025-06-01T00:00:00Z', hierarchy_tier: 'EVC' },
    { id: DANA.id, email: DANA.email, display_name: 'Dana Whitfield', role: 'super_manager', solar_system_id: 's-fides', manager_id: null, created_at: '2026-12-01T00:00:00Z', hierarchy_tier: 'FD' },
    { id: PAT.id, email: PAT.email, display_name: 'Pat Quinn', role: 'advisor', solar_system_id: 's-fides', manager_id: DANA.id, created_at: '2026-12-02T00:00:00Z', hierarchy_tier: 'UA' },
    { id: RILEY.id, email: RILEY.email, display_name: 'Riley Park', role: 'advisor', solar_system_id: 's-fides', manager_id: DANA.id, created_at: '2026-12-03T00:00:00Z', hierarchy_tier: 'UA' },
  ].map(p => ({ tools: {}, ...p })),
  leads: [], prospects: [], appointments: [], policy_notes: [], follow_up_notes: [], client_intake_candidates: [], recruit_invites: [],
  org_directory: [{ id: DANA.id, display_name: 'Dana Whitfield' }, { id: PAT.id, display_name: 'Pat Quinn', manager_id: DANA.id }, { id: RILEY.id, display_name: 'Riley Park', manager_id: DANA.id }],
  person_contacts: [], licensing_progress: [], carrier_requests: [], audit_log: [], documents: [], important_links: [], person_flags: [], announcements: [],
});
const SETUP = `window.__PL_SETUP = function (PL) {
  PL.tableHooks = PL.tableHooks || {};
  PL.tableHooks.follow_up_notes = q => { if (q.op === 'select') q.filters = q.filters.slice(0, 0); return null; };
  PL.rpc.challenge_board = () => [];
};`;
const open = (who, db, where) => openApp(url, { user: who, db, factors: [] }, { width: 1280, height: 900, init: [SETUP], path: where });
const state = page => page.evaluate(() => window.__PL.db);
const field = (scope, name) => scope.locator('label.tr-field', { has: scope.page().locator(`span:text-is("${name}")`) }).locator('select, input, textarea').first();
const errs = page => page.errors.filter(e => !/not mocked|ERR_/.test(e));
const leadCard = (page, name) => page.locator('.tr-lead', { has: page.locator('strong', { hasText: name }) });
const CSV = ['First Name,Last Name,Phone,State,Age,Lead Date,Coverage Wanted',
  'Ruth,Ames,(512) 555-0100,TX,72,,10000', 'Ida,Park,512-555-0101,Texas,68,,15000', 'Lou,Diaz,5125550102,FL,70,,', 'Gus,Hale,5125550103,GA,66,,',
  'Ana,Cruz,5125550104,TX,61,,', 'Bo,Reed,5125550105,TX,74,,', 'Dup,Licate,512 555 0100,TX,,,'].join('\n');

try {
  // ---- 1. Dana uploads a vendor's spreadsheet ----
  let page = await open(DANA, base(), '/clients/leads');
  await page.locator('.tr-leads').waitFor({ timeout: 15000 });
  ok(/Leads/.test(await page.locator('.tr-leads-head').innerText()), 'Clients → Leads opens');
  await page.getByRole('button', { name: 'Upload leads' }).click();
  const up = page.locator('.tr-leads-upload');
  await up.locator('input[type=file]').setInputFiles({ name: 'vendor-a-dec.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) });
  await page.waitForTimeout(400);
  ok(await field(up, 'First name').inputValue() === '0' && await field(up, 'Phone').inputValue() === '2', 'columns matched from the header');
  await field(up, 'Vendor').fill('Vendor A');
  await field(up, 'Cost per lead').fill('$25');
  await field(up, 'Give them to').selectOption('split');
  await up.locator('.tr-leads-split label', { hasText: 'Me' }).locator('input').check();
  await up.locator('.tr-leads-split label', { hasText: 'Pat Quinn' }).locator('input').check();
  const sum = (await up.locator('.tr-leads-sum').innerText()).replace(/\s+/g, ' ');
  ok(/6 leads ready · \$150 spent · 1 already in your leads/.test(sum), 'six ready, $150, one duplicate skipped: ' + sum);
  await shot(page, `${SHOTS}/01-upload.png`);
  await up.getByRole('button', { name: /^Save 6 leads/ }).click();
  await page.waitForTimeout(800);
  let db = await state(page);
  ok(db.leads.length === 6 && db.leads.every(l => l.vendor === 'Vendor A' && Number(l.cost) === 25 && l.lead_type === 'final_expense' && l.uploaded_by === DANA.id), 'saved six, with vendor, cost and type');
  ok(db.leads.filter(l => l.owner_id === DANA.id).length === 3 && db.leads.filter(l => l.owner_id === PAT.id).length === 3, 'split evenly: three each');
  ok(db.leads.find(l => l.first_name === 'Ida').state === 'TX' && /Coverage Wanted: 15000/.test(db.leads.find(l => l.first_name === 'Ida').extra), 'Texas → TX; extra columns kept');
  ok(/Uploaded 6 leads, split between 2 people/.test(await page.locator('.tr-flash').innerText()), 'says what it did');

  // ---- 2. Hand out: give one of Dana's to Riley ----
  await page.getByRole('button', { name: 'Hand out' }).click();
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'All', exact: true }).click();
  const who = (await page.locator('.tr-leads-table').first().innerText()).replace(/\s+/g, ' ');
  ok(/Dana Whitfield \(me\) 3 3 0 0/.test(who) && /Pat Quinn 3 3 0 0/.test(who), 'who has leads: ' + who);
  await page.locator('.tr-leads-pick li', { hasText: 'Ruth Ames' }).locator('input').check();
  await page.getByLabel('Give the picked leads to').selectOption(RILEY.id);
  await page.locator('.tr-leads-give').getByRole('button', { name: /Hand out/ }).click();
  await page.waitForTimeout(700);
  db = await state(page);
  ok(db.leads.find(l => l.first_name === 'Ruth').owner_id === RILEY.id, 'Ruth handed to Riley');
  ok(/Gave 1 lead to Riley Park/.test(await page.locator('.tr-flash').innerText()), 'says so');
  await shot(page, `${SHOTS}/02-hand-out.png`, { fullPage: true });
  ok(errs(page).length === 0, 'no errors: ' + errs(page).join(' | '));
  const after = JSON.parse(JSON.stringify(db));
  await page.close();

  // ---- 3. Pat works his leads ----
  page = await open(PAT, after, '/clients');
  await page.waitForSelector('.tr-cl-subbar', { timeout: 15000 });
  await page.waitForTimeout(800);
  const pill = page.locator('.tr-cl-pill-leads');
  const pillText = await pill.innerText({ timeout: 5000 }).catch(async () => 'none: ' + (await page.locator('.tr-cl-subbar').innerText()));
  ok(/Leads to call\s*3/.test(pillText), 'Clients: Leads to call 3: ' + pillText);
  await pill.click();
  await page.locator('.tr-leads').waitFor();
  ok(!(await page.getByRole('button', { name: 'Hand out' }).count()), 'an agent without a team just sees his leads');
  const names = await page.locator('.tr-lead-who strong').allInnerTexts();
  ok(names.length === 3, 'his three leads: ' + names.join(', '));
  ok(/\(512\) 555-0103/.test(await leadCard(page, 'Gus Hale').innerText()) && await leadCard(page, 'Gus Hale').locator('a[href="tel:5125550103"]').count() === 1, 'tap to call: ' + (await leadCard(page, 'Gus Hale').innerText()).replace(/\s+/g, ' '));
  await leadCard(page, 'Gus Hale').getByRole('button', { name: 'No answer' }).click();
  await page.waitForTimeout(600);
  db = await state(page);
  ok(db.leads.find(l => l.first_name === 'Gus').status === 'no_answer' && db.leads.find(l => l.first_name === 'Gus').attempts === 1, 'No answer: logged, 1 call');
  const pName = (await page.locator('.tr-lead-who strong').allInnerTexts()).find(n => n !== 'Gus Hale');
  await leadCard(page, pName).getByRole('button', { name: 'Call back' }).click();
  await page.getByRole('button', { name: 'Save call back' }).click();
  await page.waitForTimeout(600);
  db = await state(page);
  const cb = db.leads.find(l => `${l.first_name} ${l.last_name}` === pName);
  ok(cb.status === 'callback' && !!cb.callback_at, `Call back: ${pName} with a time`);
  await page.getByRole('button', { name: /^Call backs/ }).click();
  ok(/Call back (Mon|Tue|Wed|Thu|Fri|Sat|Sun)/.test(await leadCard(page, pName).innerText()), 'shows when to call back');
  await page.getByRole('button', { name: /^To call/ }).click();
  const third = (await page.locator('.tr-lead-who strong').allInnerTexts()).find(n => n !== 'Gus Hale');
  await leadCard(page, third).getByRole('button', { name: 'Sold' }).click();
  await page.waitForTimeout(800);
  db = await state(page);
  const s = db.leads.find(l => `${l.first_name} ${l.last_name}` === third);
  const p = db.prospects.find(x => x.id === s.prospect_id);
  ok(s.status === 'sold' && p && p.user_id === PAT.id && p.marked_sold === true && p.source === 'Purchased lead', `Sold: ${third} is on his Clients list, marked sold`);
  ok(/Log the appointment there so the premium counts/.test(await page.locator('.tr-flash').innerText()), 'says to log the sale');
  await shot(page, `${SHOTS}/03-my-leads.png`, { fullPage: true });
  await leadCard(page, 'Gus Hale').getByRole('button', { name: 'Appointment set' }).click();
  await page.waitForTimeout(1200);
  db = await state(page);
  ok(db.leads.find(l => l.first_name === 'Gus').status === 'appointment' && db.prospects.some(x => x.first_name === 'Gus'), 'Appointment set: Gus is on his Clients list');
  ok(await page.locator('input[value="Gus Hale"]').count() > 0 || /Gus Hale/.test(await page.locator('main').innerText()), 'and the appointment form opens for Gus');
  await shot(page, `${SHOTS}/04-appointment-form.png`, { fullPage: true });
  ok(errs(page).length === 0, 'no errors: ' + errs(page).join(' | '));
  const worked = JSON.parse(JSON.stringify(db));
  await page.close();

  // ---- 4. Vendors ----
  worked.appointments.push({ id: 'ap-s', user_id: PAT.id, prospect_id: s.prospect_id, client_name: third, officially_sold: true, target_premium: 1500, appointment_date: '2026-12-16', appointment_time: '18:00:00', date_set_option: 'monday', presenter: 'Pat Quinn', created_at: new Date().toISOString() });
  page = await open(DANA, worked, '/clients/leads');
  await page.locator('.tr-leads').waitFor({ timeout: 15000 });
  await page.getByRole('button', { name: 'Vendors' }).click();
  await page.waitForTimeout(500);
  const v = (await page.locator('.tr-leads-table').innerText()).replace(/\s+/g, ' ');
  console.log('   vendors:', v);
  ok(/Vendor A 6 \$150 \d+% 2 1 \$150 \$1,500 \$10\.00/.test(v), 'Vendor A: 6 leads, $150, 2 appointments, 1 sold, $150 a sale, $1,500 premium, $10 per $1');
  await shot(page, `${SHOTS}/05-vendors.png`, { fullPage: true });
  ok(errs(page).length === 0, 'no errors: ' + errs(page).join(' | '));
  await page.close();
} catch (e) {
  failures++; console.log('FAIL (crash)', e.message.split('\n')[0]);
} finally {
  await closeBrowser(); srv.close();
}
if (failures) { console.log(`${failures} FAILED`); process.exit(1); }

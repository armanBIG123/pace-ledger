// Book of business: a Fides agent (Clients on for Fides now) sees birthdays
// and policy anniversaries, adds a policy's carrier, product, face amount,
// policy number, draft date and status, marks one declined (off the books),
// and keeps a client's date of birth, state and beneficiaries. Their leader
// sees the carrier and status on Submitted, not issued.
// Usage: node tests/flows/book.mjs (after tests/tools/build-app.mjs; npm test runs it all)
import fs from 'node:fs';
import path from 'node:path';
import { serve, openApp, shot, closeBrowser, OUT, APP } from '../tools/browser.mjs';
const [dist = APP, shotsArg] = process.argv.slice(2);
const SHOTS = shotsArg || path.join(OUT, 'shots/book');
fs.rmSync(SHOTS, { recursive: true, force: true });
const { srv, url } = await serve(dist);
let failures = 0;
const ok = (c, m) => { if (c) console.log('ok', m); else { failures++; console.log('FAIL', m); } };

const MORGAN = { id: '11111111-1111-1111-1111-111111111111', email: 'morgan@example.com' };
const DANA = { id: 'f1f1f1f1-0000-4000-8000-000000000001', email: 'dana@example.com' };
const PAT = { id: 'f1f1f1f1-0000-4000-8000-000000000002', email: 'pat@example.com' };
const CARRIERS = ['AFLAC', 'Corebridge', 'Royal Neighbors of America', 'AMAM', 'CICA', 'Mountain Life'];
const fides = { today: false, clients: true, calendar: false, growth: false, team: true };
const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const day = n => ymd(new Date(Date.now() + n * 864e5));
const yearsAgo = (y, n = 0) => { const d = new Date(Date.now() + n * 864e5); d.setFullYear(d.getFullYear() - y); return ymd(d); };
const at = (days, h = 18) => { const d = new Date(Date.now() + days * 864e5); d.setHours(h, 0, 0, 0); return d; };
const sat = d => { const x = new Date(d); x.setDate(x.getDate() - ((x.getDay() + 1) % 7)); return ymd(x); };
const policyCols = { carrier: null, product_type: null, face_amount: null, policy_number: null, draft_date: null, policy_status: null, policy_status_at: null };
const sold = (id, pid, client, days, over = {}) => {
  const d = at(days);
  return { id, user_id: PAT.id, date_set_option: 'monday', category: 'weekday', week_of: sat(d), appointment_date: ymd(d), appointment_time: '18:00:00', appointment_timezone: 'America/Chicago',
    appointment_at: d.toISOString(), duration_minutes: 60, presenter: 'Pat Quinn', presenter_id: PAT.id, client_name: client, presentation_type: 'sale', split_user_id: null, split_percent: null,
    officially_sold: true, officially_recruited: false, outcome: 'went_well', status: 'completed', follow_up_completed_at: at(days, 20).toISOString(), is_follow_up: false, prospect_id: pid,
    next_contact_on: null, created_at: at(days - 3).toISOString(), target_premium: 1200, effective_date: null, requirements_completed: false, ...policyCols, ...over };
};
const P = (id, first, last, over = {}) => ({ id, user_id: PAT.id, first_name: first, last_name: last, relationship_strength: 5, notes: null, source: null, phone: null, email: null,
  marked_sold: false, marked_recruited: false, referred_by_id: null, created_at: at(-400).toISOString(), date_of_birth: null, state: null, beneficiaries: null, ...over });
const base = () => ({
  solar_systems: [
    { id: 's-big', short_name: 'BIG', name: 'Big Insurance Network', email_name: 'Big Insurance Network', activity_tools_default: true, contracting: true, quoter: false, tool_defaults: {}, created_at: '2025-01-01T00:00:00Z' },
    { id: 's-fides', short_name: 'FIDES', name: 'Fides Insurance Group', email_name: 'Fides Insurance Group', activity_tools_default: false, contracting: false, quoter: true, tool_defaults: fides,
      writing_carriers: CARRIERS, created_at: '2026-12-10T00:00:00Z' },
  ],
  profiles: [
    { id: MORGAN.id, email: MORGAN.email, display_name: 'Morgan Lee', role: 'super_admin', solar_system_id: 's-big', created_at: '2025-06-01T00:00:00Z', hierarchy_tier: 'EVC' },
    { id: DANA.id, email: DANA.email, display_name: 'Dana Whitfield', role: 'super_manager', solar_system_id: 's-fides', manager_id: null, created_at: at(-60).toISOString(), hierarchy_tier: 'FD' },
    { id: PAT.id, email: PAT.email, display_name: 'Pat Quinn', role: 'advisor', solar_system_id: 's-fides', manager_id: DANA.id, created_at: at(-50).toISOString(), hierarchy_tier: 'UA',
      npn: '12345678', carrier_writing_numbers: { AFLAC: 'AF-1001', CICA: 'CI-7' } },
  ].map(p => ({ tools: {}, ...p })),
  prospects: [
    P('p-ruth', 'Ruth', 'Ames', { date_of_birth: yearsAgo(72, 4), state: 'TX' }),
    P('p-ida', 'Ida', 'Park'),
    P('p-lou', 'Lou', 'Diaz'),
    P('p-gus', 'Gus', 'Hale'),
  ],
  appointments: [
    sold('ap-ida', 'p-ida', 'Ida Park', -380, { effective_date: yearsAgo(1, 2), requirements_completed: true, carrier: 'CICA', product_type: 'final_expense', face_amount: 10000 }),
    sold('ap-lou', 'p-lou', 'Lou Diaz', -9),
    sold('ap-gus', 'p-gus', 'Gus Hale', -5, { target_premium: 900 }),
  ],
  policy_notes: [], follow_up_notes: [], client_intake_candidates: [], recruit_invites: [],
  org_directory: [{ id: DANA.id, display_name: 'Dana Whitfield' }, { id: PAT.id, display_name: 'Pat Quinn', manager_id: DANA.id }],
  person_contacts: [], licensing_progress: [], carrier_requests: [], audit_log: [], documents: [], important_links: [], person_flags: [], announcements: [],
});
const SETUP = `window.__PL_SETUP = function (PL) {
  PL.tableHooks = PL.tableHooks || {};
  PL.tableHooks.follow_up_notes = q => { if (q.op === 'select') q.filters = q.filters.slice(0, 0); return null; };
  PL.rpc.challenge_board = () => [];
};`;
const open = (who, db, where = '/') => openApp(url, { user: who, db, factors: [] }, { width: 1280, height: 900, init: [SETUP], path: where });
const state = page => page.evaluate(() => window.__PL.db);
const toClients = async page => {
  await page.locator('header').getByRole('button', { name: 'Clients', exact: true }).first().click();
  await page.waitForSelector('.tr-cl-list'); await page.waitForTimeout(400);
};
const rowOf = (page, name) => page.locator('.tr-cl-item', { has: page.locator('strong', { hasText: new RegExp(`^${name}$`) }) });
const openProfile = async (page, name) => { await rowOf(page, name).locator('.tr-cl-row').first().click(); await page.waitForSelector('.tr-cl-profile'); await page.waitForTimeout(300); };
const back = async page => { await page.locator('.tr-cl-back').click(); await page.waitForSelector('.tr-cl-list'); await page.waitForTimeout(300); };
// A form field by its label's own words.
const field = (scope, name) => scope.locator('label.tr-field', { has: scope.page().locator(`span:text-is("${name}")`) }).locator('select, input, textarea').first();
const errs = page => page.errors.filter(e => !/not mocked|ERR_/.test(e));

try {
  // ---- 1. A Fides agent has Clients now ----
  let page = await open(PAT, base());
  await page.locator('header').waitFor({ timeout: 15000 });
  await page.waitForTimeout(1200);
  const nav = (await page.locator('header').innerText()).replace(/\s+/g, ' ');
  ok(/Clients/.test(nav) && !/\bToday\b/.test(nav), `Fides: Clients on, Today still off (${nav.slice(0, 120)})`);
  await toClients(page);
  const dates = (await page.locator('.tr-cl-sec-dates').innerText()).replace(/\s+/g, ' ');
  console.log('   dates:', dates);
  ok(/Birthdays and anniversaries\s*2/.test(dates), 'two dates coming up');
  ok(/Ida Park Policy anniversary · 1 year · CICA Final expense/.test(dates), 'Ida: first policy anniversary, carrier and product');
  ok(/Ruth Ames Birthday · turns 72/.test(dates), 'Ruth: birthday, turns 72');
  ok(dates.indexOf('Ida Park') < dates.indexOf('Ruth Ames'), 'soonest first');
  const bar = (await page.locator('.tr-clbar').innerText()).replace(/\s+/g, ' ');
  ok(/Waiting on carrier 2 \$2,100/.test(bar), `waiting on carrier: Lou and Gus (${bar})`);
  await shot(page, `${SHOTS}/01-clients-dates.png`, { fullPage: true });

  // ---- 2. Lou's policy: carrier, product, face, number, draft date, status ----
  await openProfile(page, 'Lou Diaz');
  const pol = page.locator('#cl-policy-ap-lou');
  ok(/Add the carrier, product and policy number/.test(await pol.innerText()), 'a policy without details asks for them');
  await pol.getByRole('button', { name: 'Add policy details' }).click();
  const carrierOpts = await field(pol, 'Carrier').locator('option').allInnerTexts();
  console.log('   carriers:', carrierOpts.join(','));
  ok(carrierOpts.includes('AFLAC') && carrierOpts.includes('Mountain Life') && carrierOpts.includes('Other…'), 'the carriers are Fides’ own, plus Other');
  await field(pol, 'Carrier').selectOption('AFLAC');
  await field(pol, 'Product').selectOption('final_expense');
  await field(pol, 'Face amount').fill('$15,000');
  await field(pol, 'Policy number').fill('FE-88123');
  await field(pol, 'Draft date').fill(day(6));
  await field(pol, 'Status with the carrier').selectOption('underwriting');
  await shot(page, `${SHOTS}/02-policy-form.png`);
  await pol.getByRole('button', { name: 'Save policy details' }).click();
  await page.waitForTimeout(700);
  let lou = (await state(page)).appointments.find(a => a.id === 'ap-lou');
  ok(lou.carrier === 'AFLAC' && lou.product_type === 'final_expense' && Number(lou.face_amount) === 15000 && lou.policy_number === 'FE-88123' && lou.draft_date === day(6) && lou.policy_status === 'underwriting',
    'saved: ' + JSON.stringify({ c: lou.carrier, p: lou.product_type, f: lou.face_amount, n: lou.policy_number, s: lou.policy_status }));
  const polText = (await page.locator('#cl-policy-ap-lou').innerText()).replace(/\s+/g, ' ');
  ok(/In underwriting/.test(polText) && /AFLAC/.test(polText) && /\$15,000/.test(polText) && /FE-88123/.test(polText), 'the policy card shows them: ' + polText.slice(0, 160));
  ok(/In underwriting/.test(await page.locator('.tr-cl-next').innerText()), 'next step: in underwriting');
  await shot(page, `${SHOTS}/03-policy-saved.png`, { fullPage: true });

  // ---- 3. Client details ----
  await page.locator('#cl-details-h').scrollIntoViewIfNeeded();
  const det = page.locator('section', { has: page.locator('#cl-details-h') });
  await det.getByRole('button', { name: 'Edit' }).click();
  await field(det, 'Date of birth').fill('1958-07-14');
  await field(det, 'State').selectOption('FL');
  await field(det, 'Beneficiaries').fill('Ana Diaz (wife) 100%');
  await det.getByRole('button', { name: 'Save details' }).click();
  await page.waitForTimeout(700);
  const louP = (await state(page)).prospects.find(p => p.id === 'p-lou');
  ok(louP.date_of_birth === '1958-07-14' && louP.state === 'FL' && louP.beneficiaries === 'Ana Diaz (wife) 100%' && louP.age >= 67, 'saved date of birth, state, beneficiaries and age');
  console.log('   details:', (await det.innerText()).replace(/\s+/g, ' '));
  ok(/Jul 14, 1958/.test(await det.innerText()) && /Ana Diaz/.test(await det.innerText()), 'the card shows them');
  await shot(page, `${SHOTS}/04-client-details.png`, { fullPage: true });

  // ---- 4. Gus's policy is declined: off the books ----
  await back(page);
  await openProfile(page, 'Gus Hale');
  const gus = page.locator('#cl-policy-ap-gus');
  await gus.getByRole('button', { name: 'Add policy details' }).click();
  await field(gus, 'Carrier').selectOption('__other__');
  await field(gus, 'Carrier name').fill('Mutual of Omaha');
  await field(gus, 'Status with the carrier').selectOption('declined');
  ok(/takes it off your book/.test(await gus.innerText()), 'declined says it comes off the book');
  await gus.getByRole('button', { name: 'Save policy details' }).click();
  await page.waitForTimeout(700);
  const g = (await state(page)).appointments.find(a => a.id === 'ap-gus');
  ok(g.carrier === 'Mutual of Omaha' && g.policy_status === 'declined', 'saved another carrier, declined');
  ok(/Declined/.test(await page.locator('#cl-policy-ap-gus .tr-cl-chip').innerText()), 'the chip says Declined');
  ok(!(await page.locator('#cl-policy-ap-gus').getByText('Every requirement is done').count()), 'no requirements box on a declined policy');
  await back(page);
  const bar2 = (await page.locator('.tr-clbar').innerText()).replace(/\s+/g, ' ');
  ok(/Waiting on carrier 1 \$1,200/.test(bar2), `waiting on carrier: only Lou now (${bar2})`);

  // ---- 5. Issued from the carrier: requirements done, effective today ----
  await openProfile(page, 'Lou Diaz');
  await page.locator('#cl-policy-ap-lou').getByRole('button', { name: 'Edit policy details' }).click();
  await page.locator('#cl-policy-ap-lou').getByLabel('Status with the carrier').selectOption('issued');
  ok(/also marks every requirement done and sets the effective date to today/.test(await page.locator('#cl-policy-ap-lou').innerText()), 'Issued says what else it sets');
  await page.locator('#cl-policy-ap-lou').getByRole('button', { name: 'Save policy details' }).click();
  await page.waitForTimeout(700);
  lou = (await state(page)).appointments.find(a => a.id === 'ap-lou');
  ok(lou.policy_status === 'issued' && lou.requirements_completed === true && lou.effective_date === day(0), 'issued: requirements done, effective today');
  ok(errs(page).length === 0, 'no errors: ' + errs(page).join(' | '));
  await page.close();

  // ---- 6. The leader sees carrier and status on Submitted, not issued ----
  const db = base();
  Object.assign(db.appointments.find(a => a.id === 'ap-lou'), { carrier: 'Corebridge', product_type: 'final_expense', face_amount: 15000, policy_number: 'FE-88123', policy_status: 'approved' });
  Object.assign(db.appointments.find(a => a.id === 'ap-gus'), { policy_status: 'withdrawn' });
  page = await open(DANA, db, '/team/production');
  await page.locator('header').waitFor({ timeout: 15000 });
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: 'Submitted, not issued' }).first().click();
  await page.waitForTimeout(1000);
  const pend = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
  ok(/Lou Diaz/.test(pend) && /Corebridge · Final expense · \$15,000 face · #FE-88123/.test(pend) && /Approved/.test(pend), 'the leader sees the carrier, product, face, number and status');
  ok(!/Gus Hale/.test(pend), 'a withdrawn policy isn’t waiting on the carrier');
  await shot(page, `${SHOTS}/05-leader-pending.png`, { fullPage: true });

  // ---- 7. Agency book: the team over a period, by agent and carrier ----
  await page.getByRole('button', { name: 'Agency book' }).click();
  await page.waitForTimeout(800);
  await page.locator('.tr-book-period select').selectOption('year');
  await page.waitForTimeout(300);
  const tiles = (await page.locator('.tr-book-tiles').innerText()).replace(/\s+/g, ' ');
  console.log('   tiles:', tiles);
  ok(/Submitted \$2,100 2 policies/.test(tiles) && /Waiting on carriers \$1,200 1 policy/.test(tiles) && /Placement 0% 1 declined, withdrawn or lapsed/.test(tiles), 'tiles: submitted, waiting, placement (Ida’s sale is over a year old)');
  const agents = (await page.locator('.tr-book-table').first().innerText()).replace(/\s+/g, ' ');
  ok(/Pat Quinn \$2,100 · 2/.test(agents), 'by agent: Pat');
  const carriers = (await page.locator('.tr-book-table').nth(1).innerText()).replace(/\s+/g, ' ');
  ok(!/CICA/.test(carriers) && /Corebridge \$1,200 · 1/.test(carriers) && /No carrier entered \$900 · 1/.test(carriers), 'by carrier: ' + carriers);
  const warn = (await page.locator('.tr-book-warn').innerText()).replace(/\s+/g, ' ');
  ok(/Written without a writing number/.test(warn) && /Pat Quinn · Corebridge · Lou Diaz/.test(warn), 'can-sell: Lou written with Corebridge, where Pat has no writing number');
  await shot(page, `${SHOTS}/06-agency-book.png`, { fullPage: true });
  ok(errs(page).length === 0, 'no errors: ' + errs(page).join(' | '));
  await page.close();
} catch (e) {
  failures++; console.log('FAIL (crash)', e.message.split('\n')[0]);
} finally {
  await closeBrowser(); srv.close();
}
if (failures) { console.log(`${failures} FAILED`); process.exit(1); }

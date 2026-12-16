// Website recruiting: Dana (a Fides Super Manager) sees her own link to
// fidesinsurancegroup.com on Team → Recruits, changes its code, and works
// the applications that came in through the website: hers, Pat's, and one
// with no link. Morgan (BIG) has no Fides website link.
// Usage: node tests/flows/applications.mjs (after tests/tools/build-app.mjs; npm test runs it all)
import fs from 'node:fs';
import path from 'node:path';
import { serve, openApp, shot, closeBrowser, OUT, APP } from '../tools/browser.mjs';
const [dist = APP, shotsArg] = process.argv.slice(2);
const SHOTS = shotsArg || path.join(OUT, 'shots/applications');
fs.rmSync(SHOTS, { recursive: true, force: true });
const { srv, url } = await serve(dist);
let failures = 0;
const ok = (c, m) => { if (c) console.log('ok', m); else { failures++; console.log('FAIL', m); } };

const MORGAN = { id: '11111111-1111-1111-1111-111111111111', email: 'morgan@example.com' };
const DANA = { id: 'f1f1f1f1-0000-4000-8000-000000000001', email: 'dana@example.com' };
const PAT = { id: 'f1f1f1f1-0000-4000-8000-000000000002', email: 'pat@example.com' };
const fides = { today: false, clients: true, calendar: false, growth: false, team: true };
const ago = h => new Date(Date.now() - h * 3600e3).toISOString();
const base = () => ({
  solar_systems: [
    { id: 's-big', short_name: 'BIG', name: 'Big Insurance Network', email_name: 'Big Insurance Network', activity_tools_default: true, contracting: true, quoter: false, tool_defaults: {}, created_at: '2025-01-01T00:00:00Z' },
    { id: 's-fides', short_name: 'FIDES', name: 'Fides Insurance Group', email_name: 'Fides Insurance Group', activity_tools_default: false, contracting: false, quoter: true, tool_defaults: fides, created_at: '2026-12-10T00:00:00Z' },
  ],
  profiles: [
    { id: MORGAN.id, email: MORGAN.email, display_name: 'Morgan Lee', role: 'super_admin', solar_system_id: 's-big', created_at: '2025-06-01T00:00:00Z', hierarchy_tier: 'EVC', ref_code: 'morganlee' },
    { id: DANA.id, email: DANA.email, display_name: 'Dana Whitfield', role: 'super_manager', solar_system_id: 's-fides', manager_id: null, created_at: '2026-12-01T00:00:00Z', hierarchy_tier: 'FD', ref_code: 'danawhitfield' },
    { id: PAT.id, email: PAT.email, display_name: 'Pat Quinn', role: 'advisor', solar_system_id: 's-fides', manager_id: DANA.id, created_at: '2026-12-02T00:00:00Z', hierarchy_tier: 'UA', ref_code: 'patquinn' },
  ].map(p => ({ tools: {}, ...p })),
  recruit_applications: [
    { id: 'ra1', ref_code: 'patquinn', referrer_id: PAT.id, solar_system_id: 's-fides', first_name: 'Rae', last_name: 'Lin', email: 'rae@example.com', phone: '5122010000', state: 'TX', license_status: 'licensed', interest: 'agent', message: 'I write final expense now.', consent: true, utm_source: 'instagram', status: 'new', created_at: ago(2) },
    { id: 'ra2', ref_code: null, referrer_id: null, solar_system_id: 's-fides', first_name: 'Sam', last_name: 'Ortiz', email: 'sam@example.com', phone: null, state: 'FL', license_status: 'unlicensed', interest: 'new', message: null, consent: false, status: 'new', created_at: ago(30) },
    { id: 'ra3', ref_code: 'danawhitfield', referrer_id: DANA.id, solar_system_id: 's-fides', first_name: 'Old', last_name: 'Case', email: 'old@example.com', state: 'GA', consent: true, status: 'not_a_fit', created_at: ago(400) },
  ],
  prospects: [], appointments: [], recruit_invites: [], leads: [],
  org_directory: [{ id: DANA.id, display_name: 'Dana Whitfield' }, { id: PAT.id, display_name: 'Pat Quinn', manager_id: DANA.id }],
  person_contacts: [], licensing_progress: [], carrier_requests: [], audit_log: [], documents: [], important_links: [], person_flags: [], announcements: [],
});
const SETUP = `window.__PL_SETUP = function (PL) {
  PL.rpc.challenge_board = () => [];
  PL.rpc.pl_set_ref_code = a => {
    if (a.p_code.toLowerCase() === 'patquinn') throw new Error('taken');
    const me = PL.db.profiles.find(p => p.email === 'dana@example.com');
    me.ref_code = a.p_code; return a.p_code;
  };
};`;
const open = (who, db, where) => openApp(url, { user: who, db, factors: [] }, { width: 1280, height: 900, init: [SETUP], path: where });
const state = page => page.evaluate(() => window.__PL.db);
const errs = page => page.errors.filter(e => !/not mocked|ERR_/.test(e));

try {
  let page = await open(DANA, base(), '/team/pace');
  await page.locator('.tr-appts-sidebar').getByRole('button', { name: 'Recruits', exact: true }).click();
  await page.locator('.tr-weblink').waitFor({ timeout: 15000 });
  ok(await page.getByTestId('weblink').innerText() === 'https://fidesinsurancegroup.com/?ref=danawhitfield', 'her website link: ' + await page.getByTestId('weblink').innerText());

  const apps = page.locator('.tr-apps');
  await apps.waitFor();
  const head = (await apps.locator('.tr-apps-head').innerText()).replace(/\s+/g, ' ');
  ok(/2 open · 3 in all/.test(head), 'two open applications, three in all: ' + head);
  const names = await apps.locator('.tr-apps-name').allInnerTexts();
  ok(names.join() === 'Rae Lin,Sam Ortiz', 'open ones, newest first: ' + names.join(', '));
  const rae = (await apps.locator('.tr-apps-row', { hasText: 'Rae Lin' }).innerText()).replace(/\s+/g, ' ');
  ok(/TX · Licensed · Licensed agent · through Pat Quinn's link · from instagram/.test(rae), 'Rae: state, license, interest, whose link, source: ' + rae);
  ok(/FL · Not licensed yet · New to insurance · no link/.test(await apps.locator('.tr-apps-row', { hasText: 'Sam Ortiz' }).innerText()), 'Sam: came in with no link');
  await apps.getByRole('button', { name: 'Rae Lin' }).click();
  ok(await apps.locator('a[href="tel:5122010000"]').count() === 1 && await apps.locator('a[href="mailto:rae@example.com"]').count() === 1 && /I write final expense now/.test(await apps.innerText()), 'open one: call, email, and her message');
  await apps.getByRole('button', { name: 'Sam Ortiz' }).click();
  ok(/Didn't agree to texts or calls/.test(await apps.innerText()), "Sam didn't agree to calls: says email first");
  await shot(page, `${SHOTS}/01-recruits.png`, { fullPage: true });

  await apps.getByLabel('Status for Rae Lin').selectOption('contacted');
  await page.waitForTimeout(600);
  let db = await state(page);
  ok(db.recruit_applications.find(r => r.id === 'ra1').status === 'contacted', 'status saved: Contacted');
  await apps.getByLabel('Status for Sam Ortiz').selectOption('not_a_fit');
  await page.waitForTimeout(800);
  ok((await apps.locator('.tr-apps-name').allInnerTexts()).join() === 'Rae Lin', 'Not a fit drops off the open list');
  await apps.getByRole('button', { name: 'Show all 3' }).click();
  ok((await apps.locator('.tr-apps-name').count()) === 3, 'Show all: every one');

  // Change her code.
  const box = page.locator('.tr-weblink');
  await box.getByRole('button', { name: 'Change code' }).click();
  const input = box.locator('input');
  await input.fill('da');
  await box.getByRole('button', { name: 'Save code' }).click();
  ok(/3 to 40 characters/.test(await box.locator('.tr-error').innerText()), 'too short: says so');
  await input.fill('PatQuinn');
  await box.getByRole('button', { name: 'Save code' }).click();
  await page.waitForTimeout(400);
  ok(/already has that code/.test(await box.locator('.tr-error').innerText()), "someone else's code: taken");
  await input.fill('dana-fides');
  await box.getByRole('button', { name: 'Save code' }).click();
  await page.waitForTimeout(500);
  ok(await page.getByTestId('weblink').innerText() === 'https://fidesinsurancegroup.com/?ref=dana-fides', 'new code, new link');
  db = await state(page);
  ok(db.profiles.find(p => p.id === DANA.id).ref_code === 'dana-fides', 'saved');
  await shot(page, `${SHOTS}/02-new-code.png`);
  ok(errs(page).length === 0, 'no errors: ' + errs(page).join(' | '));
  await page.close();

  // Morgan (BIG): no Fides website link.
  const big = base();
  big.recruit_applications = [];
  page = await open(MORGAN, big, '/team/pace');
  await page.locator('.tr-appts-sidebar').getByRole('button', { name: 'Recruits', exact: true }).click();
  await page.waitForTimeout(1500);
  ok(await page.locator('.tr-weblink').count() === 0 && await page.locator('.tr-apps').count() === 0, 'BIG: no website link, no applications box');
  await page.close();
} catch (e) {
  failures++; console.log('FAIL (crash)', e.message.split('\n')[0]);
} finally {
  await closeBrowser(); srv.close();
}
if (failures) { console.log(`${failures} FAILED`); process.exit(1); }
console.log('\nALL APPLICATION CHECKS PASSED');

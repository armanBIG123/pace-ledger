// The Quoter (Elite Financial Services): an EFS agent quotes final expense
// and term from carrier data (made-up carriers here: fixtures/quoter/
// sample.json), answers a condition's questions, checks a carrier's own
// application, compares; Big Insurance Network's people don't have it; a
// super admin loads a data file in Carrier data.
// Usage: node tests/flows/quoter.mjs (after tests/tools/build-app.mjs; npm test runs it all)
import fs from 'node:fs';
import path from 'node:path';
import { serve, openApp, shot, closeBrowser, OUT, APP, HERE } from '../tools/browser.mjs';
const [dist = APP, shotsArg] = process.argv.slice(2);
const SHOTS = shotsArg || path.join(OUT, 'shots/quoter');
fs.rmSync(SHOTS, { recursive: true, force: true });
const { srv, url } = await serve(dist);
let failures = 0;
const ok = (c, m) => { if (c) console.log('ok', m); else { failures++; console.log('FAIL', m); } };

const sample = JSON.parse(fs.readFileSync(path.join(HERE, 'fixtures/quoter/sample.json'), 'utf8'));
const MORGAN = { id: '11111111-1111-1111-1111-111111111111', email: 'morgan@example.com' };
const JORDAN = { id: '22222222-2222-2222-2222-222222222222', email: 'jordan@example.com' };
const ELLIS = { id: 'e2e2e2e2-e2e2-e2e2-e2e2-e2e2e2e2e2e2', email: 'ellis@example.com' };
const off = { today: false, clients: false, calendar: false, growth: false, team: false };
const on = { today: true, clients: true, calendar: true, growth: true, team: true };
const base = () => ({
  solar_systems: [
    { id: 's-big', short_name: 'BIG', name: 'Big Insurance Network', email_name: 'Big Insurance Network', activity_tools_default: true, contracting: true, quoter: false, tool_defaults: on },
    { id: 's-efs', short_name: 'EFS', name: 'Elite Financial Services', email_name: 'Elite Financial Services', activity_tools_default: false, contracting: false, quoter: true, tool_defaults: off,
      writing_carriers: ['Newbridge Term', 'Newbridge Final Expense', 'AFLAC', 'CICA', 'AMAM'] },
  ],
  profiles: [
    { id: MORGAN.id, display_name: 'Morgan Lee', role: 'super_admin', solar_system_id: 's-big', created_at: '2025-06-01T00:00:00Z', hierarchy_tier: 'EVC', tools: {} },
    { id: JORDAN.id, display_name: 'Jordan Ellis', role: 'advisor', solar_system_id: 's-big', manager_id: MORGAN.id, created_at: '2026-06-20T00:00:00Z', hierarchy_tier: 'SA', tools: {} },
    { id: ELLIS.id, display_name: 'Ellis Vaughn', role: 'advisor', solar_system_id: 's-efs', manager_id: null, created_at: '2026-11-24T00:00:00Z', hierarchy_tier: 'UA', tools: {},
      npn: '87654321', carrier_writing_numbers: { 'Sample Life': 'SL-4410' } },
  ],
  quoter_data: [
    ...sample.products.map(p => ({ kind: 'product', id: p.id, data: p, active: true, updated_at: '2026-12-01T15:00:00Z' })),
    { kind: 'catalog', id: 'conditions', data: { items: sample.conditions }, active: true, updated_at: '2026-12-01T15:00:00Z' },
    { kind: 'catalog', id: 'medications', data: { items: sample.medications }, active: true, updated_at: '2026-12-01T15:00:00Z' },
  ],
  contracting_settings: [{ id: true, enabled: true, paused: false, agreement_version: 'BIG-IAA-2026.1', docuseal_template_id: 12345 }],
  org_directory: [], audit_log: [], person_contacts: [], documents: [], important_links: [], announcements: [], challenges: [],
  licensing_progress: [], person_flags: [], entity_profiles: [], entity_checks: [],
});
// Like the migration: super admins load and turn products on or off.
const SETUP = `window.__PL_SETUP = function (PL) {
  PL.rpc.challenge_board = () => [];
  PL.rpc.pl_quoter_load = a => {
    const me = PL.db.profiles.find(p => p.id === PL.user.id);
    if (!me || me.role !== 'super_admin') throw new Error('not_allowed');
    PL.loads = (PL.loads || []).concat([a.p_bundle]);
    (a.p_bundle.products || []).forEach(p => {
      const row = PL.db.quoter_data.find(r => r.kind === 'product' && r.id === p.id);
      if (row) row.data = p; else PL.db.quoter_data.push({ kind: 'product', id: p.id, data: p, active: true, updated_at: new Date().toISOString() });
    });
    return { products: (a.p_bundle.products || []).length, conditions: (a.p_bundle.conditions || []).length, medications: (a.p_bundle.medications || []).length };
  };
  PL.rpc.pl_quoter_product = a => {
    const row = PL.db.quoter_data.find(r => r.kind === 'product' && r.id === a.p_id);
    if (a.p_remove) PL.db.quoter_data = PL.db.quoter_data.filter(r => r !== row); else row.active = a.p_active;
    return { id: a.p_id };
  };
};`;
const open = (who, opts = {}) => openApp(url, { user: who, db: opts.db || base(), factors: [] }, { width: 1280, height: 900, init: [SETUP], ...opts });
const text = async (page, sel) => (await page.locator(sel).first().innerText()).replace(/\s+/g, ' ');
const rows = page => page.locator('.tr-q-list > .tr-q-row');

try {
  // ---- 1. An EFS agent: Contracting, the Quoter and Resources ----
  let page = await open(ELLIS);
  await page.locator('.tr-home').waitFor({ timeout: 15000 });
  const nav = await text(page, 'header');
  ok(/Contracting/.test(nav) && /Quoter/.test(nav) && /Resources/.test(nav), 'tabs: Contracting, Quoter, Resources');
  ok(!/\bToday\b|\bClients\b|\bCalendar\b/.test(nav) && /\bGrowth\b/.test(nav), 'no activity tools (Growth only for promotion guidelines): ' + nav);
  await page.getByRole('button', { name: 'Quoter', exact: true }).first().click();
  await page.locator('.tr-quoter').waitFor();
  ok(new URL(page.url()).pathname === '/quoter', 'the Quoter has its own address');
  ok(await page.getByRole('tab', { name: 'Final Expense' }).getAttribute('aria-selected') === 'true' && await page.getByRole('tab', { name: 'Term' }).count() === 1, 'Final Expense and Term');
  await page.getByRole('button', { name: 'Get quote' }).click();
  ok(/Pick male or female/.test(await text(page, '.tr-q-results')), 'says what is missing');

  // ---- 2. A healthy 67-year-old: Level, cheapest first, only their carriers ----
  await page.getByRole('radio', { name: 'Male', exact: true }).click();
  await page.locator('.tr-q-form select').nth(1).selectOption('AZ');
  await page.getByLabel('Age', { exact: true }).fill('67');
  await page.getByLabel('Feet').fill('5'); await page.getByLabel('Inches').fill('10'); await page.getByLabel('Weight in pounds').fill('180');
  await page.locator('.tr-q-form input').first().fill('20000');
  await page.getByRole('button', { name: 'Get quote' }).click();
  await rows(page).first().waitFor();
  ok(/Male, age 67, Arizona, \$20,000/.test(await text(page, '.tr-q-summary')), 'summary: Male, age 67, Arizona, $20,000');
  ok(await rows(page).count() === 1 && /Sample Life.*Example Final Expense.*Level NT.*\$93\.50/.test(await text(page, '.tr-q-list > .tr-q-row')), 'Sample Life: Level NT at $93.50');
  ok(/Only carriers I'm appointed with \(1 hidden\)/.test(await text(page, '.tr-q-mine')), 'only their carriers (Example Mutual hidden)');
  await page.locator('.tr-q-mine input').uncheck();
  ok(await rows(page).count() === 2 && /Example Mutual/.test(await text(page, '.tr-q-list > .tr-q-row:nth-child(2)')), 'all carriers: Example Mutual too, after');
  ok(/You don't have a writing number for Example Mutual yet/.test(await text(page, '.tr-q-list > .tr-q-row:nth-child(2)')), 'says they are not appointed there');
  await shot(page, path.join(SHOTS, '1-quotes.png'));

  // ---- 3. Insulin: Refer, Why?, then the questions ----
  await page.getByPlaceholder('Add a medication').fill('lant');
  ok(/Insulin glargine\s*Lantus/.test(await text(page, '#tr-q-med-list')), 'finds insulin glargine by its brand');
  await page.getByRole('option', { name: /Insulin glargine/ }).click();
  ok(/Usually for Diabetes/.test(await text(page, '.tr-q-items')), 'says what it is usually for');
  const first = page.locator('.tr-q-list > .tr-q-row').filter({ hasText: 'Sample Life' });
  ok(/Refer: more answers could change this/.test(await first.innerText()), 'Sample Life: Refer until the diabetes answers are in');
  await first.getByRole('button', { name: 'Why?' }).click();
  const why = page.locator('.tr-q-why');
  ok(/Diabetes: How old were they when insulin started\?/.test(await why.innerText()) && /Diabetes: Latest A1c\?/.test(await why.innerText()), 'Why: the two questions that could change it');
  await shot(page, path.join(SHOTS, '2-why.png'));
  await why.getByRole('button', { name: 'Answer' }).first().click();
  const ask = page.locator('.tr-q-ask');
  ok(/How old were they when insulin started\?/.test(await ask.innerText()), 'opens on that question');
  await ask.locator('input[type=number]').fill('45');
  await ask.getByRole('button', { name: 'Next' }).click();
  ok(/Latest A1c\?/.test(await ask.innerText()), 'then the next one');
  await shot(page, path.join(SHOTS, '3-question.png'));
  await ask.getByRole('button', { name: 'Under 8' }).click();
  await ask.waitFor({ state: 'detached' });
  const settled = (await first.innerText()).replace(/\s+/g, ' ');
  ok(/Graded NT.*\$130\.50/.test(settled) && !/Refer/.test(settled), 'insulin at 45: Graded NT at $130.50, settled: ' + settled);
  ok(/Diabetes\s*3 of 4 answered/.test(await text(page, '.tr-q-items')), 'Diabetes: 3 of 4 answered');

  // ---- 4. The carrier's own application ----
  await first.getByRole('button', { name: /Enhanced underwriting/ }).click();
  const enh = page.locator('.tr-q-enh');
  await enh.getByRole('button', { name: 'No to all remaining' }).click();
  ok(/3 of 3 answered/.test(await enh.innerText()) && /Graded NT at \$130\.50 a month/.test(await enh.innerText()), 'all No: Graded NT stays');
  await enh.locator('.tr-q-enh-q').first().getByRole('button', { name: 'Yes' }).click();
  const knocked = (await enh.locator('.tr-q-enh-result').innerText());
  ok(/Declined: Application: yes to “In a hospital or nursing home\?”/.test(knocked), 'yes to a knockout: declined, as you go: ' + knocked);
  await shot(page, path.join(SHOTS, '4-enhanced.png'));
  await enh.getByRole('button', { name: 'Check underwriting' }).click();
  ok(await rows(page).count() === 1 && /Not eligible \(1\)/.test(await text(page, '.tr-q-results')), 'Sample Life moves to Not eligible');
  await page.locator('.tr-q-out summary').click();
  ok(/In a hospital or nursing home/.test(await text(page, '.tr-q-out')), 'with the reason');

  // ---- 5. Term ----
  await page.getByRole('button', { name: /Clear everything/ }).click();
  await page.getByRole('tab', { name: 'Term' }).click();
  ok(/Term length/.test(await text(page, '.tr-q-form')) && /Risk class/.test(await text(page, '.tr-q-form')), 'term: term length and risk class');
  await page.getByRole('radio', { name: 'Male', exact: true }).click();
  await page.locator('.tr-q-form select').nth(2).selectOption('TX');
  await page.getByLabel('Age', { exact: true }).fill('40');
  await page.locator('.tr-q-or input').first().fill('250000');
  await page.getByRole('button', { name: 'Get quote' }).click();
  await rows(page).first().waitFor();
  ok(/Sample Term.*Preferred Plus NT.*\$280\.00/.test(await text(page, '.tr-q-list')), 'Sample Term: Preferred Plus NT at $280.00');
  await page.locator('.tr-q-or input').nth(1).fill('200');
  ok(/\$[\d,]+ coverage/.test(await text(page, '.tr-q-list')) && /\/mo budget/.test(await text(page, '.tr-q-summary')), 'a monthly budget: the coverage it buys');
  ok(page.errors.length === 0, 'no errors: ' + page.errors.join(' | '));
  await page.close();

  // ---- 6. On a phone ----
  page = await open(ELLIS, { width: 390, height: 844, mobile: true, path: '/quoter' });
  await page.locator('.tr-quoter').waitFor({ timeout: 15000 });
  await page.getByRole('radio', { name: 'Female' }).click();
  await page.locator('.tr-q-form select').nth(1).selectOption('AZ');
  await page.getByLabel('Age', { exact: true }).fill('72');
  await page.locator('.tr-q-or input').first().fill('10000');
  await page.getByRole('button', { name: 'Get quote' }).click();
  await rows(page).first().waitFor();
  const wide = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  ok(wide, 'phone: nothing wider than the screen');
  await page.locator('.tr-q-results').scrollIntoViewIfNeeded();
  await shot(page, path.join(SHOTS, '5-phone.png'));
  await page.close();

  // ---- 7. Big Insurance Network: no Quoter ----
  page = await open(JORDAN, { path: '/quoter' });
  await page.locator('header').waitFor({ timeout: 15000 });
  await page.waitForTimeout(800);
  ok(!/Quoter/.test(await text(page, 'header')), 'BIG advisor: no Quoter tab');
  ok(await page.locator('.tr-quoter').count() === 0 && new URL(page.url()).pathname !== '/quoter', '/quoter goes to their home screen');
  await page.close();

  // ---- 8. A super admin: Carrier data ----
  page = await open(MORGAN, { path: '/quoter' });
  await page.locator('.tr-quoter').waitFor({ timeout: 15000 });
  await page.getByRole('button', { name: 'Carrier data' }).click();
  const data = page.locator('.tr-q-data');
  await data.locator('.tr-q-loaded li').first().waitFor();
  ok(await data.locator('.tr-q-loaded li').count() === 3 && /3 conditions and 3 medications/.test(await data.innerText()), 'lists the 3 products, conditions and medications');
  ok(/never goes in PaceLedger's code, which is public/.test(await data.innerText()), 'says where the data is kept');
  const broken = { format: 'paceledger-quoter/1', products: [{ ...sample.products[0], id: 'Bad Id', classes: [] }] };
  await page.setInputFiles('#tr-q-file', { name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(broken)) });
  await data.locator('.tr-q-check').waitFor();
  ok(/Fix these before loading/.test(await data.innerText()) && await data.getByRole('button', { name: 'Load it' }).count() === 0, 'a broken file: the problems, and no Load button');
  const more = { format: 'paceledger-quoter/1', products: [{ ...sample.products[0], id: 'sample-fe-two', product: 'Second Plan' }] };
  await page.setInputFiles('#tr-q-file', { name: 'second-plan.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(more)) });
  await data.getByText('Products: Sample Life Second Plan').waitFor();
  ok(/Products: Sample Life Second Plan/.test(await data.innerText()), 'a good file: what it holds');
  await shot(page, path.join(SHOTS, '6-carrier-data.png'));
  await data.getByRole('button', { name: 'Load it' }).click();
  await data.getByText('Loaded 1 product.').waitFor();
  ok(await data.locator('.tr-q-loaded li').count() === 4, 'now 4 products');
  ok(await page.evaluate(() => window.__PL.loads.length === 1 && window.__PL.loads[0].products[0].id === 'sample-fe-two'), 'sent the file to pl_quoter_load');
  await data.getByRole('switch', { name: /Show Example Mutual Sample Guaranteed Issue to agents/ }).dispatchEvent('click');
  await page.waitForFunction(() => window.__PL.db.quoter_data.some(r => r.id === 'example-gi' && r.active === false));
  ok(true, 'turned Example Mutual off for agents');
  ok(page.errors.length === 0, 'no errors: ' + page.errors.join(' | '));
  await page.close();
} catch (e) {
  failures++;
  console.log('FAIL', e.stack || e);
} finally {
  await closeBrowser();
  srv.close();
}
console.log(failures ? `${failures} QUOTER CHECK(S) FAILED` : 'ALL QUOTER CHECKS PASSED');
process.exit(failures ? 1 : 0);

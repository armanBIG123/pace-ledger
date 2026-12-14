// Fides Insurance Group: its own look (logo, navy and gold), dark mode,
// Home for agents (where their contracting stands, carriers the contracting
// team is working on), and the Contracting desk for the contracting team
// (a Super Manager by default, anyone with the switch on; super admins for
// every solar system that contracts on its own). Big Insurance Network's
// people keep PaceLedger's look and have no desk.
// Usage: node tests/flows/fides.mjs (after tests/tools/build-app.mjs; npm test runs it all)
import fs from 'node:fs';
import path from 'node:path';
import { serve, openApp, shot, closeBrowser, OUT, APP } from '../tools/browser.mjs';
const [dist = APP, shotsArg] = process.argv.slice(2);
const SHOTS = shotsArg || path.join(OUT, 'shots/fides');
fs.rmSync(SHOTS, { recursive: true, force: true });
const { srv, url } = await serve(dist);
let failures = 0;
const ok = (c, m) => { if (c) console.log('ok', m); else { failures++; console.log('FAIL', m); } };

const MORGAN = { id: '11111111-1111-1111-1111-111111111111', email: 'morgan@example.com' };
const JORDAN = { id: '22222222-2222-2222-2222-222222222222', email: 'jordan@example.com' };
const DANA = { id: 'f1f1f1f1-0000-4000-8000-000000000001', email: 'dana@example.com' };
const PAT = { id: 'f1f1f1f1-0000-4000-8000-000000000002', email: 'pat@example.com' };
const RILEY = { id: 'f1f1f1f1-0000-4000-8000-000000000003', email: 'riley@example.com' };
const SAM = { id: 'f1f1f1f1-0000-4000-8000-000000000004', email: 'sam@example.com' };
const CASEY = { id: 'f1f1f1f1-0000-4000-8000-000000000005', email: 'casey@example.com' };
const ELLIS = { id: 'e2e2e2e2-e2e2-e2e2-e2e2-e2e2e2e2e2e2', email: 'ellis@example.com' };
const off = { today: false, clients: false, calendar: false, growth: false, team: false };
const on = { today: true, clients: true, calendar: true, growth: true, team: true };
const CARRIERS = ['AFLAC', 'Corebridge', 'Royal Neighbors of America', 'AMAM', 'CICA', 'Mountain Life'];
const daysAgo = n => new Date(Date.now() - n * 86400000).toISOString();
const base = () => ({
  solar_systems: [
    { id: 's-big', short_name: 'BIG', name: 'Big Insurance Network', email_name: 'Big Insurance Network', activity_tools_default: true, contracting: true, quoter: false, tool_defaults: on, created_at: '2025-01-01T00:00:00Z' },
    { id: 's-efs', short_name: 'EFS', name: 'Elite Financial Services', email_name: 'Elite Financial Services', activity_tools_default: false, contracting: false, quoter: true, tool_defaults: off,
      writing_carriers: ['Newbridge Term', 'Newbridge Final Expense', 'AFLAC', 'CICA', 'AMAM'], created_at: '2026-11-01T00:00:00Z' },
    { id: 's-fides', short_name: 'FIDES', name: 'Fides Insurance Group', email_name: 'Fides Insurance Group', activity_tools_default: false, contracting: false, quoter: true, tool_defaults: off,
      writing_carriers: CARRIERS, created_at: '2026-12-10T00:00:00Z' },
  ],
  profiles: [
    { id: MORGAN.id, email: MORGAN.email, display_name: 'Morgan Lee', role: 'super_admin', solar_system_id: 's-big', created_at: '2025-06-01T00:00:00Z', hierarchy_tier: 'EVC' },
    { id: JORDAN.id, email: JORDAN.email, display_name: 'Jordan Ellis', role: 'advisor', solar_system_id: 's-big', manager_id: MORGAN.id, created_at: '2026-06-20T00:00:00Z', hierarchy_tier: 'SA' },
    { id: DANA.id, email: DANA.email, display_name: 'Dana Whitfield', role: 'super_manager', solar_system_id: 's-fides', manager_id: null, created_at: daysAgo(4), hierarchy_tier: 'FD' },
    { id: PAT.id, email: PAT.email, display_name: 'Pat Quinn', role: 'advisor', solar_system_id: 's-fides', manager_id: DANA.id, created_at: daysAgo(12), hierarchy_tier: 'UA',
      npn: '12345678', carrier_writing_numbers: { AFLAC: 'AF-1001' } },
    { id: RILEY.id, email: RILEY.email, display_name: 'Riley Park', role: 'advisor', solar_system_id: 's-fides', manager_id: DANA.id, created_at: daysAgo(20), hierarchy_tier: 'UA' },
    { id: SAM.id, email: SAM.email, display_name: 'Sam Ortiz', role: 'advisor', solar_system_id: 's-fides', manager_id: DANA.id, created_at: daysAgo(2), hierarchy_tier: 'UA', npn: '55501234' },
    { id: CASEY.id, email: CASEY.email, display_name: 'Casey Bell', role: 'advisor', solar_system_id: 's-fides', manager_id: DANA.id, created_at: daysAgo(3), hierarchy_tier: 'UA', tools: { desk: true } },
    { id: ELLIS.id, email: ELLIS.email, display_name: 'Ellis Vaughn', role: 'advisor', solar_system_id: 's-efs', manager_id: null, created_at: '2026-11-24T00:00:00Z', hierarchy_tier: 'UA', npn: '87654321' },
  ].map(p => ({ tools: {}, ...p })),
  person_contacts: [{ user_id: PAT.id, phone: '5125550147' }],
  licensing_progress: [{ user_id: PAT.id, profile_submitted_on: daysAgo(9).slice(0, 10) }, { user_id: RILEY.id, course_started_on: daysAgo(18).slice(0, 10) }],
  carrier_requests: [
    { user_id: PAT.id, carrier: 'Corebridge', status: 'requested', note: null, updated_at: daysAgo(3) },
    { user_id: PAT.id, carrier: 'CICA', status: 'declined', note: 'Prior decline in 2024', updated_at: daysAgo(4) },
  ],
  desk_notes: [],
  org_directory: [], audit_log: [], documents: [], important_links: [], person_flags: [], entity_profiles: [], entity_checks: [], quoter_data: [],
  announcements: [{ id: 'an-1', title: 'Welcome to Fides', body: 'Your contracting team is here to help.', created_at: '2026-12-10T15:00:00Z', created_by: DANA.id, created_by_name: 'Dana Whitfield',
    starts_at: '2026-12-10T15:00:00Z', ends_at: '2099-01-01T00:00:00Z', ended_at: null, must_confirm: false }],
});
// The desk's functions, worked out from the mock database the way the
// migration does (20261214170000_contracting_desk.sql).
const SETUP = `window.__PL_SETUP = function (PL) {
  const me = () => PL.db.profiles.find(p => p.id === PL.user.id);
  const sysOf = id => PL.db.solar_systems.find(s => s.id === id);
  const deskOk = sys => {
    const m = me(), s = sysOf(sys);
    if (!m || !s || s.contracting !== false) return false;
    if (m.role === 'super_admin') return true;
    const t = m.tools || {};
    return m.solar_system_id === sys && (t.desk === true || (t.desk === undefined && m.role === 'super_manager'));
  };
  const row = id => {
    const p = PL.db.profiles.find(x => x.id === id);
    const m = PL.db.profiles.find(x => x.id === p.manager_id);
    const lp = { ...(PL.db.licensing_progress.find(r => r.user_id === id) || {}) }; delete lp.user_id;
    const dn = (PL.db.desk_notes || []).find(r => r.user_id === id);
    const c = (PL.db.person_contacts || []).find(r => r.user_id === id);
    return { id: p.id, name: p.display_name, email: p.email, role: p.role, joined: p.created_at, manager: m ? m.display_name : null, phone: c ? c.phone : null, npn: p.npn || null,
      numbers: p.carrier_writing_numbers || {}, progress: lp,
      requests: Object.fromEntries(PL.db.carrier_requests.filter(r => r.user_id === id).map(r => [r.carrier, { status: r.status, note: r.note, at: r.updated_at }])),
      note: dn ? dn.note : null, note_at: dn ? dn.updated_at : null };
  };
  PL.rpc.pl_desk_board = a => {
    if (!deskOk(a.p_system)) throw new Error('not_allowed');
    return PL.db.profiles.filter(p => p.solar_system_id === a.p_system && p.role !== 'super_admin')
      .sort((x, y) => x.display_name.toLowerCase() < y.display_name.toLowerCase() ? -1 : 1).map(p => row(p.id));
  };
  PL.rpc.pl_desk_carrier = a => {
    const p = PL.db.profiles.find(x => x.id === a.p_user);
    if (!p || !deskOk(p.solar_system_id)) throw new Error('not_allowed');
    if (!(sysOf(p.solar_system_id).writing_carriers || []).includes(a.p_carrier)) throw new Error('bad_carrier');
    const number = (a.p_number || '').trim();
    if (a.p_status === 'appointed' && !number) throw new Error('number_required');
    PL.db.carrier_requests = PL.db.carrier_requests.filter(r => !(r.user_id === p.id && r.carrier === a.p_carrier));
    const nums = { ...(p.carrier_writing_numbers || {}) };
    if (a.p_status === 'appointed') nums[a.p_carrier] = number; else delete nums[a.p_carrier];
    p.carrier_writing_numbers = nums;
    if (['requested', 'pending', 'declined'].includes(a.p_status)) PL.db.carrier_requests.push({ user_id: p.id, carrier: a.p_carrier, status: a.p_status, note: a.p_note || null, updated_at: new Date().toISOString() });
    PL.deskCalls = (PL.deskCalls || []).concat([a]);
    return row(p.id);
  };
  PL.rpc.pl_desk_update = a => {
    const p = PL.db.profiles.find(x => x.id === a.p_user);
    if (!p || !deskOk(p.solar_system_id)) throw new Error('not_allowed');
    const c = a.p_changes || {};
    if ('npn' in c) { if (c.npn && !/^[0-9]{4,10}$/.test(c.npn)) throw new Error('bad_npn'); p.npn = c.npn || null; }
    if ('profile_submitted_on' in c) {
      let lp = PL.db.licensing_progress.find(r => r.user_id === p.id);
      if (!lp) { lp = { user_id: p.id }; PL.db.licensing_progress.push(lp); }
      lp.profile_submitted_on = c.profile_submitted_on;
    }
    if ('note' in c) { PL.db.desk_notes = (PL.db.desk_notes || []).filter(r => r.user_id !== p.id); if (c.note) PL.db.desk_notes.push({ user_id: p.id, note: c.note, updated_at: new Date().toISOString() }); }
    PL.deskUpdates = (PL.deskUpdates || []).concat([a]);
    return row(p.id);
  };
  PL.rpc.challenge_board = () => [];
};`;
const open = (who, opts = {}) => openApp(url, { user: who, db: opts.db || base(), factors: [] }, { width: 1280, height: 900, init: [SETUP], ...opts });
const text = async (page, sel) => (await page.locator(sel).first().innerText()).replace(/\s+/g, ' ');
const html = page => page.evaluate(() => ({ brand: document.documentElement.dataset.brand || null, theme: document.documentElement.dataset.theme || null, title: document.title }));
const tab = (page, name) => page.locator('header').getByRole('button', { name, exact: true }).first();

try {
  // ---- 1. A Fides agent: Fides' look, Home first ----
  let page = await open(PAT);
  await page.locator('.tr-home').waitFor({ timeout: 15000 });
  let h = await html(page);
  ok(h.brand === 'fides' && h.title === 'Fides Insurance Group', 'Fides colors and tab title: ' + JSON.stringify(h));
  ok(await page.locator('header .tr-brand-logo').count() === 1 && /FIDES\s*Insurance Group/i.test(await text(page, 'header .tr-brand')), 'the Fides badge and name in the header');
  ok(await page.locator('header').getByLabel('Fides Insurance Group').count() === 1, 'the header names Fides Insurance Group for screen readers');
  ok(await page.evaluate(() => getComputedStyle(document.querySelector('.tr-root')).getPropertyValue('--brass').trim().toUpperCase()) === '#C8A04A', 'Fides gold');
  ok(new URL(page.url()).pathname === '/home', 'opens on /home');
  const nav = await text(page, 'header');
  ok(/Home/.test(nav) && /Contracting/.test(nav) && /Quoter/.test(nav) && /Resources/.test(nav), 'tabs: Home, Contracting, Quoter, Resources: ' + nav);
  ok(!/Contracting desk|\bDesk\b/.test(nav) && !/\bToday\b|\bClients\b|\bGrowth\b/.test(nav), 'no desk, no activity tools');
  const home = await text(page, '.tr-home');
  ok(/^Fides Insurance Group Good (morning|afternoon|evening), Pat\./i.test(home), 'hello, with Fides above it: ' + home.slice(0, 80));
  await page.locator('.tr-home-ring').waitFor();
  ok(await page.locator('.tr-home-ring').getAttribute('aria-label') === '7 of 7 steps done', 'a ring: 7 of 7 steps (one carrier on file)');
  const ct = await text(page, '.tr-home-contracting');
  ok(/Your contracting Licensed and appointed\. Keep adding carriers\./i.test(ct), 'licensed and appointed, keep adding carriers: ' + ct);
  ok(/1 of 6 carriers appointed · 1 in progress with the contracting team/.test(ct), '1 of 6 appointed, 1 in progress (a decline isn’t)');
  ok(/Welcome to Fides/.test(home), 'MegaPhone shows on Home');
  const jumps = (await page.locator('.tr-home-action strong').allInnerTexts()).join('|');
  ok(jumps === 'Quote a client|Contracting|Resources|Chat', 'Jump to: ' + jumps);
  await shot(page, `${SHOTS}/01-agent-home.png`);
  // the contracting card opens Contracting, with where each carrier stands
  await page.locator('.tr-home-contracting').click();
  await page.locator('.tr-my-contracting').waitFor();
  ok(new URL(page.url()).pathname === '/contracting', 'the card opens Contracting');
  await page.locator('.tr-lic-carrier-requested').waitFor({ timeout: 5000 });
  const chips = (await page.locator('.tr-lic-carrier').allInnerTexts()).map(s => s.replace(/\s+/g, ' ').trim());
  ok(chips[0].startsWith('AFLAC') && /Corebridge · requested/.test(chips[1]) && /CICA · declined/.test(chips[4]) && chips[2] === 'Royal Neighbors of America', 'chips: AFLAC on file, Corebridge requested, CICA declined: ' + chips.join(', '));
  ok(await page.locator('.tr-lic-carrier-declined').getAttribute('title') === 'Prior decline in 2024', "the contracting team's note on the declined carrier");
  ok(await page.locator('.tr-lic-carrier-on').count() === 1, 'one on file');
  await shot(page, `${SHOTS}/02-agent-carriers.png`);
  // /desk isn't theirs
  await page.goto(url + '/desk');
  await page.locator('.tr-home').waitFor({ timeout: 15000 });
  ok(await page.locator('.tr-desk').count() === 0 && new URL(page.url()).pathname === '/home', '/desk → Home for an agent');
  ok(errorsOk(page), 'no errors');
  await page.close();

  // ---- 2. Dark mode: from the account menu, stays on ----
  page = await open(PAT, { width: 390, height: 844, mobile: true });
  await page.locator('.tr-home-ring').waitFor({ timeout: 15000 });
  ok(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), 'a phone: nothing off the side');
  await shot(page, `${SHOTS}/03-agent-home-phone.png`, { fullPage: true });
  await page.locator('.tr-header-account').click();
  const sw = page.getByRole('menuitemcheckbox', { name: /Dark mode/ });
  ok(await sw.getAttribute('aria-checked') === 'false', 'Dark mode: off');
  await sw.click();
  await page.waitForTimeout(200);
  h = await html(page);
  ok(h.theme === 'dark' && h.brand === 'fides', 'dark, still Fides');
  ok(await page.evaluate(() => localStorage.getItem('pl.theme')) === 'dark', 'remembered on this device');
  ok(await page.evaluate(() => getComputedStyle(document.querySelector('.tr-home-action')).backgroundColor) === 'rgb(15, 26, 36)' && await page.evaluate(() => getComputedStyle(document.querySelector('.tr-main') || document.body).color) !== 'rgb(19, 33, 46)', 'dark cards, light text');
  ok(await page.evaluate(() => document.querySelector('meta[name=theme-color]').content.toUpperCase()) !== '#13212E', 'the phone bar goes dark too');
  await page.keyboard.press('Escape');
  await shot(page, `${SHOTS}/04-agent-home-dark.png`, { fullPage: true });
  await page.reload();
  ok(await page.evaluate(() => document.documentElement.dataset.theme) === 'dark', 'dark from the first paint after a reload');
  await page.locator('.tr-home-ring').waitFor({ timeout: 15000 });
  await page.locator('.tr-header-account').click();
  await page.getByRole('menuitemcheckbox', { name: /Dark mode/ }).click();
  await page.waitForTimeout(200);
  ok((await html(page)).theme === null && await page.evaluate(() => localStorage.getItem('pl.theme')) === 'light', 'and back to light');
  ok(errorsOk(page), 'no errors');
  await page.close();

  // ---- 3. Fides' Super Manager: the Contracting desk ----
  page = await open(DANA);
  await page.locator('.tr-home').waitFor({ timeout: 15000 });
  ok(/Contracting desk/.test(await text(page, 'header')), 'a Super Manager has the Contracting desk');
  ok((await page.locator('.tr-home-action strong').allInnerTexts()).includes('Contracting desk'), 'and on Home');
  await tab(page, 'Contracting desk').click();
  await page.locator('.tr-desk-row').first().waitFor({ timeout: 15000 });
  ok(new URL(page.url()).pathname === '/desk', 'at /desk');
  ok(/in Fides Insurance Group/.test(await text(page, '.tr-desk')), 'Fides Insurance Group’s agents');
  ok(await page.locator('.tr-desk-systems').count() === 0, 'no solar system switch for a Super Manager');
  const tiles = Object.fromEntries(await page.locator('.tr-desk-tile').evaluateAll(els => els.map(e => [e.querySelector('span').textContent, +e.querySelector('strong').textContent])));
  ok(tiles.Agents === 5 && tiles['Need the desk'] === 1 && tiles['Waiting on carriers'] === 1 && tiles['Ready to submit'] === 1 && tiles['Getting licensed'] === 3 && tiles['Stalled 7+ days'] === 1,
    'tiles: 5 agents, 1 needs the desk, 1 waiting, 1 ready, 3 getting licensed, 1 stalled: ' + JSON.stringify(tiles));
  const names = await page.locator('.tr-desk-who strong').allInnerTexts();
  ok(names.join('|') === 'Casey Bell|Dana Whitfield|Pat Quinn|Riley Park|Sam Ortiz', 'everyone in Fides, A to Z: ' + names.join(', '));
  const patRow = page.locator('.tr-desk-row', { hasText: 'Pat Quinn' });
  ok(/Under Dana Whitfield/.test(await patRow.innerText()) && /Waiting on carriers/.test(await patRow.innerText()) && /1\/6/.test(await patRow.innerText()), 'Pat: under Dana, waiting on carriers, 1/6');
  const dots = await patRow.locator('.tr-desk-dot').evaluateAll(els => els.map(e => e.className.replace('tr-desk-dot tr-desk-dot-', '')));
  ok(dots.join(',') === 'appointed,requested,none,none,declined,none', 'a dot per carrier: ' + dots.join(','));
  ok(/quiet \d+ days/.test(await page.locator('.tr-desk-row', { hasText: 'Riley Park' }).innerText()), 'Riley: quiet for over a week');
  await shot(page, `${SHOTS}/05-desk.png`, { fullPage: true });
  // filters and search
  await page.locator('.tr-desk-chip', { hasText: 'Ready to submit' }).click();
  ok((await page.locator('.tr-desk-who strong').allInnerTexts()).join() === 'Sam Ortiz', 'Ready to submit: Sam');
  await page.locator('.tr-desk-chip', { hasText: 'Stalled 7+ days' }).click();
  ok((await page.locator('.tr-desk-who strong').allInnerTexts()).join() === 'Riley Park', 'Stalled: Riley');
  await page.locator('.tr-desk-chip', { hasText: 'Everyone' }).click();
  await page.getByLabel('Find an agent').fill('5550');
  ok((await page.locator('.tr-desk-who strong').allInnerTexts()).join() === 'Sam Ortiz', 'search by NPN');
  await page.getByLabel('Find an agent').fill('');
  // export
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export' }).click()]);
  const csv = fs.readFileSync(await dl.path(), 'utf8');
  ok(/^contracting-FIDES-\d{4}-\d{2}-\d{2}\.csv$/.test(dl.suggestedFilename()), 'a CSV: ' + dl.suggestedFilename());
  ok(/Agent,Email,Phone,Upline,Joined,NPN,Profile submitted,Where they are,Appointed,AFLAC,Corebridge/.test(csv) && /Pat Quinn,pat@example\.com,\(512\) 555-0147,Dana Whitfield,.*,12345678,.*,Waiting on carriers,1 of 6,AF-1001,Requested,,,Declined,/.test(csv), 'one row each, a column per carrier');

  // ---- 4. Working Pat: a carrier appointed, another requested, a note ----
  await patRow.click();
  const panel = page.locator('.tr-desk-agent');
  await panel.waitFor();
  ok(/Pat Quinn/.test(await panel.innerText()) && /Waiting on carriers · 1 of 6 carriers · under Dana Whitfield/.test((await panel.innerText()).replace(/\s+/g, ' ')), 'Pat’s panel');
  ok(await panel.locator('a[href="tel:5125550147"]').count() === 1 && await panel.locator('a[href="mailto:pat@example.com"]').count() === 1, 'call, text or email Pat');
  ok(await page.locator('#tr-desk-npn').inputValue() === '12345678' && /Submitted/.test(await text(page, '.tr-desk-field:nth-child(2)')), 'NPN and profile submitted');
  // appointed with no number: says so
  const core = panel.locator('.tr-desk-carrier', { hasText: 'Corebridge' });
  ok(/Requested .* ago|Requested [A-Z][a-z]{2} \d+/.test(await core.innerText()), 'Corebridge: requested, with the day');
  await core.locator('select').selectOption('appointed');
  await core.getByRole('button', { name: 'Save' }).click();
  ok(/Type the writing number to mark it appointed\./.test(await core.locator('.tr-error').innerText()), 'appointed needs the writing number');
  await core.getByLabel('Corebridge writing number').fill('CB-7788');
  await core.getByRole('button', { name: 'Save' }).click();
  await page.waitForFunction(() => (window.__PL.db.profiles.find(p => p.display_name === 'Pat Quinn').carrier_writing_numbers || {}).Corebridge === 'CB-7788');
  await page.waitForTimeout(300);
  ok(/2 of 6 carriers/.test(await text(page, '.tr-desk-agent .tr-subtitle')), 'now 2 of 6');
  ok(await page.evaluate(() => !window.__PL.db.carrier_requests.some(r => r.carrier === 'Corebridge')), 'the request is done with');
  const rna = panel.locator('.tr-desk-carrier', { hasText: 'Royal Neighbors of America' });
  await rna.locator('select').selectOption('requested');
  await rna.getByLabel('Royal Neighbors of America note the agent sees').fill('Sent Dec 14');
  await rna.getByRole('button', { name: 'Save' }).click();
  await page.waitForFunction(() => window.__PL.db.carrier_requests.some(r => r.carrier === 'Royal Neighbors of America' && r.status === 'requested' && r.note === 'Sent Dec 14'));
  ok(true, 'Royal Neighbors: requested, with a note for Pat');
  await page.locator('#tr-desk-note').fill('Waiting on E&O certificate');
  await page.getByRole('button', { name: 'Save note' }).click();
  await page.locator('.tr-desk-saved').waitFor();
  ok(await page.evaluate(() => (window.__PL.db.desk_notes[0] || {}).note) === 'Waiting on E&O certificate', 'the team note saves');
  await shot(page, `${SHOTS}/06-desk-agent.png`);
  await page.getByRole('button', { name: 'Close' }).click();
  ok(/2\/6/.test(await patRow.innerText()), 'the list keeps up: 2/6');

  // ---- 5. Sam: NPN fixed, profile marked submitted ----
  await page.locator('.tr-desk-row', { hasText: 'Sam Ortiz' }).click();
  await page.locator('#tr-desk-npn').fill('12');
  await page.locator('.tr-desk-field').first().getByRole('button', { name: 'Save' }).click();
  ok(/An NPN is 4 to 10 digits\./.test(await text(page, '.tr-desk-agent .tr-error')), 'a short NPN: says so');
  await page.locator('#tr-desk-npn').fill('55501299');
  await page.locator('.tr-desk-field').first().getByRole('button', { name: 'Save' }).click();
  await page.locator('.tr-desk-saved').waitFor();
  await page.getByRole('button', { name: 'Mark submitted today' }).click();
  await page.getByRole('button', { name: 'Clear' }).waitFor();
  ok(/Needs the desk/.test(await text(page, '.tr-desk-agent .tr-subtitle')), 'Sam: submitted, now the desk’s to work');
  await page.getByRole('button', { name: 'Close' }).click();
  ok(errorsOk(page), 'no errors');
  await page.close();

  // ---- 5b. The desk on a phone ----
  page = await open(DANA, { width: 390, height: 844, mobile: true });
  await page.locator('.tr-home').waitFor({ timeout: 15000 });
  await page.goto(url + '/desk');
  await page.locator('.tr-desk-row').first().waitFor({ timeout: 15000 });
  ok(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), 'the desk on a phone: nothing off the side');
  await shot(page, `${SHOTS}/07-desk-phone.png`, { fullPage: true });
  await page.locator('.tr-desk-row', { hasText: 'Pat Quinn' }).click();
  await page.locator('.tr-desk-agent').waitFor();
  ok(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), "an agent's card on a phone");
  await shot(page, `${SHOTS}/08-desk-agent-phone.png`);
  ok(errorsOk(page), 'no errors');
  await page.close();

  // ---- 6. Pat sees it on Home and Contracting ----
  {
    const db = base();
    db.profiles.find(p => p.id === PAT.id).carrier_writing_numbers = { AFLAC: 'AF-1001', Corebridge: 'CB-7788' };
    db.carrier_requests = [{ user_id: PAT.id, carrier: 'Royal Neighbors of America', status: 'requested', note: 'Sent Dec 14', updated_at: new Date().toISOString() }];
    page = await open(PAT, { db });
    await page.locator('.tr-home-ring').waitFor({ timeout: 15000 });
    ok(/2 of 6 carriers appointed · 1 in progress with the contracting team/.test(await text(page, '.tr-home-contracting')), 'Pat’s Home: 2 of 6, 1 in progress');
    await page.close();
  }

  // ---- 7. Someone on the contracting team with the switch on ----
  page = await open(CASEY);
  await page.locator('.tr-home').waitFor({ timeout: 15000 });
  await tab(page, 'Contracting desk').click();
  await page.locator('.tr-desk-row').first().waitFor({ timeout: 15000 });
  ok(await page.locator('.tr-desk-row').count() === 5, 'an agent with the desk switch on works the desk');
  await page.close();

  // ---- 8. A super admin: every solar system that contracts on its own; PaceLedger's look ----
  page = await open(MORGAN);
  await page.locator('button:visible', { hasText: 'Today' }).first().waitFor({ timeout: 15000 });
  h = await html(page);
  ok(h.brand === null && h.title === 'PaceLedger' && /PaceLedger/.test(await text(page, 'header .tr-brand')), 'Big Insurance Network: PaceLedger’s look');
  await tab(page, 'Contracting desk').click();
  await page.locator('.tr-desk-systems').waitFor({ timeout: 15000 });
  const sys = await page.locator('.tr-desk-systems [role=tab]').allInnerTexts();
  ok(sys.join('|') === 'Elite Financial Services|Fides Insurance Group', 'switch between EFS and Fides (not Big Insurance Network): ' + sys.join(', '));
  await page.locator('.tr-desk-row').first().waitFor();
  ok(await page.getByRole('tab', { name: 'Fides Insurance Group' }).getAttribute('aria-selected') === 'true' && await page.locator('.tr-desk-row').count() === 5, 'starts on Fides');
  await page.getByRole('tab', { name: 'Elite Financial Services' }).click();
  await page.locator('.tr-desk-row', { hasText: 'Ellis Vaughn' }).waitFor();
  ok(await page.locator('.tr-desk-row').count() === 1, 'EFS: Ellis');
  ok(errorsOk(page), 'no errors');
  await page.close();

  // ---- 9. Big Insurance Network's agent: no desk ----
  page = await open(JORDAN);
  await page.locator('button:visible', { hasText: 'Today' }).first().waitFor({ timeout: 15000 });
  ok(!/Contracting desk/.test(await text(page, 'header')) && (await html(page)).brand === null, 'no desk, PaceLedger’s look');
  await page.close();
} catch (e) { failures++; console.log('FAIL (crash)', e.stack); }
await closeBrowser(); srv.close();
console.log(failures ? `${failures} FAILED` : 'ALL FIDES FLOWS PASSED');
process.exit(failures ? 1 : 0);

function errorsOk(page) {
  const bad = (page.errors || []).filter(e => !/not mocked|Failed to load resource|ERR_/i.test(e));
  if (bad.length) console.log('   errors:', bad.slice(0, 3).join(' | '));
  return !bad.length;
}

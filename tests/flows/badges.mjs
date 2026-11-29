// Badges: the shelf on Growth → My path (earned, and how close you are to
// the rest), badge wins in Team wins, and the badges on someone's card in
// the Org Chart.
// Usage: node tests/flows/badges.mjs (after tests/tools/build-app.mjs; npm test runs it all)
import fs from 'node:fs';
import path from 'node:path';
import { serve, openApp, shot, closeBrowser, OUT, APP } from '../tools/browser.mjs';
const [dist = APP, shotsArg] = process.argv.slice(2);
const SHOTS = shotsArg || path.join(OUT, 'shots/badges');
fs.rmSync(SHOTS, { recursive: true, force: true });
const { srv, url } = await serve(dist);
let failures = 0;
const ok = (c, m) => { if (c) console.log('ok', m); else { failures++; console.log('FAIL', m); } };

const MORGAN = { id: '11111111-1111-1111-1111-111111111111', email: 'morgan@example.com' };
const JORDAN = { id: '22222222-2222-2222-2222-222222222222', email: 'jordan@example.com' };
const RILEY = { id: '44444444-4444-4444-4444-444444444444', email: 'riley@example.com' };
const now = Date.now(), D = 864e5, H = 36e5;
const iso = ms => new Date(ms).toISOString();
const P = (id, name, role, tier, manager = MORGAN.id) => ({ id, display_name: name, role, solar_system_id: 's-big', manager_id: role === 'super_admin' ? null : manager, created_at: '2026-06-01T00:00:00Z', hierarchy_tier: tier, activity_tools: null, email: null });
const PEOPLE = [P(MORGAN.id, 'Morgan Lee', 'super_admin', 'EVC'), P(JORDAN.id, 'Jordan Ellis', 'advisor', 'FA'), P(RILEY.id, 'Riley Park', 'advisor', 'SA')];
const db = () => ({
  profiles: PEOPLE,
  org_directory: PEOPLE.map(p => ({ id: p.id, display_name: p.display_name, role: p.role, manager_id: p.manager_id, hierarchy_tier: p.hierarchy_tier })),
  solar_systems: [{ id: 's-big', short_name: 'BIG', name: 'Big Insurance Network', activity_tools_default: true }],
  wins: [
    { id: 'w1', user_id: JORDAN.id, kind: 'badge', occurred_at: iso(now - 2 * H), detail: { badge: 'first_appointment', ref: '' } },
    { id: 'w2', user_id: RILEY.id, kind: 'badge', occurred_at: iso(now - 5 * H), detail: { badge: 'champion', ref: 'c1:appointments', challenge: 'BIG Bird Blitz', category: 'Appointments set', n: 41 } },
    { id: 'w3', user_id: RILEY.id, kind: 'badge', occurred_at: iso(now - 26 * H), detail: { badge: 'streak_4', ref: '' } },
  ],
  win_reactions: [],
});
const E = (badge, at, ref = '', detail = {}) => ({ badge, ref, name: badge, detail, earned_at: iso(at) });
const SHELVES = {
  [JORDAN.id]: { earned: [E('first_appointment', now - 2 * H), E('licensed', now - 9 * D), E('promotion', now - 8 * D, 'FA', { tier: 'FA' })],
    progress: { best_week: 12, this_week: 12, streak: 1, first30: 4, first30_days_left: 25, tier: 'FA' } },
  [RILEY.id]: { earned: [E('first_appointment', now - 90 * D), E('ten_in_30', now - 80 * D), E('first_sale', now - 70 * D), E('club_33', now - 40 * D),
    E('streak_4', now - 26 * H), E('promotion', now - 60 * D, 'FA'), E('promotion', now - 20 * D, 'SA'),
    E('champion', now - 5 * H, 'c1:appointments', { challenge: 'BIG Bird Blitz', category: 'Appointments set' }), E('champion', now - 50 * D, 'c0:recruits', { challenge: 'October Sprint' })], progress: null },
  [MORGAN.id]: { earned: [E('promotion', now - 400 * D, 'EVC')], progress: null },
};
const SETUP = `window.__PL_SETUP = function (PL) {
  const shelves = ${JSON.stringify(SHELVES)};
  PL.rpc.badge_shelf = a => { const id = a.p_user || PL.user.id; const s = shelves[id]; if (!s) return null; return id === PL.user.id ? s : { ...s, progress: null }; };
};`;
const open = (who, p = '/', opts = {}) => openApp(url, { user: who, db: db(), factors: [] }, { width: 1280, height: 900, init: [SETUP], path: p, ...opts });
const text = async (page, sel) => (await page.locator(sel).first().innerText()).replace(/\s+/g, ' ');
const errorsOk = page => {
  const bad = page.errors.filter(e => !/not mocked|Failed to load resource|ERR_/.test(e));
  if (bad.length) console.log(bad.join('\n'));
  return !bad.length;
};

try {
  // ---- 1. My path: the shelf ----
  let page = await open(JORDAN, '/growth');
  await page.locator('.tr-badges').waitFor({ timeout: 15000 });
  await page.waitForTimeout(500);
  const shelf = await text(page, '.tr-badges');
  ok(/Badges 3 of 9/.test(shelf) && /Earned automatically from what you log/.test(shelf), 'Badges, 3 of 9: ' + shelf.slice(0, 80));
  const tile = async name => text(page, `.tr-badge:has(.tr-badge-name:text-is("${name}"))`);
  ok(/First appointment Earned \w{3} \d+/.test(await tile('First appointment')) && await page.locator('.tr-badge-on').count() === 3, 'earned ones, with the day');
  ok(/Field Associate Promotion · \w{3} \d+/.test(await tile('Field Associate')), 'a promotion shows the level reached');
  ok(/10 in 30 4 of 10 · 25 days left/.test(await tile('10 in 30')), '10 in 30: 4 of 10, 25 days left');
  ok(/33 Club Best week: 12 of 33 · this week 12/.test(await tile('33 Club')), '33 Club: best week and this week');
  ok(/4-week streak 1 of 4 weeks in a row/.test(await tile('4-week streak')), 'the streak so far');
  ok(/First sale Make your first sale\./.test(await tile('First sale')) && /Challenge champion Finish 1st in a challenge\./.test(await tile('Challenge champion')), 'the rest say how to earn them');
  ok(await page.locator('.tr-badge-bar').count() === 3, 'bars for the ones with a count');
  await page.locator('.tr-badges').scrollIntoViewIfNeeded();
  await shot(page, `${SHOTS}/01-my-path.png`);
  ok(errorsOk(page), 'no errors');
  await page.close();

  // ---- 2. Team wins ----
  page = await open(JORDAN);
  await page.locator('.tr-wins').waitFor({ timeout: 15000 });
  await page.waitForTimeout(800);
  const wins = await text(page, '.tr-wins');
  ok(/You set your first appointment! First appointment/.test(wins), 'your first appointment, with its badge: ' + wins);
  ok(/Riley Park won BIG Bird Blitz \(Appointments set\)! Champion/.test(wins), 'a challenge won');
  await page.close();
  page = await open(MORGAN);
  await page.locator('.tr-wins').waitFor({ timeout: 15000 });
  await page.waitForTimeout(800);
  ok(/Jordan Ellis set their first appointment!/.test(await text(page, '.tr-wins')), 'others read "their"');
  await page.close();

  // ---- 3. Someone's card in the Org Chart ----
  page = await open(MORGAN, '/team/org');
  await page.locator('button', { hasText: /^Solar system$/ }).first().click({ timeout: 15000 });
  await page.getByRole('button', { name: 'Riley Park: show milestones' }).click({ timeout: 15000 });
  await page.locator('.tr-badge-row').waitFor({ timeout: 5000 });
  const row = await text(page, '.tr-badge-row');
  ok(/First appointment 10 in 30 First sale 33 Club 4-week streak Senior Associate Challenge champion ×2/.test(row), 'Riley’s badges on her card: ' + row);
  ok(/×2/.test(await page.locator('.tr-badge-chip', { hasText: 'Challenge champion' }).getAttribute('title')), 'twice a champion');
  ok(!/Licensed/.test(row), 'only what she has');
  await shot(page, `${SHOTS}/02-org-card.png`);
  await page.getByRole('button', { name: 'Close' }).first().click();
  await page.getByRole('button', { name: 'Jordan Ellis: show milestones' }).click();
  await page.waitForTimeout(600);
  ok(/First appointment Licensed Field Associate/.test(await text(page, '.tr-badge-row')), 'Jordan’s: ' + await text(page, '.tr-badge-row'));
  ok(errorsOk(page), 'no errors');
  await page.close();

  // ---- 4. Phone ----
  page = await open(JORDAN, '/growth', { width: 390, height: 844, mobile: true });
  await page.locator('.tr-badges').waitFor({ timeout: 15000 });
  await page.locator('.tr-badges').scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  ok(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), 'fits a phone');
  await shot(page, `${SHOTS}/03-phone.png`);
  await page.close();

  // ---- 5. Before the database update: no shelf, nothing breaks ----
  page = await openApp(url, { user: JORDAN, db: db(), factors: [] }, { width: 1280, height: 900, path: '/growth' });
  await page.locator('.tr-growth').waitFor({ timeout: 15000 });
  await page.waitForTimeout(1200);
  ok(await page.locator('.tr-badges').count() === 0, 'no shelf until it’s in');
  await page.close();
} catch (e) {
  failures++;
  console.log('FAIL', e.stack || e);
} finally {
  await closeBrowser();
  srv.close();
}
console.log(failures ? `${failures} FAILED` : 'ALL BADGE TESTS PASSED');
process.exit(failures ? 1 : 0);

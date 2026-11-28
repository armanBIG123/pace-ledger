// The office TV (/tv): the live board for a TV or meeting screen. The
// challenge standings, this week's top 3, Team wins, a celebration when a
// new win posts, the screen kept awake, full screen, and getting there from
// the account menu.
// Usage: node tests/flows/tv.mjs (after tests/tools/build-app.mjs; npm test runs it all)
import fs from 'node:fs';
import path from 'node:path';
import { serve, openApp, shot, closeBrowser, OUT, APP } from '../tools/browser.mjs';
const [dist = APP, shotsArg] = process.argv.slice(2);
const SHOTS = shotsArg || path.join(OUT, 'shots/tv');
fs.rmSync(SHOTS, { recursive: true, force: true });
const { srv, url } = await serve(dist);
let failures = 0;
const ok = (c, m) => { if (c) console.log('ok', m); else { failures++; console.log('FAIL', m); } };

const MORGAN = { id: '11111111-1111-1111-1111-111111111111', email: 'morgan@example.com' };
const JORDAN = { id: '22222222-2222-2222-2222-222222222222', email: 'jordan@example.com' };
const LEE = { id: '77777777-7777-7777-7777-777777777777', email: 'lee@example.com' };
const now = Date.now(), H = 36e5, D = 864e5, M = 6e4;
const iso = ms => new Date(ms).toISOString();
const P = (id, name, role = 'advisor', sys = 's-big') => ({ id, display_name: name, role, solar_system_id: sys, manager_id: role === 'super_admin' ? null : MORGAN.id, created_at: '2026-06-01T00:00:00Z', hierarchy_tier: 'SA', activity_tools: null });
const PEOPLE = [P(MORGAN.id, 'Morgan Lee', 'super_admin'), P(JORDAN.id, 'Jordan Ellis'), P('a2', 'Taylor Reed'), P('a4', 'Avery Cole'), P('a5', 'Riley Park'), P('a6', 'Dana Brooks', 'manager'), P(LEE.id, 'Lee Tran', 'advisor', 's-bhb')];
const blitz = (over = {}) => ({
  id: 'c1', title: 'BIG Bird Blitz', tagline: 'Close out November strong.', metrics: ['appointments', 'recruits'], theme: 'thanksgiving', solar_system_id: 's-big',
  starts_at: iso(now - 2 * D), ends_at: iso(now + 2 * D + 4 * H + 13 * M), show_until: iso(now + 9 * D), ...over,
});
const W = (id, user_id, kind, ago, detail = {}) => ({ id, user_id, kind, occurred_at: iso(now - ago), detail, created_at: iso(now - ago) });
const db = (challenges = [blitz()]) => ({
  profiles: PEOPLE,
  org_directory: PEOPLE.map(p => ({ id: p.id, display_name: p.display_name, role: p.role, manager_id: p.manager_id })),
  solar_systems: [{ id: 's-big', short_name: 'BIG', name: 'Big Insurance Network', activity_tools_default: true },
    { id: 's-bhb', short_name: 'BHB', name: 'Big Huge Business', activity_tools_default: false }],
  challenges,
  wins: [W('w1', 'a5', 'sale', 20 * M), W('w2', 'a6', 'recruit', 2 * H, { name: 'Sam Ortiz' }), W('w3', 'a4', 'licensed', 26 * H), W('w4', 'a2', 'promotion', 3 * D, { tier: 'SA' })],
  win_reactions: [],
  // booked today (one a follow-up, which doesn't count) and yesterday
  appointments: [
    { id: 'ap1', user_id: JORDAN.id, created_at: iso(now - 5 * M), is_follow_up: false },
    { id: 'ap2', user_id: 'a2', created_at: iso(now - 9 * M), is_follow_up: false },
    { id: 'ap3', user_id: 'a2', created_at: iso(now - 7 * M), is_follow_up: true },
  ],
});
const R = (metric, place, user_id, display_name, n, people) => ({ metric, place, user_id, display_name, n, people });
const BOARD = [
  R('appointments', 1, 'a2', 'Taylor Reed', 14, 9), R('appointments', 2, JORDAN.id, 'Jordan Ellis', 11, 9), R('appointments', 3, MORGAN.id, 'Morgan Lee', 9, 9),
  R('recruits', 1, 'a6', 'Dana Brooks', 3, 5), R('recruits', 2, 'a4', 'Avery Cole', 2, 5), R('recruits', 3, 'a5', 'Riley Park', 1, 5),
];
const T = (category, user_id, display_name, n) => ({ category, user_id, display_name, n });
const TOP3 = [T('pace', 'a2', 'Taylor Reed', 31), T('pace', JORDAN.id, 'Jordan Ellis', 24), T('pace', 'a5', 'Riley Park', 18),
  T('sales', 'a5', 'Riley Park', 3), T('sales', 'a4', 'Avery Cole', 1), T('recruits', 'a6', 'Dana Brooks', 2)];
// The server side, and a browser that records the wake lock and full screen.
const SETUP = `window.__PL_SETUP = function (PL) {
  PL.rpc.challenge_board = () => ${JSON.stringify(BOARD)};
  PL.rpc.weekly_top3 = () => { PL.top3Asked = (PL.top3Asked || 0) + 1; return ${JSON.stringify(TOP3)}; };
  PL.rpc.post_due_wins = () => null;
};
window.__wake = [];
Object.defineProperty(navigator, 'wakeLock', { value: { request: async t => { window.__wake.push(t); return { release: async () => { window.__wake.push('released'); } }; } } });
window.__full = 0;
Element.prototype.requestFullscreen = async function () { window.__full++; };`;
const open = (who, data = db(), opts = {}) => openApp(url, { user: who, db: data, factors: [] }, { width: 1920, height: 1080, init: [SETUP], path: '/tv', ...opts });
const text = async (page, sel) => (await page.locator(sel).first().innerText()).replace(/\s+/g, ' ');
const errorsOk = page => {
  const bad = page.errors.filter(e => !/not mocked|Failed to load resource|ERR_/.test(e));
  if (bad.length) console.log(bad.join('\n'));
  return !bad.length;
};
const newWin = (page, row) => page.evaluate(r => { window.__PL.db.wins.push(r); window.__PL.realtime('wins', 'INSERT', r); }, row);

try {
  // ---- 1. From the account menu ----
  let page = await openApp(url, { user: MORGAN, db: db(), factors: [] }, { width: 1280, height: 900, init: [SETUP] });
  await page.locator('button:visible', { hasText: 'Today' }).first().waitFor({ timeout: 15000 });
  await page.locator('.tr-header-account').click();
  await page.locator('#tr-acct-menu').getByRole('menuitem', { name: 'Office TV' }).click();
  await page.locator('.tv').waitFor({ timeout: 15000 });
  ok(new URL(page.url()).pathname === '/tv', 'Office TV in the account menu opens /tv');
  await page.close();

  // ---- 2. The board ----
  page = await open(MORGAN);
  await page.locator('.tv-chal').waitFor({ timeout: 15000 });
  await page.waitForTimeout(800);
  const top = await text(page, '.tv-top');
  ok(/Big Insurance Network/.test(top) && /PaceLedger · live board/.test(top) && await page.locator('.tv-logo').evaluate(i => i.complete && i.naturalWidth > 0), 'the agency, PaceLedger and the BIG logo: ' + top);
  ok(/\d{1,2}:\d{2}\s?[AP]M/.test(top) && /(Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday)/.test(top), 'a clock and the date');
  ok(/2 appointments set today/.test(top), 'how many appointments were set today (not follow-ups)');
  ok(await page.locator('.tv-booked').count() === 0, 'the ones already booked don’t pop up');
  ok(await page.locator('header.tr-header').count() === 0 && await page.locator('nav, .tr-tabs').count() === 0, 'no app header or tabs around it');
  const chal = await text(page, '.tv-chal');
  ok(/BIG Bird Blitz/.test(chal) && /Live/i.test(chal) && /2 d 4 h 1[23] m left/.test(chal), 'the challenge, live, with time left: ' + chal.slice(0, 90));
  ok(/Appointments set · 9 on the board 1 TR Taylor Reed 14 2 JE Jordan Ellis 11 3 ML Morgan Lee 9/i.test(chal), 'appointments top 3: ' + chal);
  ok(/Recruits · 5 on the board 1 DB Dana Brooks 3 2 AC Avery Cole 2 3 RP Riley Park 1/i.test(chal), 'recruits top 3');
  ok(/Winners (Mon|Tue|Wed|Thu|Fri|Sat|Sun), \w{3} \d+/.test(chal), 'when the winners are in');
  const t3 = await text(page, '.tv-top3');
  ok(/This week's top 3/.test(t3) && /Appointments set 1 TR Taylor Reed 31 2 JE Jordan Ellis 24 3 RP Riley Park 18/i.test(t3), 'this week’s top 3, appointments: ' + t3);
  ok(/Sales 1 RP Riley Park 3 2 AC Avery Cole 1/i.test(t3) && /Recruits 1 DB Dana Brooks 2/i.test(t3), 'sales and recruits');
  const feed = await text(page, '.tv-wins');
  ok(/Team wins Live/i.test(feed) && /RP Riley Park made a sale 20 min ago/.test(feed) && /Dana Brooks recruited Sam Ortiz\. Welcome to the team! 2 hr ago/.test(feed)
    && /Avery Cole is licensed and appointed/.test(feed), 'Team wins, newest first: ' + feed);
  ok(await page.locator('.tv-cele').count() === 0, 'wins already there don’t celebrate');
  const wake = await page.evaluate(() => window.__wake);
  ok(wake[0] === 'screen', 'asks to keep the screen awake');
  const fits = await page.evaluate(() => ({ over: document.documentElement.scrollHeight > innerHeight + 1 || document.documentElement.scrollWidth > innerWidth + 1 }));
  ok(!fits.over, 'fits a 1080p TV without scrolling');
  await shot(page, `${SHOTS}/01-board-1080p.png`);

  // ---- 3. A new win: on screen, big ----
  await newWin(page, W('w9', JORDAN.id, 'sale', 0));
  await page.locator('.tv-cele').waitFor({ timeout: 4000 });
  const cele = await text(page, '.tv-cele');
  ok(/Sale!/i.test(cele) && /Jordan Ellis made a sale/.test(cele), 'a new sale gets the big moment: ' + cele);
  ok(await page.locator('.tv-confetti i').count() > 20, 'with confetti');
  ok(/^JE Jordan Ellis made a sale just now/.test(await text(page, '.tv-feed li')), 'and goes to the top of Team wins');
  await page.waitForTimeout(700);
  await shot(page, `${SHOTS}/02-celebration.png`);
  // two more at once: one after the other
  await newWin(page, W('w10', 'a4', 'recruit', 0, { name: 'Chris Diaz' }));
  await newWin(page, W('w11', 'a5', 'first_sale', 0));
  ok(/\+2 more/.test(await text(page, '.tv-cele')), 'more waiting: "+2 more"');
  await page.waitForFunction(() => /New recruit!/i.test(document.querySelector('.tv-cele') ? document.querySelector('.tv-cele').innerText : ''), null, { timeout: 12000 });
  ok(/Avery Cole recruited Chris Diaz/.test(await text(page, '.tv-cele')), 'then the next one');
  await page.waitForFunction(() => /First sale!/i.test(document.querySelector('.tv-cele') ? document.querySelector('.tv-cele').innerText : ''), null, { timeout: 12000 });
  ok(/Riley Park made their first sale!/.test(await text(page, '.tv-cele')), 'and the next');
  await page.locator('.tv-cele').waitFor({ state: 'detached', timeout: 12000 });
  ok(true, 'then the board again');
  // an old win showing up late, and last week's winners: no celebration
  await newWin(page, W('w12', 'a6', 'sale', 3 * H));
  await newWin(page, W('w13', MORGAN.id, 'winners', 0, { week_start: '2026-11-21', week_end: '2026-11-27', pace: [{ user_id: 'a2', name: 'Taylor Reed', n: 33 }] }));
  await page.waitForTimeout(700);
  ok(await page.locator('.tv-cele').count() === 0, 'a win from hours ago, or the weekly winners, just join the list');
  ok((await page.evaluate(() => window.__PL.top3Asked)) >= 2, 'the top 3 refreshes after a win');

  // ---- 4. Full screen and the tools tucking away ----
  await page.mouse.move(1800, 40);
  await page.getByRole('button', { name: 'Full screen' }).click();
  ok((await page.evaluate(() => window.__full)) === 1, 'Full screen asks the browser for full screen');
  await page.waitForTimeout(4500);
  ok(await page.locator('.tv.tv-idle').count() === 1, 'after a few still seconds the pointer and buttons hide');
  await page.mouse.move(900, 500);
  await page.waitForTimeout(200);
  ok(await page.locator('.tv.tv-idle').count() === 0, 'moving the mouse brings them back');
  ok(await page.getByRole('link', { name: 'Back to PaceLedger' }).getAttribute('href') === '/', 'Back goes to PaceLedger');
  ok(errorsOk(page), 'no errors');
  await page.close();

  // ---- 5. Someone books an appointment: a note along the bottom ----
  page = await open(MORGAN, db(), { clock: true });
  await page.locator('.tv-chal').waitFor({ timeout: 15000 });
  await page.waitForTimeout(800);
  const asked = await page.evaluate(() => window.__PL.calls.filter(c => c.rpc === 'challenge_board').length);
  await page.evaluate(u => { window.__PL.db.appointments.push({ id: 'ap9', user_id: u, created_at: new Date(Date.now() + 1000).toISOString(), is_follow_up: false }); }, JORDAN.id);
  await page.clock.fastForward(61000);
  await page.locator('.tv-booked').waitFor({ timeout: 5000 });
  ok(/Jordan Ellis just set an appointment/.test(await text(page, '.tv-booked')), 'a note: ' + await text(page, '.tv-booked'));
  ok(/3 appointments set today/.test(await text(page, '.tv-top')), 'and the count goes up');
  ok((await page.evaluate(() => window.__PL.calls.filter(c => c.rpc === 'challenge_board').length)) > asked, 'and the challenge board refreshes');
  await shot(page, `${SHOTS}/06-booked.png`);
  await page.clock.fastForward(7000);
  await page.waitForTimeout(300);
  ok(await page.locator('.tv-booked').count() === 0, 'then it goes');
  // three at once from different people: one note
  await page.evaluate(() => { const t = Date.now() + 1000; [['ap10', 'a4'], ['ap11', 'a5'], ['ap12', 'a6']].forEach(([id, u], i) => window.__PL.db.appointments.push({ id, user_id: u, created_at: new Date(t + i).toISOString(), is_follow_up: false })); });
  await page.clock.fastForward(61000);
  await page.locator('.tv-booked').waitFor({ timeout: 5000 });
  ok(/Avery, Riley and 1 other just set 3 appointments/.test(await text(page, '.tv-booked')), 'several: ' + await text(page, '.tv-booked'));
  ok(errorsOk(page), 'no errors');
  await page.close();

  // ---- 6. No challenge on: the top 3 and Team wins ----
  page = await open(JORDAN, db([]));
  await page.locator('.tv-top3').waitFor({ timeout: 15000 });
  await page.waitForTimeout(800);
  ok(await page.locator('.tv-chal').count() === 0, 'no challenge panel without a challenge');
  await shot(page, `${SHOTS}/03-no-challenge.png`);
  await page.close();
  // winners showing
  page = await open(JORDAN, db([blitz({ starts_at: iso(now - 9 * D), ends_at: iso(now - 2 * H), show_until: iso(now + 5 * D) })]));
  await page.locator('.tv-chal').waitFor({ timeout: 15000 });
  await page.waitForTimeout(600);
  ok(/Final results/i.test(await text(page, '.tv-chal')) && /That's a wrap/.test(await text(page, '.tv-chal')), 'after it ends: final results');
  await page.close();

  // ---- 7. A laptop and a phone ----
  page = await open(MORGAN, db(), { width: 1366, height: 768 });
  await page.locator('.tv-chal').waitFor({ timeout: 15000 });
  await page.waitForTimeout(600);
  await shot(page, `${SHOTS}/04-laptop.png`);
  ok(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), 'a laptop: fits across');
  await page.close();
  page = await open(MORGAN, db(), { width: 390, height: 844, mobile: true });
  await page.locator('.tv-chal').waitFor({ timeout: 15000 });
  await page.waitForTimeout(600);
  ok(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), 'a phone: one column, nothing off the side');
  await shot(page, `${SHOTS}/05-phone.png`, { fullPage: true });
  await page.close();

  // ---- 8. Without activity tools: no board ----
  page = await open(LEE);
  await page.locator('.tr-my-contracting').waitFor({ timeout: 15000 });
  ok(await page.locator('.tv').count() === 0 && new URL(page.url()).pathname === '/contracting', 'without activity tools /tv opens their usual Contracting');
  await page.locator('.tr-header-account').click();
  ok(!/Office TV/.test(await page.locator('#tr-acct-menu').innerText()), 'and no Office TV in their menu');
  await page.close();
} catch (e) {
  failures++;
  console.log('FAIL', e.stack || e);
} finally {
  await closeBrowser();
  srv.close();
}
console.log(failures ? `${failures} FAILED` : 'ALL TV TESTS PASSED');
process.exit(failures ? 1 : 0);

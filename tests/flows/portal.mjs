// A solar system's own web address for the same site (Fides:
// portal.fidesinsurancegroup.com, solar_systems.app_url): the sign-in page
// wears Fides' look there; links people share go to the solar system's
// address; Google and Zoom finish on big-pace-ledger.com (the address
// Google approved) in a new tab. Big Insurance Network's people keep
// PaceLedger's look wherever they sign in.
// The test server is 127.0.0.1, so window.__PL_HOST stands in the portal's address.
// Usage: node tests/flows/portal.mjs (after tests/tools/build-app.mjs; npm test runs it all)
import fs from 'node:fs';
import path from 'node:path';
import { serve, openApp, shot, closeBrowser, OUT, APP } from '../tools/browser.mjs';
const [dist = APP, shotsArg] = process.argv.slice(2);
const SHOTS = shotsArg || path.join(OUT, 'shots/portal');
fs.rmSync(SHOTS, { recursive: true, force: true });
const { srv, url } = await serve(dist);
let failures = 0;
const ok = (c, m) => { if (c) console.log('ok', m); else { failures++; console.log('FAIL', m); } };

const PORTAL = 'https://portal.fidesinsurancegroup.com';
const MORGAN = { id: '11111111-1111-1111-1111-111111111111', email: 'morgan@example.com' };
const JORDAN = { id: '22222222-2222-2222-2222-222222222222', email: 'jordan@example.com' };
const PAT = { id: 'f1f1f1f1-0000-4000-8000-000000000002', email: 'pat@example.com' };
const off = { today: false, clients: false, calendar: false, growth: false, team: false };
const on = { today: true, clients: true, calendar: true, growth: true, team: true };
const base = () => ({
  solar_systems: [
    { id: 's-big', short_name: 'BIG', name: 'Big Insurance Network', email_name: 'Big Insurance Network', activity_tools_default: true, contracting: true, quoter: false, tool_defaults: on, app_url: null, created_at: '2025-01-01T00:00:00Z' },
    { id: 's-fides', short_name: 'FIDES', name: 'Fides Insurance Group', email_name: 'Fides Insurance Group', activity_tools_default: false, contracting: false, quoter: true, tool_defaults: off,
      writing_carriers: ['AFLAC', 'CICA'], app_url: PORTAL, created_at: '2026-12-10T00:00:00Z' },
  ],
  profiles: [
    { id: MORGAN.id, email: MORGAN.email, display_name: 'Morgan Lee', role: 'super_admin', solar_system_id: 's-big', created_at: '2025-06-01T00:00:00Z', hierarchy_tier: 'EVC', tools: {} },
    { id: JORDAN.id, email: JORDAN.email, display_name: 'Jordan Ellis', role: 'advisor', solar_system_id: 's-big', manager_id: MORGAN.id, created_at: '2026-06-20T00:00:00Z', hierarchy_tier: 'SA', tools: {} },
    // Pat has the Calendar tool on, so Calendar & Zoom is in the account menu.
    { id: PAT.id, email: PAT.email, display_name: 'Pat Quinn', role: 'advisor', solar_system_id: 's-fides', manager_id: null, created_at: '2026-12-11T00:00:00Z', hierarchy_tier: 'UA', tools: { calendar: true } },
  ],
  recruit_invites: [], org_directory: [], audit_log: [], person_contacts: [], documents: [], important_links: [], announcements: [], licensing_progress: [], carrier_requests: [], challenges: [],
});
const PORTAL_HOST = `window.__PL_HOST = 'portal.fidesinsurancegroup.com';`;
// window.open is recorded, not followed.
const OPENS = `window.__opened = []; window.open = function (u, t, f) { window.__opened.push([String(u), String(t || ''), String(f || '')]); return null; };`;
const SETUP = `window.__PL_SETUP = function (PL) { PL.rpc.challenge_board = () => []; };`;
const open = (who, opts = {}) => openApp(url, { user: who, db: opts.db || base(), factors: [] }, { width: 1280, height: 900, ...opts, init: [SETUP, OPENS, ...(opts.portal ? [PORTAL_HOST] : []), ...(opts.init || [])] });
const html = page => page.evaluate(() => ({ brand: document.documentElement.dataset.brand || null, title: document.title,
  icon: (document.querySelector('link[rel="icon"]') || {}).href || null, touch: (document.querySelector('link[rel="apple-touch-icon"]') || {}).href || null }));
const text = async (page, sel) => (await page.locator(sel).first().innerText()).replace(/\s+/g, ' ');
async function inviteLink(page) {
  await page.locator('.tr-header-new').click();
  await page.getByRole('menuitem', { name: /Invite a recruit/ }).click();
  await page.getByRole('button', { name: 'Create link' }).click();
  await page.locator('.tr-intake-link-box').waitFor();
  return (await page.locator('.tr-intake-link-box').innerText()).trim();
}

try {
  // ---- 1. Signed out on the portal: Fides' sign-in ----
  let page = await open(null, { portal: true });
  await page.locator('.tr-auth-card').waitFor({ timeout: 15000 });
  let h = await html(page);
  ok(h.brand === 'fides' && h.title === 'Fides Insurance Group', 'the portal before sign-in: Fides colors and tab title');
  ok(/\/brands\/fides-badge\.png$/.test(h.icon || '') && /\/brands\/fides-touch-icon\.png$/.test(h.touch || ''), "Fides' badge as the tab icon and the home-screen icon");
  ok(await page.locator('.tr-auth-card .tr-brand-logo').count() === 1 && /FIDES\s*Insurance Group/i.test(await text(page, '.tr-auth-card .tr-brand')), 'the Fides badge and name on the sign-in card');
  ok(/The agent portal for Fides Insurance Group\./.test(await text(page, '.tr-auth-card')) && /New to Fides Insurance Group\?/.test(await text(page, '.tr-auth-card')), 'says it is the Fides agent portal');
  ok(await page.getByRole('img', { name: 'Fides Insurance Group' }).count() === 1, 'the logo has a name for screen readers');
  await shot(page, `${SHOTS}/01-portal-sign-in.png`);
  await page.close();
  page = await open(null, { portal: true, width: 390, height: 844, mobile: true });
  await page.locator('.tr-auth-card').waitFor({ timeout: 15000 });
  ok(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), 'a phone: nothing off the side');
  await shot(page, `${SHOTS}/02-portal-sign-in-phone.png`);
  await page.close();

  // ---- 2. Signed out on big-pace-ledger.com: PaceLedger's ----
  page = await open(null);
  await page.locator('.tr-auth-card').waitFor({ timeout: 15000 });
  h = await html(page);
  ok(h.brand === null && h.title === 'PaceLedger' && /PaceLedger/.test(await text(page, '.tr-auth-card .tr-brand')) && !h.touch, 'big-pace-ledger.com: PaceLedger');
  await page.close();

  // ---- 3. A Fides agent on the portal ----
  page = await open(PAT, { portal: true });
  await page.locator('.tr-home').waitFor({ timeout: 15000 });
  ok((await html(page)).brand === 'fides', 'signed in: Fides');
  let link = await inviteLink(page);
  ok(link.startsWith(`${PORTAL}/?join=`), 'their invite link: the portal (' + link.slice(0, 50) + '…)');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Close' }).click().catch(() => {});
  // Google Calendar: a new tab on big-pace-ledger.com, this page stays
  await page.locator('.tr-header-account').click();
  await page.getByRole('menuitem', { name: /Calendar & Zoom/ }).click();
  const conn = page.locator('.tr-modal-card', { hasText: 'Google Calendar' });
  await conn.waitFor();
  await conn.getByRole('button', { name: 'Connect' }).first().click();
  await page.waitForTimeout(300);
  let opened = await page.evaluate(() => window.__opened);
  ok(opened.length === 1 && opened[0][0] === `https://big-pace-ledger.com/?connect=google&for=${PAT.id}` && opened[0][1] === '_blank' && /noopener/.test(opened[0][2]),
    'Google: opens big-pace-ledger.com in a new tab, for Pat (' + JSON.stringify(opened) + ')');
  ok(new URL(page.url()).hostname === '127.0.0.1' && !/Opening…/.test(await conn.innerText()), 'the portal stays put, and the button is ready again');
  await conn.getByRole('button', { name: 'Connect' }).nth(1).click();
  await page.waitForTimeout(300);
  opened = await page.evaluate(() => window.__opened);
  ok(opened.length === 2 && opened[1][0] === `https://big-pace-ledger.com/?connect=zoom&for=${PAT.id}`, 'Zoom: the same, on big-pace-ledger.com');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.waitForTimeout(300);
  ok(await conn.isVisible(), 'coming back to the tab: still there, rechecks the connections');
  await page.keyboard.press('Escape');
  // signing out: the portal's own sign-in again
  await page.locator('.tr-header-account').click();
  await page.getByRole('menuitem', { name: /Sign out/ }).click();
  await page.locator('.tr-auth-card').waitFor({ timeout: 15000 });
  ok((await html(page)).brand === 'fides' && /Fides Insurance Group/.test(await text(page, '.tr-auth-card')), 'signed out: the Fides sign-in again');
  await page.close();

  // ---- 4. A Fides agent on big-pace-ledger.com (or in the phone app): links still go to the portal ----
  page = await open(PAT);
  await page.locator('.tr-home').waitFor({ timeout: 15000 });
  ok((await html(page)).brand === 'fides', 'Fides look on big-pace-ledger.com too');
  link = await inviteLink(page);
  ok(link.startsWith(`${PORTAL}/?join=`), 'their invite link: the portal');
  await page.close();

  // ---- 5. Big Insurance Network on the portal: their own look; links to big-pace-ledger.com ----
  page = await open(JORDAN, { portal: true });
  await page.locator('button:visible', { hasText: 'Today' }).first().waitFor({ timeout: 15000 });
  h = await html(page);
  ok(h.brand === null && h.title === 'PaceLedger' && /PaceLedger/.test(await text(page, 'header .tr-brand')), 'BIG on the portal: PaceLedger');
  link = await inviteLink(page);
  ok(link.startsWith('https://big-pace-ledger.com/?join='), 'their invite link: big-pace-ledger.com, not the portal');
  await page.close();

  // ---- 6. Handed off to big-pace-ledger.com to connect Google ----
  page = await open(null, { path: `/?connect=google&for=${PAT.id}` });
  await page.locator('.tr-auth-card').waitFor({ timeout: 15000 });
  ok(/Sign in to finish connecting Google Calendar/.test(await text(page, '.tr-auth-card')), 'big-pace-ledger.com asks them to sign in to finish connecting Google Calendar');
  await shot(page, `${SHOTS}/03-handoff-sign-in.png`);
  const errs = (page.errors || []).filter(e => !/not mocked|Failed to load resource|ERR_/i.test(e));
  ok(!errs.length, 'no errors ' + errs.slice(0, 2).join(' | '));
  await page.close();
} catch (e) { failures++; console.log('FAIL (crash)', e.stack); }
await closeBrowser(); srv.close();
console.log(failures ? `${failures} FAILED` : 'ALL PORTAL FLOWS PASSED');
process.exit(failures ? 1 : 0);

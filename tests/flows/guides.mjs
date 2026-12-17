// Growth for Fides: Group Leaders' promotion guidelines and comp schedules.
// A Super Manager names a Group Leader and sets the solar system's default;
// the Group Leader builds theirs (levels, %, what it takes, a comp schedule);
// people in the group see theirs, everyone else the default.
// Usage: node tests/flows/guides.mjs (after tests/tools/build-app.mjs; npm test runs it all)
import fs from 'node:fs';
import path from 'node:path';
import { serve, openApp, shot, closeBrowser, OUT, APP } from '../tools/browser.mjs';
const [dist = APP, shotsArg] = process.argv.slice(2);
const SHOTS = shotsArg || path.join(OUT, 'shots/guides');
fs.rmSync(SHOTS, { recursive: true, force: true });
const { srv, url } = await serve(dist);
let failures = 0;
const ok = (c, m) => { if (c) console.log('ok', m); else { failures++; console.log('FAIL', m); } };
const errorsOk = page => { const bad = page.errors.filter(e => !/not mocked|Failed to load resource|ERR_/.test(e)); if (bad.length) console.log(bad.join('\n')); return !bad.length; };

const DANA = { id: 'f1f1f1f1-0000-4000-8000-000000000001', email: 'dana@example.com' };
const LEE = { id: 'f1f1f1f1-0000-4000-8000-000000000006', email: 'lee@example.com' };
const PAT = { id: 'f1f1f1f1-0000-4000-8000-000000000002', email: 'pat@example.com' };
const SAM = { id: 'f1f1f1f1-0000-4000-8000-000000000004', email: 'sam@example.com' };
const off = { today: false, clients: false, calendar: false, growth: false, team: false };
const base = () => ({
  solar_systems: [
    { id: 's-fides', short_name: 'FIDES', name: 'Fides Insurance Group', email_name: 'Fides Insurance Group', activity_tools_default: false, contracting: false, quoter: true, tool_defaults: off,
      writing_carriers: ['AFLAC', 'Corebridge', 'CICA'], created_at: '2026-12-10T00:00:00Z' },
  ],
  profiles: [
    { id: DANA.id, email: DANA.email, display_name: 'Dana Whitfield', role: 'super_manager', solar_system_id: 's-fides', manager_id: null, created_at: '2026-12-10T00:00:00Z', hierarchy_tier: 'FD' },
    { id: LEE.id, email: LEE.email, display_name: 'Lee Brooks', role: 'manager', solar_system_id: 's-fides', manager_id: DANA.id, created_at: '2026-12-10T00:00:00Z', hierarchy_tier: 'FD' },
    { id: PAT.id, email: PAT.email, display_name: 'Pat Quinn', role: 'advisor', solar_system_id: 's-fides', manager_id: LEE.id, created_at: '2026-12-11T00:00:00Z', hierarchy_tier: 'UA' },
    { id: SAM.id, email: SAM.email, display_name: 'Sam Ortiz', role: 'advisor', solar_system_id: 's-fides', manager_id: DANA.id, created_at: '2026-12-12T00:00:00Z', hierarchy_tier: 'UA' },
  ].map(p => ({ tools: {}, ...p })),
  group_leaders: [], growth_guides: [],
  person_contacts: [], licensing_progress: [], carrier_requests: [], org_directory: [], audit_log: [], documents: [], important_links: [], person_flags: [],
  entity_profiles: [], entity_checks: [], quoter_data: [], announcements: [],
});
// The guide functions, worked out from the mock database the way
// 20261221170000_group_guides.sql does.
const SETUP = `window.__PL_SETUP = function (PL) {
  const me = () => PL.db.profiles.find(p => p.id === PL.user.id);
  const prof = id => PL.db.profiles.find(p => p.id === id);
  const adminOk = sys => { const m = me(); return !!m && (m.role === 'super_admin' || (m.role === 'super_manager' && m.solar_system_id === sys)); };
  const leaderRow = id => PL.db.group_leaders.find(l => l.user_id === id);
  const groupOf = id => { for (let p = prof(id), n = 0; p && n < 60; p = prof(p.manager_id), n++) if (leaderRow(p.id)) return p.id; return null; };
  const json = g => (g ? { intro: g.intro, link: g.link, levels: g.levels, comp: g.comp, updated_at: g.updated_at } : null);
  const guideOf = (leader, sys) => PL.db.growth_guides.find(g => (leader ? g.leader_id === leader : g.solar_system_id === sys));
  PL.rpc.pl_my_guide = () => {
    const m = me(); const lead = groupOf(m.id);
    if (lead) return { kind: 'group', leader_id: lead, leader_name: prof(lead).display_name, group_name: leaderRow(lead).group_name, guide: json(guideOf(lead)), can_edit: lead === m.id || adminOk(m.solar_system_id) };
    return { kind: 'default', leader_id: null, leader_name: null, group_name: PL.db.solar_systems.find(s => s.id === m.solar_system_id).name, guide: json(guideOf(null, m.solar_system_id)), can_edit: adminOk(m.solar_system_id) };
  };
  const list = sys => PL.db.group_leaders.filter(l => prof(l.user_id).solar_system_id === sys).map(l => ({ user_id: l.user_id, name: prof(l.user_id).display_name, group_name: l.group_name,
    has_guide: !!guideOf(l.user_id), members: PL.db.profiles.filter(p => p.id !== l.user_id && groupOf(p.id) === l.user_id).length }));
  PL.rpc.pl_group_leaders = a => { if (!adminOk(a.p_system)) throw new Error('not_allowed'); return list(a.p_system); };
  PL.rpc.pl_set_group_leader = a => {
    const who = prof(a.p_user); if (!adminOk(who.solar_system_id)) throw new Error('not_allowed');
    const name = String(a.p_group_name || '').trim().split(/ +/).join(' ');
    if (name && name.length < 2) throw new Error('bad_group_name');
    PL.db.group_leaders = PL.db.group_leaders.filter(l => l.user_id !== who.id);
    if (name) PL.db.group_leaders.push({ user_id: who.id, group_name: name }); else PL.db.growth_guides = PL.db.growth_guides.filter(g => g.leader_id !== who.id);
    return list(who.solar_system_id);
  };
  const editOk = (leader, sys) => (leader ? (leaderRow(leader) && (leader === me().id || adminOk(prof(leader).solar_system_id))) : adminOk(sys));
  PL.rpc.pl_guide_for = a => {
    if (!editOk(a.p_leader, a.p_system)) throw new Error('not_allowed');
    return { guide: json(guideOf(a.p_leader, a.p_system)), group_name: a.p_leader ? leaderRow(a.p_leader).group_name : 'Fides Insurance Group' };
  };
  const num = v => { const s = String(v === null || v === undefined ? '' : v).replace('%', '').trim(); if (!s) return null; if (!/^[0-9]{1,3}([.][0-9]{1,2})?$/.test(s) || +s > 200) throw new Error('bad_pct'); return +s; };
  PL.rpc.pl_save_guide = a => {
    if (!editOk(a.p_leader, a.p_system)) throw new Error('not_allowed');
    const g = a.p_guide || {};
    const levels = (g.levels || []).map(l => { const name = String(l.name || '').trim(); if (!name) throw new Error('level_name_required'); return { name, pct: num(l.pct), requirements: String(l.requirements || '').trim() || null }; });
    const comp = (g.comp || []).map(c => { const carrier = String(c.carrier || '').trim(); if (!carrier) throw new Error('carrier_required'); return { carrier, pcts: levels.map((_, k) => num((c.pcts || [])[k])) }; });
    const link = String(g.link || '').trim(); if (link && !/^https:[/][/]/i.test(link)) throw new Error('bad_link');
    PL.db.growth_guides = PL.db.growth_guides.filter(x => !(a.p_leader ? x.leader_id === a.p_leader : x.solar_system_id === a.p_system));
    PL.db.growth_guides.push({ leader_id: a.p_leader || null, solar_system_id: a.p_leader ? null : a.p_system, intro: String(g.intro || '').trim() || null, link: link || null, levels, comp, updated_at: new Date().toISOString() });
    return PL.rpc.pl_guide_for(a);
  };
  PL.rpc.challenge_board = () => [];
};`;
const open = (who, db, opts = {}) => openApp(url, { user: who, db, factors: [] }, { width: 1280, height: 900, init: [SETUP], ...opts });
const tab = (page, name) => page.locator('header').getByRole('button', { name, exact: true }).first();

try {
  let db = base();
  // ---- 1. Pat (an agent): Growth is there, nothing posted yet ----
  let page = await open(PAT, db);
  await page.locator('.tr-home').waitFor({ timeout: 15000 });
  ok(await tab(page, 'Growth').count() === 1 && await tab(page, 'Contracting').count() === 1, 'a Fides agent has Growth and keeps Contracting');
  await tab(page, 'Growth').click();
  await page.locator('.tr-guide').waitFor({ timeout: 15000 });
  ok(new URL(page.url()).pathname === '/growth', 'at /growth');
  const side = await page.locator('.tr-appts-sidebar').innerText();
  ok(/Promotion guidelines/.test(side) && /Comp schedule/.test(side) && !/Paycheck|Incentives|My path/.test(side), 'just the promotion guidelines and comp schedule: ' + side.replace(/\s+/g, ' '));
  ok(/No promotion guidelines posted yet/.test(await page.locator('.tr-guide').innerText()) && await page.getByRole('button', { name: 'Edit' }).count() === 0, 'nothing posted, and Pat can’t edit');
  ok(await page.locator('.tr-guide-leaders').count() === 0, 'no Group Leaders card for an agent');
  ok(errorsOk(page), 'no errors');
  await page.close();

  // ---- 2. Dana (Super Manager): names Lee a Group Leader, sets the default ----
  page = await open(DANA, db);
  await page.locator('.tr-home').waitFor({ timeout: 15000 });
  await page.goto(url + '/growth');
  const leaders = page.locator('.tr-guide-leaders');
  await leaders.waitFor({ timeout: 15000 });
  ok(/No Group Leaders yet/.test(await leaders.innerText()), 'no Group Leaders yet');
  await leaders.getByLabel('Group Leader').selectOption({ label: 'Lee Brooks' });
  await leaders.getByLabel('Group name').fill('Brooks Group');
  await leaders.getByRole('button', { name: 'Make Group Leader' }).click();
  await leaders.locator('.tr-guide-leader-list li').waitFor();
  ok(/Brooks Group/.test(await leaders.innerText()) && /Lee Brooks · 1 person under them · nothing posted yet/.test(await leaders.innerText()), 'Lee leads Brooks Group (Pat under him)');
  await leaders.getByRole('button', { name: "Edit Fides Insurance Group's default" }).click();
  await page.locator('.tr-guide-editor').waitFor();
  await page.getByLabel('Level 1 name').fill('Agent');
  await page.getByLabel('Level 1 commission %').fill('70');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.locator('.tr-guide-levels').waitFor();
  ok(await page.evaluate(() => window.__PL.db.growth_guides.some(g => g.solar_system_id === 's-fides' && g.levels[0].name === 'Agent' && g.levels[0].pct === 70)), 'the default: Agent at 70%');
  ok(errorsOk(page), 'no errors');
  db = await page.evaluate(() => window.__PL.db);
  await page.close();

  // ---- 3. Lee builds Brooks Group's ----
  page = await open(LEE, db);
  await page.locator('.tr-home').waitFor({ timeout: 15000 });
  await page.goto(url + '/growth');
  await page.locator('.tr-guide').waitFor({ timeout: 15000 });
  ok(/Brooks Group · led by Lee Brooks/.test(await page.locator('.tr-guide').innerText()), 'Lee sees his own group');
  await page.getByRole('button', { name: 'Set them up' }).click();
  await page.locator('.tr-guide-editor').waitFor();
  await page.getByLabel('Intro').fill('Promotions are reviewed on the 1st of each month.');
  await page.getByLabel('Link to your full guidelines').fill('http://drive.example.com/brooks.pdf');
  await page.getByLabel('Level 1 name').fill('Senior Agent');
  await page.getByLabel('Level 1 commission %').fill('85');
  await page.getByRole('button', { name: 'Add level' }).click();
  await page.getByLabel('Level 2 name').fill('Agent');
  await page.getByLabel('Level 2 commission %').fill('75');
  await page.getByLabel('Level 2 requirements').fill('Get licensed\n2 sales');
  await page.getByRole('button', { name: 'Move level 2 up' }).click();
  ok(await page.getByLabel('Level 1 name').inputValue() === 'Agent' && await page.getByLabel('Level 2 name').inputValue() === 'Senior Agent', 'levels reorder');
  await page.getByRole('button', { name: /Add Fides Insurance Group's carriers \(3\)/ }).click();
  await page.getByLabel('AFLAC at Agent %').fill('75');
  await page.getByLabel('AFLAC at Senior Agent %').fill('85');
  await page.getByLabel('CICA at Senior Agent %').fill('90');
  await page.getByRole('button', { name: 'Remove Corebridge' }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  ok(/starts with https/.test(await page.locator('.tr-guide-editor .tr-error').innerText()), 'an http link: says so');
  await page.getByLabel('Link to your full guidelines').fill('https://drive.example.com/brooks.pdf');
  await shot(page, `${SHOTS}/01-editor.png`, { fullPage: true });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.locator('.tr-guide-levels').waitFor();
  const saved = await page.evaluate(() => window.__PL.db.growth_guides.find(g => g.leader_id));
  ok(JSON.stringify(saved.levels) === JSON.stringify([{ name: 'Agent', pct: 75, requirements: 'Get licensed\n2 sales' }, { name: 'Senior Agent', pct: 85, requirements: null }])
    && JSON.stringify(saved.comp) === JSON.stringify([{ carrier: 'AFLAC', pcts: [75, 85] }, { carrier: 'CICA', pcts: [null, 90] }]), 'saved: 2 levels, AFLAC and CICA lined up with them: ' + JSON.stringify(saved));
  ok(errorsOk(page), 'no errors');
  db = await page.evaluate(() => window.__PL.db);
  await page.close();

  // ---- 4. Pat sees Brooks Group's; Sam sees the default ----
  page = await open(PAT, db);
  await page.locator('.tr-home').waitFor({ timeout: 15000 });
  await page.goto(url + '/growth/guide');
  await page.locator('.tr-guide-levels').waitFor({ timeout: 15000 });
  const g = (await page.locator('.tr-guide').innerText()).replace(/\s+/g, ' ');
  ok(/Brooks Group · led by Lee Brooks/.test(g) && /Promotions are reviewed/.test(g) && /1 Agent 75%/.test(g) && /Get licensed 2 sales/.test(g) && /2 Senior Agent 85%/.test(g), 'Pat: Brooks Group’s levels: ' + g);
  ok(await page.locator('a.tr-guide-link').getAttribute('href') === 'https://drive.example.com/brooks.pdf', 'and the link to the full guidelines');
  await shot(page, `${SHOTS}/02-agent-guidelines.png`, { fullPage: true });
  await page.locator('.tr-appts-sidebar').getByRole('button', { name: 'Comp schedule' }).click();
  await page.locator('table.tr-guide-comp').waitFor();
  ok(new URL(page.url()).pathname === '/growth/comp', 'at /growth/comp');
  const rows = await page.locator('table.tr-guide-comp tr').evaluateAll(trs => trs.map(tr => [...tr.children].map(c => c.textContent.trim()).join('|')));
  ok(rows.join(' / ') === 'Carrier|Agent|Senior Agent / AFLAC|75%|85% / CICA|—|90%', 'the comp schedule: ' + rows.join(' / '));
  await shot(page, `${SHOTS}/03-agent-comp.png`, { fullPage: true });
  ok(errorsOk(page), 'no errors');
  await page.close();
  page = await open(SAM, db, { width: 390, height: 844, mobile: true });
  await page.locator('.tr-home').waitFor({ timeout: 15000 });
  await page.goto(url + '/growth');
  await page.locator('.tr-guide-levels').waitFor({ timeout: 15000 });
  ok(/Fides Insurance Group/.test(await page.locator('.tr-guide').innerText()) && /Agent\s*70%/.test(await page.locator('.tr-guide-levels').innerText()), 'Sam (no group): the Fides default');
  ok(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), 'on a phone: nothing off the side');
  await shot(page, `${SHOTS}/04-default-phone.png`, { fullPage: true });
  ok(errorsOk(page), 'no errors');
  await page.close();
  // ---- 5. With Team views on (as Fides has it): one Team tab and the Org Chart ----
  {
    const db2 = base();
    db2.solar_systems[0].tool_defaults = { ...off, team: true, clients: true };
    page = await open(DANA, db2);
    await page.locator('.tr-main').waitFor({ timeout: 15000 });
    await page.goto(url + '/team');
    await page.waitForTimeout(800);
    const nav = (await page.locator('header').innerText()).replace(/\s+/g, ' ');
    ok(/\bTeam\b/.test(nav) && /Recruiting/.test(nav) && /Org Chart/.test(nav) && /Manage Team/.test(nav) && /Client Forms/.test(nav), 'Team, Recruiting, Org Chart, Client Forms, Manage Team: ' + nav);
    ok(!/Overview|Team Prospecting|Team Pace|Track Production|Profiles/.test(nav), 'no Overview, Team Prospecting, Team Pace or Profiles');
    await page.goto(url + '/team/pace');
    await page.locator('.tr-appts-sidebar').waitFor({ timeout: 15000 });
    const views = (await page.locator('.tr-appts-sidebar').innerText()).replace(/\s+/g, ' ').trim();
    ok(views === 'Recruits Licensing', 'Recruiting: just Recruits and Licensing: ' + views);
    await page.goto(url + '/team/prospecting');
    await page.waitForTimeout(800);
    ok(new URL(page.url()).pathname !== '/team/prospecting', 'an old Team Prospecting link goes elsewhere: ' + new URL(page.url()).pathname);
    ok(errorsOk(page), 'no errors');
    await page.close();
  }
} catch (e) {
  failures++;
  console.log('FAIL (crash)', e.message.split('\n')[0]);
} finally {
  await closeBrowser();
  srv.close();
}
console.log(failures ? `${failures} FAILED` : 'ALL GUIDES FLOWS PASSED');
process.exit(failures ? 1 : 0);

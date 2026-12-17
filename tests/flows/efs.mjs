// Elite Financial Services: a third solar system. Its people start without
// activity tools (Contracting, Resources and Chat), see their own
// organization's name, and contract on their own: no contracting link and
// no BIG producer agreement, straight to submitting their contracting
// profile, then a writing number from each of EFS's carriers. Super admins
// get a tab for it in Manage Team, see EFS's path in Profiles, and can move
// people there.
// Usage: node tests/flows/efs.mjs (after tests/tools/build-app.mjs; npm test runs it all)
import fs from 'node:fs';
import path from 'node:path';
import { serve, openApp, shot, closeBrowser, OUT, APP } from '../tools/browser.mjs';
const [dist = APP, shotsArg] = process.argv.slice(2);
const SHOTS = shotsArg || path.join(OUT, 'shots/efs');
fs.rmSync(SHOTS, { recursive: true, force: true });
const { srv, url } = await serve(dist);
let failures = 0;
const ok = (c, m) => { if (c) console.log('ok', m); else { failures++; console.log('FAIL', m); } };

const MORGAN = { id: '11111111-1111-1111-1111-111111111111', email: 'morgan@example.com' };
const JORDAN = { id: '22222222-2222-2222-2222-222222222222', email: 'jordan@example.com' };
const LEE = { id: '77777777-7777-7777-7777-777777777777', email: 'lee@example.com' };
const ERIN = { id: 'e1e1e1e1-e1e1-e1e1-e1e1-e1e1e1e1e1e1', email: 'erin@example.com' };
const ELLIS = { id: 'e2e2e2e2-e2e2-e2e2-e2e2-e2e2e2e2e2e2', email: 'ellis@example.com' };
const base = () => ({
  solar_systems: [
    { id: 's-big', short_name: 'BIG', name: 'Big Insurance Network', email_name: 'Big Insurance Network', activity_tools_default: true, contracting: true },
    { id: 's-bhb', short_name: 'BHB', name: 'Big Huge Business', email_name: 'Big Huge Business', activity_tools_default: false, contracting: true },
    { id: 's-efs', short_name: 'EFS', name: 'Elite Financial Services', email_name: 'Elite Financial Services', activity_tools_default: false, contracting: false,
      writing_carriers: ['Newbridge Term', 'Newbridge Final Expense', 'AFLAC', 'CICA', 'AMAM'] },
  ],
  profiles: [
    { id: MORGAN.id, display_name: 'Morgan Lee', role: 'super_admin', solar_system_id: 's-big', created_at: '2025-06-01T00:00:00Z', hierarchy_tier: 'EVC', activity_tools: null },
    { id: JORDAN.id, display_name: 'Jordan Ellis', role: 'advisor', solar_system_id: 's-big', manager_id: MORGAN.id, created_at: '2026-06-20T00:00:00Z', hierarchy_tier: 'SA', activity_tools: null },
    { id: LEE.id, display_name: 'Lee Tran', role: 'advisor', solar_system_id: 's-bhb', manager_id: null, created_at: '2026-11-02T00:00:00Z', hierarchy_tier: 'UA', activity_tools: null, npn: '12345678' },
    { id: ERIN.id, display_name: 'Erin Shaw', role: 'super_manager', solar_system_id: 's-efs', manager_id: null, created_at: '2026-11-24T00:00:00Z', hierarchy_tier: 'FD', activity_tools: null },
    { id: ELLIS.id, display_name: 'Ellis Vaughn', role: 'advisor', solar_system_id: 's-efs', manager_id: ERIN.id, created_at: '2026-11-24T00:00:00Z', hierarchy_tier: 'UA', activity_tools: null, npn: '87654321', carrier_writing_numbers: {} },
  ],
  contracting_settings: [{ id: true, enabled: true, paused: false, agreement_version: 'BIG-IAA-2026.1', docuseal_template_id: 12345 }],
  org_directory: [], audit_log: [], person_contacts: [], documents: [], important_links: [], announcements: [], challenges: [],
  licensing_progress: [], person_flags: [], entity_profiles: [], entity_checks: [],
});
const SETUP = `window.__PL_SETUP = function (PL) {
  PL.rpc.admin_update_licensing = a => {
    const p = PL.db.profiles.find(x => x.id === a.p_user);
    if (a.p_data.carrier_writing_numbers) p.carrier_writing_numbers = Object.fromEntries(Object.entries(a.p_data.carrier_writing_numbers).filter(([, v]) => v));
    return { progress: PL.db.licensing_progress.find(r => r.user_id === a.p_user) || null, npn: p.npn, fg_writing_number: p.fg_writing_number || null, carrier_writing_numbers: p.carrier_writing_numbers, licensed_at: p.licensed_at || null };
  };
  PL.rpc.move_to_solar_system = a => { PL.moved = a; const p = PL.db.profiles.find(x => x.id === a.p_person); p.solar_system_id = a.p_system; p.manager_id = null; return null; };
  PL.rpc.challenge_board = () => [];
};`;
const open = (who, db = base(), opts = {}) => openApp(url, { user: who, db, factors: [] }, { width: 1280, height: 900, init: [SETUP], ...opts });
const text = async (page, sel) => (await page.locator(sel).first().innerText()).replace(/\s+/g, ' ');

try {
  // ---- 1. Someone in EFS: Contracting, Resources and Chat; their own contracting and carriers ----
  let page = await open(ELLIS);
  await page.locator('.tr-home').waitFor({ timeout: 15000 });
  await page.getByRole('button', { name: 'Contracting', exact: true }).first().click();
  await page.locator('.tr-my-contracting').waitFor({ timeout: 15000 });
  await page.locator('.tr-lic-steps').waitFor({ timeout: 10000 });
  const nav = await text(page, 'header');
  ok(/Contracting/.test(nav) && /Resources/.test(nav) && !/\bToday\b|\bClients\b/.test(nav) && /\bGrowth\b/.test(nav), 'activity tools off: Contracting and Resources (and Growth for promotion guidelines)');
  let body = await text(page, '.tr-my-contracting');
  ok(/Your licensing and contracting steps, in one place\./.test(body), 'Contracting: their licensing and contracting steps');
  ok(!/contracting link/i.test(body) && !/producer agreement/i.test(body), 'no contracting link step, no BIG producer agreement');
  const titles = (await page.locator('.tr-lic-title').allInnerTexts()).map(t => t.replace(/\s*\(done\)$/, ''));
  ok(titles.length === 8 && titles[5] === 'Take your AML course' && titles[6] === 'Submit your contracting profile' && titles[7] === 'Get your carrier writing numbers', 'eight steps: after the NPN, the AML course, the contracting profile, then carrier writing numbers: ' + titles.join(' | '));
  ok(/5 of 8/.test(await text(page, '.tr-lic-count')), '5 of 8 done (they have their NPN)');
  await page.locator('.tr-lic-step:nth-child(6)').getByLabel('Date you passed the AML course').fill('2026-12-01');
  await page.locator('.tr-lic-step:nth-child(6)').getByRole('button', { name: 'I passed' }).click();
  await page.waitForTimeout(600);
  ok(/6 of 8/.test(await text(page, '.tr-lic-count')), 'the AML course: 6 of 8');
  const step7 = await text(page, '.tr-lic-step:nth-child(7)');
  ok(/Finish your contracting profile in SureLC/.test(step7) && await page.locator('.tr-lic-step:nth-child(7)').getByRole('button', { name: 'I submitted it' }).count() === 1, 'step 7: submit the profile, then tap I submitted it');
  const chips = await page.locator('.tr-lic-carrier').allInnerTexts();
  ok(chips.join('|') === 'Newbridge Term|Newbridge Final Expense|AFLAC|CICA|AMAM', 'step 8 lists the carriers: ' + chips.join(', '));
  await shot(page, `${SHOTS}/01-efs-contracting.png`);
  await page.locator('.tr-lic-step:nth-child(7)').getByRole('button', { name: 'I submitted it' }).click();
  await page.waitForTimeout(600);
  ok(/7 of 8/.test(await text(page, '.tr-lic-count')) && !!(await page.evaluate(id => (window.__PL.db.licensing_progress.find(r => r.user_id === id) || {}).profile_submitted_on, ELLIS.id)), 'submitted: 7 of 8');
  ok(/One from each carrier\. Add each one below as it arrives\./.test(await text(page, '.tr-lic-step:nth-child(8)')) && await page.getByRole('button', { name: 'Add them below' }).count() === 1, 'now on the writing numbers');
  // The numbers card: one per carrier, no F&G
  const card = page.locator('#tr-license-numbers');
  const labels = (await card.locator('.tr-field > span').allInnerTexts()).join('|');
  ok(labels === 'National Producer Number (NPN)|Newbridge Term writing number|Newbridge Final Expense writing number|AFLAC writing number|CICA writing number|AMAM writing number', 'a field per carrier: ' + labels);
  ok(!/F&G|Fidelity/.test(await text(page, '#tr-license-numbers')), 'no F&G field');
  await card.getByLabel('Newbridge Term writing number').fill(' NBT-1001 ');
  await card.getByLabel('AFLAC writing number').fill('AF7788');
  await card.getByRole('button', { name: 'Save' }).click();
  await page.waitForTimeout(800);
  const saved = await page.evaluate(id => window.__PL.db.profiles.find(p => p.id === id).carrier_writing_numbers, ELLIS.id);
  ok(JSON.stringify(saved) === JSON.stringify({ 'Newbridge Term': 'NBT-1001', AFLAC: 'AF7788' }), 'saved, trimmed, blanks left out: ' + JSON.stringify(saved));
  body = await text(page, '.tr-my-contracting');
  ok(/8 of 8/.test(await text(page, '.tr-lic-count')) && /You're licensed and appointed\./.test(body) && /✓ Licensed/.test(body), 'one writing number: licensed and appointed, 8 of 8');
  ok(/2 of 5 on file\. Add the rest below as they arrive\./.test(await text(page, '.tr-lic-step:nth-child(8)')), 'step 8: 2 of 5 on file');
  ok((await page.locator('.tr-lic-carrier-on').allInnerTexts()).map(t => t.replace(/\s*\(on file\)$/, '')).join('|') === 'Newbridge Term|AFLAC', 'those two ticked');
  ok(await card.getByLabel('CICA writing number').count() === 1, 'the rest stay open to add');
  await shot(page, `${SHOTS}/01b-efs-numbers.png`);
  // Your account: points to Contracting instead of an F&G field
  await page.locator('.tr-header-account').click();
  await page.locator('#tr-acct-menu').getByRole('menuitem', { name: 'My profile' }).click();
  await page.waitForTimeout(500);
  await page.locator('.tr-profile-form').waitFor();
  const acct = await text(page, '.tr-profile-form');
  ok(!/F&G writing number/.test(acct) && /One from each of your carriers\. Add them on your Contracting tab\./.test(acct), 'Your account: no F&G field; writing numbers are on Contracting');
  await page.getByRole('button', { name: 'Close' }).first().click();
  await page.locator('.tr-modal-backdrop').waitFor({ state: 'detached' });
  await page.getByRole('button', { name: /Chat|Messages/ }).first().click();
  await page.getByText('Chat rules').first().waitFor({ timeout: 10000 });
  ok(/Chat is for everyone at Elite Financial Services\./.test(await text(page, '.tr-chat-rules')), 'Chat rules name their organization');
  await page.close();

  // BHB still signs BIG's producer agreement
  page = await open(LEE);
  await page.locator('.tr-home').waitFor({ timeout: 15000 });
  await page.getByRole('button', { name: 'Contracting', exact: true }).first().click();
  await page.locator('.tr-my-contracting').waitFor({ timeout: 15000 });
  const bhb = await text(page, '.tr-my-contracting');
  ok(/Your licensing, producer agreement and contracting, in one place\./.test(bhb) && /Sign your producer agreement/.test(bhb), 'BHB: BIG’s producer agreement, as before');
  await page.getByRole('button', { name: /Chat|Messages/ }).first().click();
  await page.getByText('Chat rules').first().waitFor({ timeout: 10000 });
  ok(/Chat is for everyone at Big Huge Business\./.test(await text(page, '.tr-chat-rules')), 'and BHB’s Chat rules say Big Huge Business');
  await page.close();

  // ---- 2. A super admin: a tab for EFS, and moving someone there ----
  page = await open(MORGAN);
  await page.locator('button:visible', { hasText: 'Team & admin' }).first().click();
  await page.locator('header button:visible', { hasText: /^Manage Team$/ }).first().click();
  await page.locator('.tr-manage-table').waitFor();
  ok(await page.locator('button:visible', { hasText: /^Elite Financial Services$/ }).count() === 1, 'Manage Team: a tab for Elite Financial Services');
  await page.locator('button:visible', { hasText: /^Elite Financial Services$/ }).click();
  await page.waitForTimeout(800);
  const rows = await page.locator('.tr-manage-table tbody tr').allInnerTexts();
  ok(rows.length === 2 && rows.every(r => /Activity tools off/.test(r)) && rows.some(r => /Erin Shaw/.test(r)) && rows.some(r => /Ellis Vaughn/.test(r)),
    'its people, with activity tools off');
  ok(await page.getByRole('button', { name: /Invite a Super Manager/ }).count() >= 1, 'and Invite a Super Manager');
  await shot(page, `${SHOTS}/02-manage-efs.png`);
  await page.locator('button:visible', { hasText: /^Big Insurance Network$/ }).click();
  await page.waitForTimeout(800);
  await page.getByRole('button', { name: 'Move Jordan Ellis to another solar system' }).click();
  const menu = await text(page, '.tr-mt-move-menu');
  ok(/Big Huge Business/.test(menu) && /Elite Financial Services/.test(menu), 'moving someone: pick Big Huge Business or Elite Financial Services');
  await page.locator('.tr-mt-move-menu').getByRole('menuitem', { name: 'Elite Financial Services' }).click();
  await page.getByRole('button', { name: 'Move to EFS' }).click();
  await page.waitForFunction(() => window.__PL.moved);
  ok(await page.evaluate(() => window.__PL.moved.p_system) === 's-efs', 'Jordan moves to Elite Financial Services');
  await page.close();

  // ---- 2b. Profiles: EFS people's own path; BIG's unchanged ----
  const prof = base();
  prof.profiles.find(p => p.id === ELLIS.id).carrier_writing_numbers = { 'Newbridge Term': 'NBT-1001' };
  prof.profiles.push({ id: 'e3e3e3e3-e3e3-e3e3-e3e3-e3e3e3e3e3e3', display_name: 'Emery Cole', role: 'advisor', solar_system_id: 's-efs', manager_id: ERIN.id, created_at: '2026-11-25T00:00:00Z', hierarchy_tier: 'UA', activity_tools: null, npn: '55555555', carrier_writing_numbers: {} });
  prof.licensing_progress = [{ user_id: 'e3e3e3e3-e3e3-e3e3-e3e3-e3e3e3e3e3e3', profile_submitted_on: '2026-12-01' }];
  page = await open(MORGAN, prof, { path: '/team/profiles' });
  await page.locator('.tr-pf-row', { hasText: 'Emery Cole' }).first().waitFor({ timeout: 15000 });
  const emery = await text(page, '.tr-pf-row:has-text("Emery Cole")');
  ok(/6 of 8/.test(emery) && /Take the AML course/.test(emery), 'Profiles row: 6 of 8, now on the AML course: ' + emery);
  const jordanRow = await text(page, '.tr-pf-row:has-text("Jordan Ellis")');
  ok(/of 8/.test(jordanRow), 'BIG people keep their 8 steps: ' + jordanRow);
  await page.locator('.tr-pf-row', { hasText: 'Ellis Vaughn' }).first().click();
  await page.locator('.tr-pf-detail').waitFor();
  const detail = await text(page, '.tr-pf-detail');
  ok(/All 8 steps done/.test(detail) && !/contracting link/i.test(detail) && /Newbridge Term writing # NBT-1001/.test(detail) && /AMAM writing # Not added yet/.test(detail) && !/F&G writing #/.test(detail), 'Ellis: all 8 done, a writing # per carrier: ' + detail.slice(0, 400));
  await page.getByRole('button', { name: 'Edit steps' }).click();
  const editLabels = (await page.locator('.tr-pf-editsteps .tr-field > span').allInnerTexts()).join('|');
  ok(!/Contracting link sent|F&G/.test(editLabels) && /CICA writing number/.test(editLabels), 'Edit steps: no link date, no F&G, a field per carrier');
  await page.locator('.tr-pf-editsteps').getByLabel('CICA writing number').fill('CI-42');
  await page.getByRole('button', { name: 'Save steps' }).click();
  await page.waitForTimeout(600);
  const call = await page.evaluate(() => window.__PL.calls.filter(c => c.rpc === 'admin_update_licensing').pop());
  ok(call && JSON.stringify(call.args.p_data) === JSON.stringify({ carrier_writing_numbers: { 'Newbridge Term': 'NBT-1001', CICA: 'CI-42' } }), 'saves the whole set of carrier numbers: ' + JSON.stringify(call && call.args.p_data));
  await shot(page, `${SHOTS}/02b-profiles-efs.png`);
  await page.close();

  // ---- 3. With activity tools on, EFS's own name on a challenge (not BIG's logo) ----
  const on = base();
  on.profiles.find(p => p.id === ELLIS.id).activity_tools = true;
  const now = Date.now();
  on.challenges = [{ id: 'c-efs', title: 'Elite Sprint', tagline: null, metrics: ['appointments'], theme: 'classic', solar_system_id: 's-efs',
    starts_at: new Date(now - 864e5).toISOString(), ends_at: new Date(now + 5 * 864e5).toISOString(), show_until: new Date(now + 12 * 864e5).toISOString() }];
  page = await open(ELLIS, on);
  await page.locator('.tr-chal').waitFor({ timeout: 15000 });
  ok(/Elite Financial Services presents/i.test(await text(page, '.tr-chal-brand')) && await page.locator('.tr-chal-logo').count() === 0, 'a challenge: "Elite Financial Services presents", no BIG logo');
  await page.close();
} catch (e) { failures++; console.log('FAIL (crash)', e.stack); }
await closeBrowser(); srv.close();
console.log(failures ? `${failures} FAILED` : 'ALL EFS FLOWS PASSED');
process.exit(failures ? 1 : 0);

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
  desk_notes: [], agent_business: [], carrier_terms: [], agent_documents: [], agent_intake: [],
  org_directory: [], audit_log: [], documents: [], important_links: [], person_flags: [], entity_profiles: [], entity_checks: [], quoter_data: [],
  announcements: [{ id: 'an-1', title: 'Welcome to Fides', body: 'Your contracting team is here to help.', created_at: '2026-12-10T15:00:00Z', created_by: DANA.id, created_by_name: 'Dana Whitfield',
    starts_at: '2026-12-10T15:00:00Z', ends_at: '2099-01-01T00:00:00Z', ended_at: null, must_confirm: false }],
});
// The desk's functions, worked out from the mock database the way the
// migrations do (20261214170000_contracting_desk.sql, 20261215180000_desk_agent_details.sql).
const SETUP = `window.__PL_SETUP = function (PL) {
  const me = () => PL.db.profiles.find(p => p.id === PL.user.id);
  const sysOf = id => PL.db.solar_systems.find(s => s.id === id);
  const deskOk = sys => {
    const m = me(), s = sysOf(sys);
    if (!m || !s || s.contracting !== false) return false;
    if (m.role === 'super_admin') return true;
    const t = m.tools || {};
    return m.solar_system_id === sys && (t.desk === true || (t.desk === undefined && (m.role === 'super_manager' || m.role === 'contracting')));
  };
  // SureLC links (20261219170000_surelc_links_aml.sql): their own, or the nearest upline's.
  const sl = id => (PL.db.surelc_links || []).find(r => r.user_id === id);
  const linkFor = id => {
    for (let p = PL.db.profiles.find(x => x.id === id), n = 0; p && n < 60; p = PL.db.profiles.find(x => x.id === p.manager_id), n++) {
      const l = sl(p.id);
      if (l) return { url: l.url, from_id: p.id, from_name: p.display_name };
    }
    return null;
  };
  PL.rpc.pl_my_surelc_link = () => linkFor(PL.user.id);
  const row = id => {
    const p = PL.db.profiles.find(x => x.id === id);
    const m = PL.db.profiles.find(x => x.id === p.manager_id);
    const lp = { ...(PL.db.licensing_progress.find(r => r.user_id === id) || {}) }; delete lp.user_id;
    const dn = (PL.db.desk_notes || []).find(r => r.user_id === id);
    const c = (PL.db.person_contacts || []).find(r => r.user_id === id);
    const ab = (PL.db.agent_business || []).find(r => r.user_id === id) || {};
    const ik = (PL.db.agent_intake || []).find(x => x.user_id === p.id);
    return { id: p.id, name: p.display_name, email: p.email, role: p.role, joined: p.created_at, manager: m ? m.display_name : null, manager_id: p.manager_id || null,
      intake: ik ? { carriers: ik.carriers || null, note: ik.note || null, by: ik.requested_by_name || null, at: ik.created_at, seen_at: ik.seen_at || null, seen_by: ik.seen_by_name || null } : null,
      carriers: p.carrier_list || null, phone: c ? c.phone : null, npn: p.npn || null,
      corp_name: ab.corp_name || null, ein: ab.ein || null,
      surelc_link: (sl(id) || {}).url || null, surelc: linkFor(id),
      numbers: p.carrier_writing_numbers || {}, progress: lp,
      requests: Object.fromEntries(PL.db.carrier_requests.filter(r => r.user_id === id).map(r => [r.carrier, { status: r.status, note: r.note, at: r.updated_at }])),
      terms: Object.fromEntries((PL.db.carrier_terms || []).filter(r => r.user_id === id).map(r => [r.carrier, { pct: r.comp_pct, level: r.level, office_status: r.office_status, contracted_on: r.contracted_on || null, at: r.updated_at }])),
      level_changes: (PL.db.level_changes || []).filter(r => r.user_id === id).slice().sort((x, y) => (x.requested_on < y.requested_on ? 1 : -1)).map(r => { const o = { ...r }; delete o.user_id; return o; }),
      note: dn ? dn.note : null, note_at: dn ? dn.updated_at : null };
  };
  const putBusiness = (id, c) => {
    const cur = (PL.db.agent_business || []).find(r => r.user_id === id) || { user_id: id, corp_name: null, ein: null };
    const next = { ...cur };
    if ('corp_name' in c) { const v = String(c.corp_name || '').split(' ').filter(Boolean).join(' '); if (v && (v.length < 2 || v.length > 120)) throw new Error('bad_corp'); next.corp_name = v || null; }
    if ('ein' in c) { const d = String(c.ein || '').replace(/[^0-9]/g, ''); if (d && d.length !== 9) throw new Error('bad_ein'); next.ein = d ? d.slice(0, 2) + '-' + d.slice(2) : null; }
    PL.db.agent_business = (PL.db.agent_business || []).filter(r => r.user_id !== id);
    if (next.corp_name || next.ein) PL.db.agent_business.push(next);
    return next;
  };
  PL.rpc.pl_my_business = a => { const n = putBusiness(PL.user.id, a.p_changes || {}); return { corp_name: n.corp_name, ein: n.ein }; };
  PL.rpc.pl_desk_terms = a => {
    const p = PL.db.profiles.find(x => x.id === a.p_user);
    if (!p || !deskOk(p.solar_system_id)) throw new Error('not_allowed');
    if (!(sysOf(p.solar_system_id).writing_carriers || []).includes(a.p_carrier)) throw new Error('bad_carrier');
    const t = a.p_terms || {};
    const cur = (PL.db.carrier_terms || []).find(r => r.user_id === p.id && r.carrier === a.p_carrier) || { user_id: p.id, carrier: a.p_carrier, comp_pct: null, level: null, office_status: null };
    const next = { ...cur, updated_at: new Date().toISOString() };
    if ('pct' in t) { const v = String(t.pct || '').replace('%', '').trim(); if (v && (!/^[0-9]{1,3}([.][0-9]{1,2})?$/.test(v) || +v > 200)) throw new Error('bad_pct'); next.comp_pct = v ? +v : null; }
    if ('level' in t) next.level = String(t.level || '').trim() || null;
    if ('office_status' in t) next.office_status = String(t.office_status || '').trim() || null;
    if ('contracted_on' in t) { const v = String(t.contracted_on || ''); if (v && v > new Date().toISOString().slice(0, 10)) throw new Error('bad_contracted_on'); next.contracted_on = v || null; }
    PL.db.carrier_terms = (PL.db.carrier_terms || []).filter(r => !(r.user_id === p.id && r.carrier === a.p_carrier));
    if (next.comp_pct !== null || next.level || next.office_status || next.contracted_on) PL.db.carrier_terms.push(next);
    PL.deskTerms = (PL.deskTerms || []).concat([a]);
    return row(p.id);
  };
  // Level changes (20261220170000_contract_dates_level_changes.sql).
  const months = (sys, c) => { const r = (PL.db.carrier_rules || []).find(x => x.solar_system_id === sys && x.carrier === c); return r ? r.level_change_months : 6; };
  PL.rpc.pl_desk_rules = a => {
    if (!deskOk(a.p_system)) throw new Error('not_allowed');
    return Object.fromEntries((sysOf(a.p_system).writing_carriers || []).map(c => [c, months(a.p_system, c)]));
  };
  PL.rpc.pl_desk_set_rule = a => {
    if (!deskOk(a.p_system)) throw new Error('not_allowed');
    if (a.p_months !== null && (a.p_months < 0 || a.p_months > 60)) throw new Error('bad_months');
    PL.db.carrier_rules = (PL.db.carrier_rules || []).filter(x => !(x.solar_system_id === a.p_system && x.carrier === a.p_carrier));
    if (a.p_months !== null && a.p_months !== 6) PL.db.carrier_rules.push({ solar_system_id: a.p_system, carrier: a.p_carrier, level_change_months: a.p_months });
    return PL.rpc.pl_desk_rules({ p_system: a.p_system });
  };
  PL.rpc.pl_desk_level_change = a => {
    const p = PL.db.profiles.find(x => x.id === a.p_user);
    if (!p || !deskOk(p.solar_system_id)) throw new Error('not_allowed');
    const c = a.p_change || {};
    const today = new Date().toISOString().slice(0, 10);
    PL.db.level_changes = PL.db.level_changes || [];
    let cur = c.id ? PL.db.level_changes.find(r => r.id === c.id && r.user_id === p.id && r.carrier === a.p_carrier) : null;
    if (c.id && !cur) throw new Error('no_level_change');
    if (c.delete) { PL.db.level_changes = PL.db.level_changes.filter(r => r.id !== c.id); return row(p.id); }
    const was = cur ? cur.status : null;
    if (!cur) {
      if (!String(c.to_level || '').trim()) throw new Error('to_level_required');
      cur = { id: 'lc-' + (PL.db.level_changes.length + 1), user_id: p.id, carrier: a.p_carrier, requested_on: c.requested_on || today, from_level: String(c.from_level || '').trim() || null,
        to_level: String(c.to_level).trim(), to_pct: c.to_pct ? +c.to_pct : null, requested_by: String(c.requested_by || '').trim() || null, status: c.status || 'requested', note: String(c.note || '').trim() || null, decided_on: null };
      PL.db.level_changes.push(cur);
    } else if (c.status) cur.status = c.status;
    cur.decided_on = ['approved', 'declined'].includes(cur.status) ? (cur.decided_on || today) : null;
    cur.at = new Date().toISOString();
    if (cur.status === 'approved' && was !== 'approved') PL.rpc.pl_desk_terms({ p_user: p.id, p_carrier: a.p_carrier, p_terms: cur.to_pct !== null ? { level: cur.to_level, pct: String(cur.to_pct) } : { level: cur.to_level } });
    PL.levelCalls = (PL.levelCalls || []).concat([a]);
    return row(p.id);
  };
  PL.rpc.pl_desk_licensing = a => {
    const p = PL.db.profiles.find(x => x.id === a.p_user);
    if (!p || !deskOk(p.solar_system_id)) throw new Error('not_allowed');
    let lp = PL.db.licensing_progress.find(r => r.user_id === p.id);
    if (!lp) { lp = { user_id: p.id }; PL.db.licensing_progress.push(lp); }
    Object.entries(a.p_dates || {}).forEach(([k, v]) => { lp[k] = v || null; });
    return row(p.id);
  };
  // Import agents (supabase/functions/desk-import): set up who isn't here
  // by email; fill in desk details for who is (20261223170000_desk_signins.sql).
  PL.rpc.pl_desk_not_signed_in = a => {
    if (!deskOk(a.p_system)) throw new Error('not_allowed');
    return Object.fromEntries(PL.db.profiles.filter(p => p.solar_system_id === a.p_system && p.never_signed_in).map(p => [p.id, true]));
  };
  PL.fn['desk-import'] = body => {
    if (!deskOk(body.systemId)) { const e = new Error('not_allowed'); e.status = 403; throw e; }
    return { results: body.agents.map(ag => {
      const email = (ag.email || '').toLowerCase();
      let p = PL.db.profiles.find(x => x.email && x.email.toLowerCase() === email && x.solar_system_id === body.systemId);
      if (!p && !email) return { name: ag.name, email, result: 'skipped', reason: 'needs an email to set up their account', warnings: [] };
      const added = !p;
      if (!p) {
        p = { id: 'imp-' + PL.db.profiles.length, email, display_name: ag.name, role: 'advisor', solar_system_id: body.systemId, manager_id: null, created_at: new Date().toISOString(), hierarchy_tier: 'UA', tools: {}, never_signed_in: true };
        PL.db.profiles.push(p);
      }
      if (ag.npn) p.npn = ag.npn;
      for (const c of ag.carriers || []) if (c.number) p.carrier_writing_numbers = { ...(p.carrier_writing_numbers || {}), [c.carrier]: c.number };
      return { name: ag.name, email, result: added ? 'added' : 'updated', warnings: [] };
    }) };
  };
  // Each agent's own carriers (20261224170000_agent_carriers.sql).
  PL.rpc.pl_desk_set_carriers = a => {
    const p = PL.db.profiles.find(x => x.id === a.p_user);
    if (!p || !deskOk(p.solar_system_id)) throw new Error('not_allowed');
    const all = sysOf(p.solar_system_id).writing_carriers || [];
    let list = a.p_carriers;
    if (list) {
      if (list.some(c => !all.includes(c))) throw new Error('bad_carrier');
      list = all.filter(c => list.includes(c));
      if (!list.length) throw new Error('no_carriers');
      if (list.length === all.length) list = null;
    }
    const ids = [p.id];
    if (a.p_downline) for (let i = 0; i < ids.length; i++) PL.db.profiles.filter(x => x.manager_id === ids[i] && x.solar_system_id === p.solar_system_id && x.role !== 'super_admin').forEach(x => { if (!ids.includes(x.id)) ids.push(x.id); });
    let n = 0;
    ids.forEach(id => { const x = PL.db.profiles.find(y => y.id === id); if (JSON.stringify(x.carrier_list || null) !== JSON.stringify(list)) { x.carrier_list = list; if (id !== p.id) n++; } });
    PL.carrierCalls = (PL.carrierCalls || []).concat([a]);
    return Object.assign(row(p.id), { also_set: n });
  };
  // New agent intake and My team's contracting (20261227170000_intake_team_contracting.sql).
  PL.rpc.pl_desk_intake_seen = a => {
    const p = PL.db.profiles.find(x => x.id === a.p_user);
    if (!p || !deskOk(p.solar_system_id)) throw new Error('not_allowed');
    const i = (PL.db.agent_intake || []).find(x => x.user_id === p.id);
    if (i && !i.seen_at) { i.seen_at = new Date().toISOString(); i.seen_by_name = me().display_name; }
    return row(p.id);
  };
  PL.rpc.pl_team_contracting = () => {
    const m = me();
    const below = new Set();
    const stack = [m.id];
    while (stack.length) { const id = stack.pop(); PL.db.profiles.filter(p => p.manager_id === id).forEach(p => { if (!below.has(p.id)) { below.add(p.id); stack.push(p.id); } }); }
    return PL.db.profiles.filter(p => p.id !== m.id && p.role !== 'super_admin' && p.role !== 'contracting'
        && (below.has(p.id) || (m.role === 'super_manager' && p.solar_system_id === m.solar_system_id)))
      .sort((x, y) => x.display_name.toLowerCase() < y.display_name.toLowerCase() ? -1 : 1)
      .map(p => { const r = row(p.id); return { id: r.id, name: r.name, role: r.role, joined: r.joined, manager: r.manager, manager_id: r.manager_id, npn: r.npn,
        solar_system_id: p.solar_system_id, carriers: r.carriers, numbers: r.numbers, progress: r.progress, requests: r.requests, terms: {} }; });
  };
  PL.rpc.pl_desk_board = a => {
    if (!deskOk(a.p_system)) throw new Error('not_allowed');
    return PL.db.profiles.filter(p => p.solar_system_id === a.p_system && p.role !== 'super_admin' && p.role !== 'contracting')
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
    if ('corp_name' in c || 'ein' in c) putBusiness(p.id, c);
    if ('aml_completed_on' in c) {
      let lp = PL.db.licensing_progress.find(r => r.user_id === p.id);
      if (!lp) { lp = { user_id: p.id }; PL.db.licensing_progress.push(lp); }
      lp.aml_completed_on = c.aml_completed_on || null;
    }
    if ('surelc_link' in c) {
      const v = String(c.surelc_link || '').trim();
      if (v && !/^https:[/][/]([a-z0-9-]+[.])*surancebay[.]com([/]|$)/i.test(v)) throw new Error('bad_surelc_link');
      PL.db.surelc_links = (PL.db.surelc_links || []).filter(r => r.user_id !== p.id);
      if (v) PL.db.surelc_links.push({ user_id: p.id, url: v });
    }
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
  ok(!/Contracting desk|\bDesk\b/.test(nav) && !/\bToday\b|\bClients\b/.test(nav) && /\bGrowth\b/.test(nav), 'no desk, no activity tools; Growth for their group’s promotion guidelines');
  const home = await text(page, '.tr-home');
  ok(/^Fides Insurance Group Good (morning|afternoon|evening), Pat\./i.test(home), 'hello, with Fides above it: ' + home.slice(0, 80));
  await page.locator('.tr-home-ring').waitFor();
  ok(await page.locator('.tr-home-ring').getAttribute('aria-label') === '8 of 8 steps done', 'a ring: 8 of 8 steps (one carrier on file, so the AML step counts as done)');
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
  ok(/CICA · declined\s+Prior decline in 2024/.test(await page.locator('.tr-lic-note').first().innerText()), "the contracting team's note on the declined carrier, written out");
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
  const lines = csv.trim().split(/\r?\n/);
  ok(lines[0] === "Agent's name,Corporation name,Phone number,Email,NPN,EIN,Carrier,Upline,%,Level,Status (office use only),Carrier status (agent sees),Writing number,Where they are,AML course passed,Contracted date,Level change allowed from,Open level change", 'the contracting sheet’s columns: ' + lines[0]);
  const patLines = lines.filter(l => l.startsWith('Pat Quinn,'));
  ok(patLines.length === 3 && /^Pat Quinn,,\(512\) 555-0147,pat@example\.com,12345678,,AFLAC,Dana Whitfield,,,,Appointed,AF-1001,Waiting on carriers,,,,$/.test(patLines[0])
    && /,Corebridge,Dana Whitfield,,,,Requested,,/.test(patLines[1]) && /,CICA,Dana Whitfield,,,,Declined,,/.test(patLines[2]), 'Pat: a row per carrier with anything on it: ' + patLines.join(' / '));
  ok(lines.filter(l => l.startsWith('Riley Park,')).length === 1 && /^Riley Park,,,riley@example\.com,,,,Dana Whitfield,/.test(lines.find(l => l.startsWith('Riley Park,'))), 'Riley: one row, no carrier yet');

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
  // corporation and EIN
  await page.locator('#tr-desk-ein').fill('12-34');
  await panel.locator('form.tr-desk-field', { has: page.locator('#tr-desk-ein') }).getByRole('button', { name: 'Save' }).click();
  ok(/An EIN is 9 digits, like 12-3456789\./.test(await text(page, '.tr-desk-agent .tr-error')), 'a short EIN: says so');
  ok(await page.locator('#tr-desk-ein').inputValue() === '12-34' && (await page.locator('#tr-desk-ein').fill('123456789'), await page.locator('#tr-desk-ein').inputValue()) === '12-3456789', 'the EIN formats itself as it’s typed');
  await panel.locator('form.tr-desk-field', { has: page.locator('#tr-desk-ein') }).getByRole('button', { name: 'Save' }).click();
  await page.locator('.tr-desk-ein').waitFor();
  ok(await text(page, '.tr-desk-ein') === '••-•••6789', 'saved, shown masked');
  await page.getByRole('button', { name: 'Show the EIN' }).click();
  ok(await text(page, '.tr-desk-ein') === '12-3456789', 'Show reveals it');
  await page.locator('#tr-desk-corp').fill('Quinn Insurance Agency LLC');
  await panel.locator('form.tr-desk-field', { has: page.locator('#tr-desk-corp') }).getByRole('button', { name: 'Save' }).click();
  await page.waitForFunction(() => (window.__PL.db.agent_business[0] || {}).corp_name === 'Quinn Insurance Agency LLC');
  ok(await page.evaluate(() => JSON.stringify(window.__PL.db.agent_business)) === JSON.stringify([{ user_id: 'f1f1f1f1-0000-4000-8000-000000000002', corp_name: 'Quinn Insurance Agency LLC', ein: '12-3456789' }]), 'corporation and EIN on file');
  // a carrier's %, level and office-only status
  ok(/the agent sees them/.test(await text(page, '.tr-desk-carrier-help')) && /office only/.test(await text(page, '.tr-desk-carrier-help')), 'says what the agent sees and what\'s office only');
  const cica = panel.locator('.tr-desk-carrier', { hasText: 'CICA' });
  await cica.getByLabel('CICA %').fill('250');
  await cica.getByRole('button', { name: 'Save' }).click();
  ok(/The % is a number from 0 to 200/.test(await cica.locator('.tr-error').innerText()), 'a % over 200: says so');
  await cica.getByLabel('CICA %').fill('102.5');
  await cica.getByLabel('CICA level').fill('Level 3');
  await cica.getByLabel('CICA office status (office use only)').fill('Waiting on agent');
  await cica.getByRole('button', { name: 'Save' }).click();
  await page.waitForFunction(() => (window.__PL.db.carrier_terms || []).some(r => r.carrier === 'CICA' && r.comp_pct === 102.5 && r.level === 'Level 3' && r.office_status === 'Waiting on agent'));
  ok(await page.evaluate(() => window.__PL.db.carrier_requests.some(r => r.carrier === 'CICA' && r.status === 'declined')), 'CICA: 102.5%, Level 3, waiting on agent; the status Pat sees stays declined');
  ok(await page.evaluate(() => (window.__PL.deskCalls || []).every(c => c.p_carrier !== 'CICA')), 'saving only the office fields doesn’t touch the carrier status');
  ok(await page.locator('#tr-desk-office-statuses option').count() >= 5, 'office status suggestions');
  await page.locator('#tr-desk-note').fill('Waiting on E&O certificate');
  await page.getByRole('button', { name: 'Save note' }).click();
  await page.locator('.tr-desk-saved').waitFor();
  ok(await page.evaluate(() => (window.__PL.db.desk_notes[0] || {}).note) === 'Waiting on E&O certificate', 'the team note saves');
  await shot(page, `${SHOTS}/06-desk-agent.png`);
  await page.getByRole('button', { name: 'Close' }).click();
  ok(/2\/6/.test(await patRow.innerText()), 'the list keeps up: 2/6');
  ok(/Quinn Insurance Agency LLC · Under Dana Whitfield/.test(await patRow.innerText()), 'the corporation shows in the list');
  await page.getByLabel('Find an agent').fill('quinn insurance');
  ok((await page.locator('.tr-desk-who strong').allInnerTexts()).join() === 'Pat Quinn', 'search by corporation');
  await page.getByLabel('Find an agent').fill('');
  {
    const [dl2] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export' }).click()]);
    const rowsOut = fs.readFileSync(await dl2.path(), 'utf8').trim().split(/\r?\n/).filter(l => l.startsWith('Pat Quinn,'));
    ok(rowsOut.some(l => l === 'Pat Quinn,Quinn Insurance Agency LLC,(512) 555-0147,pat@example.com,12345678,12-3456789,CICA,Dana Whitfield,102.5%,Level 3,Waiting on agent,Declined,,Waiting on carriers,,,,'), 'the export: every column filled for CICA: ' + rowsOut.join(' / '));
  }

  // ---- 4b. Contracted dates and commission level changes ----
  {
    const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const ago = n => ymd(new Date(Date.now() - n * 864e5));
    await patRow.click();
    await panel.waitFor();
    const coreNow = panel.locator('.tr-desk-carrier', { hasText: 'Corebridge' });
    ok(await coreNow.getByLabel('Corebridge contracted date').inputValue() === ymd(new Date()), 'Corebridge appointed today: contracted today');
    const aflac = panel.locator('.tr-desk-carrier', { hasText: 'AFLAC' });
    ok(/Add the contracted date to see when a level change is allowed/.test(await aflac.innerText()), 'AFLAC: no contracted date yet, says so');
    await aflac.getByLabel('AFLAC contracted date').fill(ago(60));
    await aflac.getByRole('button', { name: 'Save', exact: true }).click();
    await page.waitForFunction(d => (window.__PL.db.carrier_terms || []).some(r => r.carrier === 'AFLAC' && r.contracted_on === d), ago(60));
    await aflac.locator('.tr-desk-elig-wait').waitFor();
    ok(/Not eligible for a level change until .*\(\d+ days; 6 months after contracting\)/.test((await aflac.locator('.tr-desk-elig').innerText()).replace(/\s+/g, ' ')), 'contracted 60 days ago: not eligible yet, with the date');
    await aflac.getByRole('button', { name: 'Log level change request' }).click();
    await aflac.getByLabel('AFLAC level change to').fill('Level 2');
    await aflac.getByLabel('AFLAC level change new %').fill('95');
    await aflac.getByLabel('AFLAC level change requested by').fill('Dana Whitfield');
    ok(/may not process it yet/.test(await aflac.locator('.tr-desk-level-warn').innerText()), 'an early request: a heads-up, still allowed');
    await aflac.getByRole('button', { name: 'Save request' }).click();
    await aflac.locator('.tr-desk-level').waitFor();
    ok(await page.evaluate(() => { const l = (window.__PL.db.level_changes || [])[0] || {}; return l.carrier === 'AFLAC' && l.to_level === 'Level 2' && l.to_pct === 95 && l.requested_by === 'Dana Whitfield' && l.status === 'requested'; }), 'logged: AFLAC to Level 2 (95%), asked by Dana');
    ok(/Asked before/.test(await aflac.locator('.tr-desk-level').innerText()), 'flagged as asked early');
    await shot(page, `${SHOTS}/06b-desk-level-change.png`);
    await page.getByRole('button', { name: 'Close' }).click();
    ok(/1 level change open/.test(await patRow.innerText()), 'the list: 1 level change open');
    await page.locator('.tr-desk-chip', { hasText: 'Level changes open' }).click();
    ok((await page.locator('.tr-desk-who strong').allInnerTexts()).join() === 'Pat Quinn', 'filter: level changes open');
    await page.locator('.tr-desk-chip', { hasText: 'Everyone' }).click();
    // approved: the new level goes on AFLAC
    await patRow.click();
    await panel.locator('.tr-desk-level select').selectOption('approved');
    await page.waitForFunction(() => (window.__PL.db.carrier_terms || []).some(r => r.carrier === 'AFLAC' && r.level === 'Level 2' && r.comp_pct === 95));
    ok(await page.evaluate(() => window.__PL.db.level_changes[0].status === 'approved' && !!window.__PL.db.level_changes[0].decided_on), 'approved, with the day');
    await page.waitForTimeout(300);
    ok(await panel.getByLabel('AFLAC level', { exact: true }).inputValue() === 'Level 2' && await panel.getByLabel('AFLAC %', { exact: true }).inputValue() === '95', 'AFLAC now shows Level 2 at 95%');
    await page.getByRole('button', { name: 'Close' }).click();
    // carrier rules: AFLAC with no wait
    await page.getByRole('button', { name: 'Carrier rules' }).click();
    const rules = page.locator('.tr-desk-rules');
    await rules.waitFor();
    ok(await rules.getByLabel('CICA months before a level change').inputValue() === '6', '6 months unless changed');
    await rules.getByLabel('AFLAC months before a level change').fill('0');
    await rules.locator('li', { hasText: 'AFLAC' }).getByRole('button', { name: 'Save' }).click();
    await rules.locator('.tr-desk-saved').waitFor();
    ok(await page.evaluate(() => (window.__PL.db.carrier_rules || []).some(r => r.carrier === 'AFLAC' && r.level_change_months === 0)), 'AFLAC: no wait');
    await shot(page, `${SHOTS}/06c-desk-carrier-rules.png`);
    await rules.getByRole('button', { name: 'Close' }).click();
    await patRow.click();
    ok(/Eligible for a level change/.test(await panel.locator('.tr-desk-carrier', { hasText: 'AFLAC' }).locator('.tr-desk-elig').innerText()), 'AFLAC: eligible now');
    const [dl3] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Close' }).click().then(() => page.getByRole('button', { name: 'Export' }).click())]);
    const aflacLine = fs.readFileSync(await dl3.path(), 'utf8').trim().split(/\r?\n/).find(l => l.startsWith('Pat Quinn,') && l.includes(',AFLAC,'));
    ok(aflacLine.endsWith(`,${ago(60)},${ago(60)},`), 'the export: contracted date and when a level change is allowed: ' + aflacLine);
  }

  // ---- 4c. Riley's licensing dates ----
  {
    await page.locator('.tr-desk-row', { hasText: 'Riley Park' }).click();
    await panel.waitFor();
    ok(/Course started/.test(await panel.locator('.tr-desk-lic-dates').innerText()), 'Riley: course started shows');
    await panel.getByRole('button', { name: 'Edit dates' }).click();
    await panel.getByLabel('Course finished').fill('2026-12-10');
    await panel.getByLabel('Exam date').fill('2027-01-15');
    await panel.getByRole('button', { name: 'Save dates' }).click();
    await page.waitForFunction(() => { const lp = window.__PL.db.licensing_progress.find(r => r.user_id === 'f1f1f1f1-0000-4000-8000-000000000003'); return lp && lp.course_completed_on === '2026-12-10' && lp.exam_on === '2027-01-15'; });
    await panel.locator('.tr-desk-lic-dates').waitFor();
    ok(/Course finished Dec 10, 2026/.test(await panel.locator('.tr-desk-lic-dates').innerText()) && /Exam date Jan 15, 2027/.test(await panel.locator('.tr-desk-lic-dates').innerText()), 'the desk fixes Riley’s course and exam dates');
    await page.getByRole('button', { name: 'Close' }).click();
  }

  // ---- 4d. Which carriers Pat has (like deselecting them in SureLC) ----
  {
    await page.locator('.tr-desk-row', { hasText: 'Pat Quinn' }).click();
    await panel.waitFor();
    ok(/Has all 6 of Fides Insurance Group's carriers\./.test(await panel.locator('.tr-desk-pick-sum').innerText()), 'Pat starts with all 6');
    await panel.getByRole('button', { name: 'Choose carriers' }).click();
    ok(await panel.getByText('Same carriers for the', { exact: false }).count() === 0, 'nobody under Pat: no "same for their team"');
    await panel.locator('.tr-desk-pick-quick').getByRole('button', { name: 'Clear' }).click();
    ok(await panel.getByRole('button', { name: 'Save carriers' }).isDisabled(), 'none picked: can’t save');
    for (const c of ['AFLAC', 'Corebridge', 'Mountain Life']) await panel.locator('.tr-desk-pick-list label', { hasText: c }).click();
    const warn = await panel.locator('.tr-desk-pick-warn').innerText();
    ok(/CICA/.test(warn) && /on file\. (It stays|They stay) saved, just hidden/.test(warn), 'turning off CICA (declined): it stays saved, just hidden: ' + warn);
    await panel.getByRole('button', { name: 'Save carriers' }).click();
    await panel.locator('.tr-desk-pick-sum').waitFor();
    ok(/Has 3 of 6 carriers: AFLAC, Corebridge, Mountain Life\./.test(await panel.locator('.tr-desk-pick-sum').innerText()), 'Pat: 3 of 6, named');
    ok(await panel.locator('.tr-desk-carrier').count() === 3 && /of 3 carriers/.test(await panel.locator('.tr-subtitle').first().innerText()), 'only those 3 on the card');
    ok(JSON.stringify(await page.evaluate(() => window.__PL.db.profiles.find(p => p.display_name === 'Pat Quinn').carrier_list)) === '["AFLAC","Corebridge","Mountain Life"]', 'saved in Fides’ order');
    ok(await page.locator('.tr-desk-row', { hasText: 'Pat Quinn' }).locator('.tr-desk-dot').count() === 3, 'and on the board: 3 dots');
    await shot(page, `${SHOTS}/04d-desk-carriers.png`);
    await page.getByRole('button', { name: 'Close' }).click();
    // Dana and everyone under her: the same 2
    await page.locator('.tr-desk-row').filter({ has: page.locator('strong', { hasText: 'Dana Whitfield' }) }).click();
    await panel.getByRole('button', { name: 'Choose carriers' }).click();
    await panel.locator('.tr-desk-pick-quick').getByRole('button', { name: 'Clear' }).click();
    for (const c of ['AFLAC', 'Mountain Life']) await panel.locator('.tr-desk-pick-list label', { hasText: c }).click();
    await panel.getByText('Same carriers for the 4 people under Dana').click();
    await panel.getByRole('button', { name: 'Save carriers' }).click();
    await panel.locator('.tr-desk-saved', { hasText: 'Saved for Dana and 4 people under them.' }).waitFor();
    ok(await page.evaluate(() => window.__PL.db.profiles.filter(p => p.solar_system_id === 's-fides' && JSON.stringify(p.carrier_list) === '["AFLAC","Mountain Life"]').length) === 5, 'Dana and the 4 under her: AFLAC and Mountain Life');
    await page.locator('.tr-desk-row', { hasText: 'Riley Park' }).locator('.tr-desk-dot').nth(1).waitFor();
    ok(await page.locator('.tr-desk-row', { hasText: 'Riley Park' }).locator('.tr-desk-dot').count() === 2, 'the board reloads: Riley has 2');
    await page.getByRole('button', { name: 'Close' }).click();
  }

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
  {
    // The desk picked 3 carriers for Pat: only those show for him.
    const db = base();
    db.profiles.find(p => p.id === PAT.id).carrier_list = ['AFLAC', 'Corebridge', 'Mountain Life'];
    page = await open(PAT, { db });
    await page.locator('.tr-home-ring').waitFor({ timeout: 15000 });
    ok(/1 of 3 carriers appointed · 1 in progress with the contracting team/.test(await text(page, '.tr-home-contracting')), 'Pat’s Home: 1 of his 3 carriers');
    await page.goto(url + '/contracting');
    await page.locator('.tr-business').waitFor({ timeout: 15000 });
    const all = await page.locator('main').first().innerText();
    ok(/Mountain Life/.test(all) && !/Royal Neighbors|AMAM/.test(all), 'his Contracting tab lists only his carriers');
    ok(errorsOk(page), 'no errors');
    await page.close();
  }
  {
    const db = base();
    db.carrier_terms = [{ user_id: PAT.id, carrier: 'CICA', comp_pct: 102.5, level: 'Level 3', office_status: 'Waiting on agent', updated_at: new Date().toISOString() }];
    page = await open(PAT, { db });
    await page.goto(url + '/contracting');
    const card = page.locator('.tr-business');
    await card.waitFor({ timeout: 15000 });
    ok(!/Waiting on agent|102\.5|Level 3/.test(await page.locator('.tr-main, main, body').first().innerText()), 'Pat never sees the office status, % or level');
    ok(/Your corporation/.test(await card.innerText()) && await card.getByRole('button', { name: 'Add my corporation' }).count() === 1, 'Pat: “Your corporation”, optional');
    await card.getByRole('button', { name: 'Add my corporation' }).click();
    await card.getByLabel('Corporation name').fill('Quinn Insurance Agency LLC');
    await card.getByLabel('EIN').fill('98 7654321');
    ok(await card.getByLabel('EIN').inputValue() === '98-7654321', 'EIN formatted as typed');
    await card.getByRole('button', { name: 'Save' }).click();
    await card.getByRole('button', { name: 'Edit' }).waitFor();
    ok(/Quinn Insurance Agency LLC/.test(await card.innerText()) && /••-•••4321/.test(await card.innerText()) && !/98-7654321/.test(await card.innerText()), 'saved: name, EIN masked');
    await card.getByRole('button', { name: 'Show my EIN' }).click();
    ok(/98-7654321/.test(await card.innerText()), 'Show reveals it');
    ok(await page.evaluate(() => JSON.stringify(window.__PL.db.agent_business)) === JSON.stringify([{ user_id: 'f1f1f1f1-0000-4000-8000-000000000002', corp_name: 'Quinn Insurance Agency LLC', ein: '98-7654321' }]), 'on file for the desk');
    await shot(page, `${SHOTS}/09-agent-corporation.png`);
    ok(errorsOk(page), 'no errors');
    await page.close();
  }

  // ---- 6b. SureLC links and the AML course ----
  {
    const LINK = 'https://surelc.surancebay.com/producer/#/signup?gaId=4242';
    const db = base();
    page = await open(DANA, { db });
    await page.goto(url + '/desk');
    await page.locator('.tr-desk-row').first().waitFor({ timeout: 15000 });
    ok(/No AML on file/.test(await page.locator('.tr-desk-row', { hasText: 'Sam Ortiz' }).innerText()), 'Sam (licensed, no AML date): flagged on the desk');
    await page.locator('.tr-desk-chip', { hasText: 'AML missing or due' }).click();
    const amlNames = (await page.locator('.tr-desk-who strong').allInnerTexts()).join('|');
    ok(amlNames === 'Pat Quinn|Sam Ortiz', 'AML missing or due: the licensed agents without a date: ' + amlNames);
    await page.locator('.tr-desk-chip', { hasText: 'Everyone' }).click();
    await page.locator('.tr-desk-row', { has: page.locator('.tr-desk-who strong', { hasText: /^Dana Whitfield$/ }) }).click();
    let panel = page.locator('.tr-desk-agent');
    await panel.waitFor();
    await panel.getByLabel(/SureLC link for their team/).fill('https://example.com/not-surelc');
    await panel.locator('.tr-desk-surelc').getByRole('button', { name: 'Save' }).click();
    await panel.locator('.tr-error').waitFor();
    ok(/surancebay\.com/.test(await panel.locator('.tr-error').innerText()), 'a link that isn’t SureLC is turned away');
    await panel.getByLabel(/SureLC link for their team/).fill(LINK);
    await panel.locator('.tr-desk-surelc').getByRole('button', { name: 'Save' }).click();
    await panel.locator('.tr-desk-saved').waitFor();
    ok(/They use their own link\./.test(await panel.locator('.tr-desk-surelc').innerText()), 'Dana’s team link saved');
    await page.getByRole('button', { name: 'Close' }).click();
    await page.locator('.tr-desk-row', { hasText: 'Pat Quinn' }).click();
    panel = page.locator('.tr-desk-agent');
    ok(/They use Dana Whitfield's link\./.test(await panel.locator('.tr-desk-surelc').innerText()), 'Pat (under Dana) uses Dana’s link');
    await panel.getByLabel(/AML course/).fill('2026-11-02');
    await panel.locator('form', { has: page.locator('#tr-desk-aml') }).getByRole('button', { name: 'Save' }).click();
    await panel.locator('.tr-desk-saved').waitFor();
    ok(/passed Nov 2, 2026, good until Nov 2, 2028/.test(await panel.innerText()), 'the desk adds Pat’s AML date: good for 2 years');
    await shot(page, `${SHOTS}/10-desk-surelc-aml.png`);
    ok(errorsOk(page), 'no errors');
    await page.close();
    // Sam (licensed): the AML step, with Dana's SureLC link
    db.surelc_links = [{ user_id: DANA.id, url: LINK }];
    page = await open(SAM, { db });
    await page.goto(url + '/contracting');
    await page.locator('.tr-lic-aml').waitFor({ timeout: 15000 });
    const titles = (await page.locator('.tr-lic-title').allInnerTexts()).map(t => t.replace(/\s*\(done\)$/, ''));
    ok(titles[5] === 'Take your AML course' && titles[6] === 'Submit your contracting profile', 'after the NPN: the AML course, then the contracting profile: ' + titles.join(' | '));
    const step = page.locator('.tr-lic-step', { hasText: 'Take your AML course' });
    ok(await step.getByRole('link', { name: 'Open SureLC' }).getAttribute('href') === LINK, 'Open SureLC uses Dana’s link');
    ok(await step.getByRole('link', { name: 'Take the AML course' }).getAttribute('href') === 'https://aml.surancebay.com/', 'and SuranceBay’s free AML course');
    await step.getByLabel('Date you passed the AML course').fill('2026-12-01');
    await step.getByRole('button', { name: 'I passed' }).click();
    await page.waitForTimeout(600);
    ok(await page.evaluate(id => (window.__PL.db.licensing_progress.find(r => r.user_id === id) || {}).aml_completed_on, SAM.id) === '2026-12-01', 'Sam’s AML date saved');
    ok(/Passed Dec 1, 2026\. Most carriers want it retaken every 2 years, so by Dec 1, 2028\./.test(await step.innerText()), 'good until Dec 1, 2028');
    const sub = page.locator('.tr-lic-step', { hasText: 'Submit your contracting profile' });
    ok(await sub.getByRole('link', { name: 'Open SureLC' }).getAttribute('href') === LINK && await sub.getByRole('button', { name: 'I submitted it' }).count() === 1, 'next: the profile, with Open SureLC');
    await shot(page, `${SHOTS}/11-agent-aml.png`, { fullPage: true });
    ok(errorsOk(page), 'no errors');
    await page.close();
    // With no link above them: ask the upline
    db.surelc_links = [];
    db.licensing_progress = db.licensing_progress.filter(r => r.user_id !== SAM.id);
    page = await open(SAM, { db });
    await page.goto(url + '/contracting');
    await page.locator('.tr-lic-aml').waitFor({ timeout: 15000 });
    ok(/Ask your upline for your team's SureLC link/.test(await page.locator('.tr-lic-step', { hasText: 'Take your AML course' }).innerText())
      && await page.getByRole('link', { name: 'Open SureLC' }).count() === 0, 'no link above them: ask the upline');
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

  // ---- 8b. Import agents: a contracting sheet onto the desk ----
  page = await open(DANA);
  await page.locator('.tr-home').waitFor({ timeout: 15000 });
  await tab(page, 'Contracting desk').click();
  await page.locator('.tr-desk-row').first().waitFor({ timeout: 15000 });
  await page.getByRole('button', { name: 'Import agents' }).click();
  const imp = page.locator('.tr-desk-agent');
  await imp.locator('input[type=file]').setInputFiles({ name: 'elite.csv', mimeType: 'text/csv', buffer: Buffer.from([
    'Name,Email,NPN,Upline,Carrier,Writing number,Level',
    'Nubia Hayes,nubia@example.com,22303425,ELITE,AFLAC,AF-2002,100',
    'Nubia Hayes,nubia@example.com,,,Corebridge,,110',
    'Pat Quinn,pat@example.com,12345678,,CICA,,',
    'Brianna Hinojosa,,collect,ELITE,AFLAC,,110',
  ].join('\n')) });
  const sum = (await imp.locator('.tr-desk-import-sum').innerText()).replace(/\s+/g, ' ');
  ok(/3 agents, 4 carrier lines\. 2 have an email; 1 without one will be skipped/.test(sum), 'Import: what it found: ' + sum);
  await imp.getByRole('button', { name: 'Import 2 agents' }).click();
  await imp.locator('.tr-desk-import-results').waitFor({ timeout: 10000 });
  ok(/1 set up, 1 updated, 1 skipped/.test(await imp.locator('.tr-desk-ok').innerText()), 'one set up (Nubia), one updated (Pat), Brianna skipped: ' + await imp.locator('.tr-desk-ok').innerText());
  ok(/Brianna Hinojosa skipped · needs an email/.test((await imp.locator('.tr-desk-import-results').innerText()).replace(/\s+/g, ' ')), 'and why');
  const calls = await page.evaluate(() => window.__PL.calls.filter(c => c.fn === 'desk-import'));
  ok(calls.length === 1 && calls[0].body.agents.length === 3, 'one call with all three');
  ok(calls[0].body.agents[0].carriers.length === 2 && calls[0].body.agents[0].carriers[0].status === 'appointed' && calls[0].body.agents[0].npn === '22303425', 'Nubia: two carriers, a writing number means appointed');
  await imp.getByRole('button', { name: 'Done' }).click();
  await page.locator('.tr-desk-row', { hasText: 'Nubia Hayes' }).waitFor({ timeout: 10000 });
  ok(/hasn't signed in/.test(await page.locator('.tr-desk-row', { hasText: 'Nubia Hayes' }).innerText()), 'Nubia is on the desk: hasn’t signed in');
  await page.locator('.tr-desk-row', { hasText: 'Nubia Hayes' }).click();
  ok(/Hasn't signed in to PaceLedger yet/.test(await page.locator('.tr-desk-notin-card').innerText()) && await page.getByRole('button', { name: 'Send sign-in link' }).count() === 1, 'her card offers Send sign-in link');
  await shot(page, `${SHOTS}/08b-desk-import.png`, { fullPage: true });
  ok(errorsOk(page), 'no errors');
  await page.close();

  // ---- 8c. The Contracting role, new agent intake and documents on the desk ----
  {
    const db = base();
    const casey = db.profiles.find(p => p.id === CASEY.id);
    casey.role = 'contracting'; casey.tools = {};
    db.agent_intake.push({ user_id: RILEY.id, carriers: ['AFLAC', 'Mountain Life'], note: 'Coming from another IMO; needs a release.', requested_by_name: 'Dana Whitfield', created_at: daysAgo(1), seen_at: null });
    db.agent_documents.push({ id: 'doc-1', user_id: PAT.id, file_path: PAT.id + '/a-levels.png', file_name: 'NewBridge levels.png', kind: 'screenshot', carrier: 'AMAM', shared: false,
      content_type: 'image/png', size_bytes: 52000, uploaded_by: CASEY.id, uploaded_by_name: 'Casey Bell', created_at: daysAgo(1) });
    page = await open(CASEY, { db });
    await page.locator('.tr-desk-row').first().waitFor({ timeout: 15000 });
    const tabs = (await page.locator('header').innerText()).replace(/\s+/g, ' ');
    ok(/Contracting desk/.test(tabs) && !/\bHome\b/.test(tabs), 'Contracting role: lands on the desk, no Home or own Contracting: ' + tabs);
    ok(await page.locator('.tr-desk-row', { hasText: 'Casey Bell' }).count() === 0 && await page.locator('.tr-desk-row').count() === 4, 'and isn’t on the board');
    ok(await page.locator('.tr-desk-tile', { hasText: 'New from leaders' }).locator('strong').innerText() === '1', 'a tile for new agents from leaders');
    await page.locator('.tr-desk-row', { hasText: 'Riley Park' }).click();
    const card = page.locator('.tr-desk-agent');
    await card.locator('.tr-desk-intake').waitFor();
    ok(/New from Dana Whitfield/.test(await card.locator('.tr-desk-intake').innerText()) && /needs a release/.test(await card.locator('.tr-desk-intake').innerText()) && /AFLAC, Mountain Life/.test(await card.locator('.tr-desk-intake').innerText()), 'Riley’s card: what Dana asked for');
    await card.getByRole('button', { name: 'Got it' }).click();
    await card.locator('.tr-desk-intake', { hasText: 'seen by Casey Bell' }).waitFor();
    ok(await page.evaluate(() => !!window.__PL.db.agent_intake[0].seen_at), 'Got it: seen');
    await page.getByRole('button', { name: 'Close' }).click();
    // Documents on Pat's card
    await page.locator('.tr-desk-row', { hasText: 'Pat Quinn' }).click();
    await card.locator('.tr-docs-row').first().waitFor();
    ok(/NewBridge levels\.png/.test(await card.locator('.tr-docs-list').innerText()) && /Office only/.test(await card.locator('.tr-docs-pill').innerText()), 'Pat’s documents: the levels screenshot, office only');
    await card.locator('.tr-docs-pill').click();
    await card.locator('.tr-docs-pill', { hasText: 'Agent can see it' }).waitFor();
    ok(await page.evaluate(() => window.__PL.db.agent_documents[0].shared === true), 'shared with Pat');
    await card.locator('.tr-docs-file input[type=file]').setInputFiles({ name: 'Athene contract.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 test') });
    await card.getByRole('button', { name: 'Add document' }).click();
    await card.locator('.tr-docs-row', { hasText: 'Athene contract.pdf' }).waitFor();
    const added = await page.evaluate(() => window.__PL.db.agent_documents.find(d => d.file_name === 'Athene contract.pdf'));
    ok(added && added.shared === false && added.kind === 'contract' && added.file_path.startsWith(added.user_id + '/') && await page.evaluate(p => !!window.__PL.storage['agent-docs/' + p], added.file_path), 'added: office only, a contract, the file in Pat’s folder');
    ok(/Added\. Office only\./.test(await card.locator('.tr-desk-saved').last().innerText()), 'says so');
    await shot(page, `${SHOTS}/08c-desk-documents.png`);
    ok(errorsOk(page), 'no errors');
    await page.close();

    // Pat: What's next on Home, the note written out, and his documents
    const db2 = base();
    db2.agent_documents.push({ id: 'doc-2', user_id: PAT.id, file_path: PAT.id + '/b-welcome.pdf', file_name: 'Athene welcome kit.pdf', kind: 'welcome', carrier: null, shared: true,
      content_type: 'application/pdf', size_bytes: 120000, uploaded_by: CASEY.id, uploaded_by_name: 'Casey Bell', created_at: daysAgo(1) });
    page = await open(PAT, { db: db2 });
    await page.locator('.tr-home-next').waitFor({ timeout: 15000 });
    const next = (await page.locator('.tr-home-next').innerText()).replace(/\s+/g, ' ');
    ok(/CICA: a note from the contracting team/.test(next) && /Prior decline in 2024/.test(next) && /New from the contracting team: Athene welcome kit\.pdf/.test(next), "What's next: the CICA note first, then the new document: " + next);
    await shot(page, `${SHOTS}/08c-home-whats-next.png`);
    await page.locator('.tr-home-next').getByRole('button', { name: 'See your carriers' }).click();
    await page.locator('.tr-lic-note').first().waitFor({ timeout: 15000 });
    ok(/CICA · declined/.test(await page.locator('.tr-lic-note').first().innerText()) && /Prior decline in 2024/.test(await page.locator('.tr-lic-note').first().innerText()), 'Contracting: the note under the carriers, not behind a hover');
    await page.locator('.tr-my-docs .tr-docs-row').first().waitFor();
    ok(/Athene welcome kit\.pdf/.test(await page.locator('.tr-my-docs').innerText()) && /From contracting/.test(await page.locator('.tr-my-docs').innerText()), 'his documents: what contracting shared');
    await page.locator('.tr-my-docs input[type=file]').setInputFiles({ name: 'EO certificate.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 eo') });
    await page.locator('.tr-my-docs').getByRole('button', { name: 'Add document' }).click();
    await page.locator('.tr-my-docs .tr-docs-row', { hasText: 'EO certificate.pdf' }).waitFor();
    ok(await page.evaluate(() => (window.__PL.db.agent_documents.find(d => d.file_name === 'EO certificate.pdf') || {}).kind === 'certificate'), 'Pat adds his E&O certificate');
    await shot(page, `${SHOTS}/08c-agent-documents.png`);
    ok(errorsOk(page), 'no errors');
    await page.close();

    // Dana (Team views on, as in Fides): Team → Contracting
    const db3 = base();
    db3.profiles.find(p => p.id === DANA.id).tools = { team: true };
    page = await open(DANA, { db: db3 });
    await page.goto(url + '/team/contracting');
    await page.locator('.tr-team-ct .tr-desk-row').first().waitFor({ timeout: 15000 });
    const names = await page.locator('.tr-team-ct .tr-desk-who strong').allInnerTexts();
    ok(names.join('|') === 'Casey Bell|Pat Quinn|Riley Park|Sam Ortiz', 'Dana’s team, agents only: ' + names.join(', '));
    await page.locator('.tr-team-ct .tr-desk-row', { hasText: 'Pat Quinn' }).click();
    const det = (await page.locator('.tr-team-ct-carriers').innerText()).replace(/\s+/g, ' ');
    ok(/AFLAC Appointed · #AF-1001/.test(det) && /CICA Declined/.test(det) && /Prior decline in 2024/.test(det), 'Pat carrier by carrier: ' + det);
    ok(!/%|Level|Office/.test(det), 'never the %, level or office status');
    await shot(page, `${SHOTS}/08c-team-contracting.png`);
    ok(errorsOk(page), 'no errors');
    await page.close();
  }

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

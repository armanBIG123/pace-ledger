// Links in emails go to the person's solar system's own address when it
// has one (Fides: https://portal.fidesinsurancegroup.com), and to APP_URL
// (big-pace-ledger.com) otherwise: recruit invites, client intake forms,
// urgent-help and reported-message alerts, promotion emails.
import { bundleFunction } from '../tools/bundle.mjs';

Object.assign(process.env, { SUPABASE_URL: 'https://proj.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'service', SUPABASE_ANON_KEY: 'anon',
  RESEND_API_KEY: 're_test', INVITE_FROM_EMAIL: 'PaceLedger <invites@example.com>', APP_URL: 'https://big-pace-ledger.com' });
const load = async name => { globalThis.__served = null; const m = await bundleFunction(name); return m.handle || globalThis.__served; };
const intake = await load('send-intake-link');
const invite = await load('send-recruit-invite');
const chat = await load('chat-notify');
const promo = await load('submit-promotion');
const PL = globalThis.__PL;
let failures = 0;
const ok = (c, m) => { if (c) console.log('ok', m); else { failures++; console.log('FAIL', m); } };

const PORTAL = 'https://portal.fidesinsurancegroup.com', BIG = 'https://big-pace-ledger.com';
const MORGAN = 'a0000000-0000-4000-8000-000000000001', JORDAN = 'a0000000-0000-4000-8000-000000000002';
const DANA = 'f0000000-0000-4000-8000-000000000001', PAT = 'f0000000-0000-4000-8000-000000000002';
const ELLIS = 'e0000000-0000-4000-8000-000000000001';
const later = new Date(Date.now() + 20 * 86400e3).toISOString(), now = new Date().toISOString();
PL.rpc.pl_notify_many = () => null;
PL.db = {
  solar_systems: [
    { id: 's-big', short_name: 'BIG', name: 'Big Insurance Network', email_name: 'Big Insurance Network', app_url: null },
    { id: 's-efs', short_name: 'EFS', name: 'Elite Financial Services', email_name: 'Elite Financial Services', app_url: null },
    { id: 's-fides', short_name: 'FIDES', name: 'Fides Insurance Group', email_name: 'Fides Insurance Group', app_url: PORTAL },
  ],
  profiles: [
    { id: MORGAN, display_name: 'Morgan Lee', email: 'morgan@example.com', role: 'super_admin', solar_system_id: 's-big', manager_id: null },
    { id: JORDAN, display_name: 'Jordan Ellis', email: 'jordan@example.com', role: 'advisor', solar_system_id: 's-big', manager_id: MORGAN },
    { id: DANA, display_name: 'Dana Whitfield', email: 'dana@example.com', role: 'super_manager', solar_system_id: 's-fides', manager_id: null },
    { id: PAT, display_name: 'Pat Quinn', email: 'pat@example.com', role: 'advisor', solar_system_id: 's-fides', manager_id: DANA, hierarchy_tier: 'UA' },
    { id: ELLIS, display_name: 'Ellis Vaughn', email: 'ellis@example.com', role: 'advisor', solar_system_id: 's-efs', manager_id: null },
  ],
  client_intake_candidates: [
    { id: 'c-fides', advisor_id: PAT, token: 'tok-fides', status: 'sent', client_name: 'Lee Client', email_send_count: 0 },
    { id: 'c-big', advisor_id: JORDAN, token: 'tok-big', status: 'sent', client_name: 'Sam Client', email_send_count: 0 },
  ],
  recruit_invites: [
    { id: 'i-fides', token: 'join-fides', upline_id: PAT, created_by: PAT, invitee_name: 'Riley New', expires_at: later, email_send_count: 0 },
    { id: 'i-big', token: 'join-big', upline_id: JORDAN, created_by: JORDAN, invitee_name: 'Casey New', expires_at: later, email_send_count: 0 },
    { id: 'i-efs', token: 'join-efs', upline_id: ELLIS, created_by: ELLIS, invitee_name: 'Drew New', expires_at: later, email_send_count: 0 },
    // a super admin's invite for a new Super Manager of Fides
    { id: 'i-sm', token: 'join-sm', upline_id: MORGAN, created_by: MORGAN, solar_system_id: 's-fides', invite_role: 'super_manager', invitee_name: 'Avery Lead', expires_at: later, email_send_count: 0 },
  ],
  appointments: [],
  chat_messages: [
    { id: 'm-fides', user_id: PAT, channel: 'urgent', body: 'Need a hand on an app', created_at: now, notified_at: null, deleted_at: null },
    { id: 'm-big', user_id: JORDAN, channel: 'urgent', body: 'Help!', created_at: now, notified_at: null, deleted_at: null },
    { id: 'm-said', user_id: PAT, channel: 'general', body: 'something', created_at: now },
  ],
  chat_reports: [{ id: 'r-fides', reporter_id: DANA, message_id: 'm-said', message_author: PAT, message_body: 'something', reason: 'Spam', emailed_at: null }],
  promotion_requests: [{ id: 'p-fides', user_id: PAT, from_tier: 'UA', to_tier: 'SA', results: [], submitted_by: DANA, submitted_by_name: 'Dana Whitfield', submitted_at: now, status: 'submitted', emailed_at: null }],
};
const mail = [];
globalThis.fetch = async (url, init = {}) => {
  if (String(url) === 'https://api.resend.com/emails') { mail.push(JSON.parse(init.body)); return new Response(JSON.stringify({ id: 'e' + mail.length }), { status: 200 }); }
  throw new Error(`unexpected fetch ${url}`);
};
const call = async (fn, as, body) => {
  PL.user = { id: as, email: PL.db.profiles.find(p => p.id === as).email };
  const before = mail.length;
  const r = await fn(new Request('https://x/fn', { method: 'POST', headers: { Authorization: 'Bearer jwt', 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));
  const out = await r.json();
  const m = mail.slice(before);
  return { out, html: m.map(x => x.html).join('\n'), text: m.map(x => x.text || '').join('\n') };
};
const links = s => [...new Set((s.match(/https:\/\/[a-z0-9.-]+(?=[/"?<\s])/g) || []))].filter(u => !/example\.com/.test(u));

let r = await call(intake, PAT, { candidateId: 'c-fides', email: 'client@example.com' });
ok(r.out.sent && r.html.includes(`${PORTAL}/?intake=tok-fides`) && !r.html.includes(BIG), 'Fides intake form: the portal link (' + links(r.html).join(', ') + ')');
r = await call(intake, JORDAN, { candidateId: 'c-big', email: 'client@example.com' });
ok(r.out.sent && r.html.includes(`${BIG}/?intake=tok-big`) && !r.html.includes(PORTAL), 'Big Insurance Network intake form: big-pace-ledger.com');

r = await call(invite, PAT, { inviteId: 'i-fides', email: 'riley@example.com' });
ok(r.out.sent && r.html.includes(`${PORTAL}/?join=join-fides`) && !r.html.includes(BIG), "Fides recruit invite: the portal (their upline's solar system)");
r = await call(invite, JORDAN, { inviteId: 'i-big', email: 'casey@example.com' });
ok(r.out.sent && r.html.includes(`${BIG}/?join=join-big`), 'Big Insurance Network recruit invite: big-pace-ledger.com');
r = await call(invite, ELLIS, { inviteId: 'i-efs', email: 'drew@example.com' });
ok(r.out.sent && r.html.includes(`${BIG}/?join=join-efs`), 'EFS (no address of its own): big-pace-ledger.com');
r = await call(invite, MORGAN, { inviteId: 'i-sm', email: 'avery@example.com' });
ok(r.out.sent && r.html.includes(`${PORTAL}/?join=join-sm`), "a super admin's invite for Fides' new Super Manager: the portal");

r = await call(chat, PAT, { messageId: 'm-fides' });
ok(r.out.emailed && r.html.includes(`${PORTAL}/chat/urgent`) && !r.html.includes(BIG), 'Fides urgent help: the portal');
r = await call(chat, JORDAN, { messageId: 'm-big' });
ok(r.out.emailed && r.html.includes(`${BIG}/chat/urgent`), 'Big Insurance Network urgent help: big-pace-ledger.com');
r = await call(chat, DANA, { reportId: 'r-fides' });
ok(r.out.emailed && r.html.includes(`${PORTAL}/chat/reports`), 'a reported Fides message: the portal (' + JSON.stringify(r.out) + ')');

r = await call(promo, DANA, { requestId: 'p-fides' });
ok(r.out.emailed && r.html.includes(`href="${PORTAL}"`) && r.text.includes(PORTAL) && !r.html.includes(BIG), 'Fides promotion email: Open PaceLedger goes to the portal (' + JSON.stringify(r.out.error || '') + ')');

console.log(failures ? `${failures} FAILED` : 'ALL SITE LINK CHECKS PASSED');
process.exit(failures ? 1 : 0);

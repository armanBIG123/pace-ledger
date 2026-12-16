// The website-application edge function (the Fides website's "Join" form),
// with a stand-in for the database call.
import { bundleFunction } from '../tools/bundle.mjs';
Object.assign(process.env, { SUPABASE_URL: 'https://proj.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'service-role-key-1234567890' });
const E = await bundleFunction('website-application');
const PL = globalThis.__PL;
let failures = 0;
const ok = (c, m) => { if (c) console.log('ok', m); else { failures++; console.log('FAIL', m); } };
const calls = [];
PL.rpc.pl_website_application = args => {
  calls.push(args);
  if (args.p.first_name === 'Spam') return { ok: false, error: 'too_many' };
  if (!args.p.email && !args.p.phone) return { ok: false, error: 'bad_contact' };
  return { ok: true, id: 'a1' };
};
const post = (body, headers = {}) => E.handle(new Request('https://x/functions/v1/website-application', {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) }));
const read = async r => ({ status: r.status, body: await r.json(), cors: r.headers.get('access-control-allow-origin') });
const app = { first_name: 'Rae', last_name: 'Lin', email: 'rae@example.com', phone: '(555) 201-3344', state: 'TX', license_status: 'licensed', interest: 'agent', message: 'Hi', consent: true, ref: 'patquinn', utm_source: 'ig', utm_medium: null, utm_campaign: null, landing_page: '/?ref=patquinn', page: '/join' };

let r = await read(await post(app, { 'cf-connecting-ip': '203.0.113.9' }));
ok(r.status === 200 && r.body.ok === true && r.cors === '*', 'an application: 200 { ok: true }, with CORS for the website');
ok(calls.length === 1 && calls[0].p.ref === 'patquinn' && calls[0].p.email === 'rae@example.com', 'the fields go to the database as sent');
ok(/^[0-9a-f]{40}$/.test(calls[0].p_sender) && !calls[0].p_sender.includes('203'), 'the IP address is passed only as a hash: ' + calls[0].p_sender);
await post(app, { 'cf-connecting-ip': '203.0.113.9' });
await post(app, { 'cf-connecting-ip': '198.51.100.4' });
ok(calls[1].p_sender === calls[0].p_sender && calls[2].p_sender !== calls[0].p_sender, 'same sender, same hash; another sender, another hash');
await post(app);
ok(calls[3].p_sender === null, 'no IP address: no sender hash');
r = await read(await post({ ...app, first_name: 'Spam' }, { 'cf-connecting-ip': '203.0.113.9' }));
ok(r.status === 429 && r.body.error === 'too_many', 'too many: 429');
r = await read(await post({ ...app, email: '', phone: '' }));
ok(r.status === 400 && r.body.error === 'bad_contact', "the database's own check: 400 bad_contact");
const before = calls.length;
r = await read(await post({ ...app, website: 'http://spam.example' }));
ok(r.status === 200 && r.body.ok === true && calls.length === before, 'honeypot filled in: looks fine, nothing saved');
r = await read(await post({ ...app, cf_turnstile_response: 'tok' }));
ok(r.status === 200 && !('cf_turnstile_response' in calls.at(-1).p), 'a Turnstile token is accepted and not stored');
r = await read(await post({ ...app, message: { x: 1 } }));
ok(r.status === 400 && r.body.error === 'bad_field' && r.body.field === 'message', 'an object for a field: 400');
r = await read(await post('{nope'));
ok(r.status === 400 && r.body.error === 'invalid_json', 'bad JSON: 400');
r = await read(await post([1]));
ok(r.status === 400 && r.body.error === 'expected_an_object', 'an array: 400');
r = await read(await post({ ...app, message: 'x'.repeat(20000) }));
ok(r.status === 413, 'too big: 413');
r = await read(await E.handle(new Request('https://x/', { method: 'OPTIONS' })).then(x => ({ status: x.status, json: async () => ({}), headers: x.headers })));
ok(r.status === 200 && r.cors === '*', 'the browser preflight (OPTIONS) is answered');
r = await read(await E.handle(new Request('https://x/', { method: 'GET' })));
ok(r.status === 200 && r.body.ok === true, 'GET answers, to check the URL');
r = await read(await E.handle(new Request('https://x/', { method: 'PUT', body: '{}' })));
ok(r.status === 405, 'PUT: 405');

if (failures) { console.log(`\n${failures} FAILED`); process.exit(1); }
console.log('\nALL WEBSITE-APPLICATION CHECKS PASSED');

// push-send: iPhone (APNs), Android (FCM) and browser (Web Push) delivery,
// checked against the standards with real keys made here; the queue's
// sent / retry / dropped bookkeeping; forgetting devices that are gone.
import path from 'node:path';
import { build } from 'esbuild';
import { bundleFunction } from '../tools/bundle.mjs';
import { REPO, OUT } from '../tools/paths.mjs';
const subtle = crypto.subtle;
let failures = 0;
const ok = (c, m) => { if (c) console.log('ok', m); else { failures++; console.log('FAIL', m); } };

// Keys an operator would paste in: an Apple .p8 (P-256) and a Firebase service account (RSA).
const pem = (der, label) => `-----BEGIN ${label}-----\n${Buffer.from(der).toString('base64').replace(/(.{64})/g, '$1\n')}\n-----END ${label}-----\n`;
const apple = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const google = await subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const SA = { project_id: 'pace-ledger-app', client_email: 'push@pace-ledger-app.iam.gserviceaccount.com',
  private_key: pem(await subtle.exportKey('pkcs8', google.privateKey), 'PRIVATE KEY') };
Object.assign(process.env, {
  SUPABASE_URL: 'https://proj.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'service', SUPABASE_ANON_KEY: 'anon',
  // a .p8 pasted on one line with \n written out, as people often do
  APNS_KEY: pem(await subtle.exportKey('pkcs8', apple.privateKey), 'PRIVATE KEY').replace(/\n/g, '\\n'),
  APNS_KEY_ID: 'ABC123DEFG', APNS_TEAM_ID: 'TEAM123456', FCM_SERVICE_ACCOUNT: JSON.stringify(SA),
});

// The senders on their own.
const sendersFile = path.join(OUT, 'edge', 'push-senders.mjs');
await build({ entryPoints: [path.join(REPO, 'supabase/functions/push-send/senders.ts')], bundle: true, format: 'esm', platform: 'node', outfile: sendersFile, logLevel: 'warning' });
const S = await import(`${sendersFile}?t=${Date.now()}`);
const dec = s => JSON.parse(Buffer.from(s, 'base64url').toString());
async function verifyJwt(jwt, key, alg) {
  const [h, p, sig] = jwt.split('.');
  return subtle.verify(alg === 'ES256' ? { name: 'ECDSA', hash: 'SHA-256' } : { name: 'RSASSA-PKCS1-v1_5' }, key, Buffer.from(sig, 'base64url'), new TextEncoder().encode(`${h}.${p}`));
}

// ---- 1. Web Push encryption: RFC 8291's own example, byte for byte ----
{
  const plain = S.unb64u('V2hlbiBJIGdyb3cgdXAsIEkgd2FudCB0byBiZSBhIHdhdGVybWVsb24');
  const asPub = S.unb64u('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8');
  const asPriv = S.unb64u('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw');
  const out = await S.encryptWebPush(plain, 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', 'BTBZMqHH6r4Tts7J_aSIgg',
    { serverKeys: await S.ecdhKeyFromRaw(asPriv, asPub), salt: S.unb64u('DGv6ra1nlYgDCS1FRnbzlw') });
  ok(S.b64u(out) === 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
    'browser messages are encrypted exactly as RFC 8291 says');
}
// ---- 2. VAPID: a signed token the push service can check ----
const vk = await S.makeVapidKeys();
{
  const pub = await subtle.importKey('raw', S.unb64u(vk.publicKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  const auth = await S.vapidAuth({ ...vk, subject: 'mailto:agency@example.com' }, 'https://fcm.googleapis.com/fcm/send/abc');
  const [, t, k] = auth.match(/^vapid t=([^,]+), k=(.+)$/) || [];
  ok(k === vk.publicKey && S.unb64u(vk.publicKey).length === 65, 'VAPID: our public key, 65 bytes');
  const claims = dec(t.split('.')[1]);
  ok(claims.aud === 'https://fcm.googleapis.com' && claims.sub === 'mailto:agency@example.com' && claims.exp > Date.now() / 1000 + 11 * 3600, 'VAPID claims: the push service, a contact, 12 hours');
  ok(await verifyJwt(t, pub, 'ES256'), 'VAPID token verifies with the public key');
}

// ---- 3. The function: fake Apple, Google and browser push services ----
const E = await bundleFunction('push-send');
const PL = globalThis.__PL;
const calls = [];
let apnsStatus = 200, fcmStatus = 200, webStatus = 201;
globalThis.fetch = async (url, init = {}) => {
  url = String(url);
  const h = Object.fromEntries(Object.entries(init.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
  calls.push({ url, h, body: init.body });
  if (url.startsWith('https://api.push.apple.com/3/device/')) {
    if (url.endsWith('/dead-iphone')) return new Response(JSON.stringify({ reason: 'Unregistered' }), { status: 410 });
    return new Response(apnsStatus === 200 ? '' : JSON.stringify({ reason: 'InternalServerError' }), { status: apnsStatus });
  }
  if (url === 'https://oauth2.googleapis.com/token') return new Response(JSON.stringify({ access_token: 'ya29.token', expires_in: 3600 }), { status: 200 });
  if (url.startsWith('https://fcm.googleapis.com/v1/projects/')) {
    const b = JSON.parse(init.body);
    if (b.message.token === 'dead-android') return new Response(JSON.stringify({ error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } }), { status: 404 });
    return new Response('{}', { status: fcmStatus });
  }
  if (url.startsWith('https://push.example.com/')) return new Response('', { status: url.endsWith('/gone') ? 410 : webStatus });
  return new Response('{}', { status: 404 });
};
const browserKeys = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
const WEB_KEYS = { p256dh: S.b64u(await subtle.exportKey('raw', browserKeys.publicKey)), auth: S.b64u(crypto.getRandomValues(new Uint8Array(16))) };
const JORDAN = '22222222-2222-2222-2222-222222222222', RILEY = '44444444-4444-4444-4444-444444444444', DANA = '33333333-3333-3333-3333-333333333333';
PL.db.push_settings = [{ id: true, token: 'cron-token', vapid_public: null, vapid_private: null }];
PL.db.push_devices = [
  { id: 'd1', user_id: JORDAN, platform: 'ios', token: 'jordan-iphone', keys: null, label: 'iPhone app' },
  { id: 'd2', user_id: JORDAN, platform: 'web', token: 'https://push.example.com/jordan', keys: WEB_KEYS, label: 'Chrome' },
  { id: 'd3', user_id: RILEY, platform: 'android', token: 'riley-android', keys: null, label: 'Android app' },
  { id: 'd4', user_id: RILEY, platform: 'ios', token: 'dead-iphone', keys: null, label: 'iPhone app' },
  { id: 'd5', user_id: DANA, platform: 'web', token: 'https://push.example.com/gone', keys: WEB_KEYS, label: 'Edge' },
];
let queue = [];
const row = (id, user_id, body, extra = {}) => ({ id, user_id, kind: 'wins', title: '🎉 Team win', body, url: '/', collapse: `win:${id}`, sent_at: null, error: null, ...extra });
PL.db.push_outbox = [];
PL.rpc.push_claim = () => { const out = queue; queue = []; out.forEach(r => PL.db.push_outbox.push(r)); return out; };
const call = async (body, headers = {}) => {
  const r = await E.handle(new Request('https://x/functions/v1/push-send', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) }));
  return { status: r.status, body: await r.json() };
};

// who may call
let r = await call({ action: 'send' });
ok(r.status === 403, 'send without the token: refused');
r = await call({ action: 'send' }, { 'x-push-token': 'wrong' });
ok(r.status === 403, 'with the wrong token: refused');
PL.user = null;
r = await call({ action: 'key' }, { Authorization: 'Bearer nope' });
ok(r.status === 401, 'the browser key: signed in only');

// the browser key is made once
PL.user = { id: JORDAN, email: 'jordan@example.com' };
r = await call({ action: 'key' }, { Authorization: 'Bearer jwt' });
const key1 = r.body.publicKey;
r = await call({ action: 'key' }, { Authorization: 'Bearer jwt' });
ok(key1 && key1 === r.body.publicKey && PL.db.push_settings[0].vapid_private && PL.db.push_settings[0].vapid_private.d, 'the browser key is made the first time and kept');

// one batch: Jordan (iPhone + browser), Riley (Android + a dead iPhone), Dana (a browser that's gone)
queue = [row(1, JORDAN, 'Riley made a sale'), row(2, RILEY, 'Jordan hit 33 appointments this week!'), row(3, DANA, 'Jordan recruited Sam')];
calls.length = 0;
r = await call({ action: 'send' }, { 'x-push-token': 'cron-token' });
ok(r.status === 200 && r.body.claimed === 3 && r.body.sent === 2 && r.body.dropped === 1 && r.body.forgot === 2, 'sent 2, dropped 1, forgot 2 dead devices: ' + JSON.stringify(r.body));
const apns = calls.find(c => c.url === 'https://api.push.apple.com/3/device/jordan-iphone');
ok(apns && apns.h['apns-topic'] === 'com.armanbig.paceledger' && apns.h['apns-push-type'] === 'alert' && apns.h['apns-collapse-id'] === 'win:1', 'iPhone: the app, an alert, replaces an older one for the same win');
ok(JSON.parse(apns.body).aps.alert.body === 'Riley made a sale' && JSON.parse(apns.body).url === '/', 'iPhone: the words and where a tap goes');
const ajwt = apns.h.authorization.replace(/^bearer /, '');
ok(dec(ajwt.split('.')[0]).kid === 'ABC123DEFG' && dec(ajwt.split('.')[1]).iss === 'TEAM123456' && await verifyJwt(ajwt, apple.publicKey, 'ES256'), 'iPhone: signed with the .p8 key (pasted with \\n), Key ID and Team ID');
const tok = calls.find(c => c.url === 'https://oauth2.googleapis.com/token');
const assertion = decodeURIComponent(tok.body.split('assertion=')[1]);
const ac = dec(assertion.split('.')[1]);
ok(ac.iss === SA.client_email && ac.scope === 'https://www.googleapis.com/auth/firebase.messaging' && await verifyJwt(assertion, google.publicKey, 'RS256'), 'Android: Google sign-in with the service account');
const fcm = calls.find(c => c.url === 'https://fcm.googleapis.com/v1/projects/pace-ledger-app/messages:send' && JSON.parse(c.body).message.token === 'riley-android');
const fm = JSON.parse(fcm.body).message;
ok(fcm.h.authorization === 'Bearer ya29.token' && fm.notification.body === 'Jordan hit 33 appointments this week!' && fm.data.url === '/'
  && fm.android.notification.icon === 'ic_stat_paceledger' && fm.android.notification.tag === 'win:2' && fm.android.notification.channel_id === 'team', 'Android: the words, the PaceLedger icon, the Team updates channel, replaces an older one');
const web = calls.find(c => c.url === 'https://push.example.com/jordan');
ok(web && web.h['content-encoding'] === 'aes128gcm' && /^vapid t=.+, k=/.test(web.h.authorization) && web.h.ttl === '86400' && web.h.topic.length <= 32, 'browser: encrypted, VAPID-signed, a day to arrive, a topic');
// header (salt, record size, key) + the message + 1 padding byte + the 16-byte tag
ok(web.body.length === 16 + 4 + 1 + 65 + Buffer.byteLength(JSON.stringify({ title: '🎉 Team win', body: 'Riley made a sale', url: '/', tag: 'win:1' })) + 1 + 16, 'browser: the encrypted message is the right size');
// and the browser can open it: decrypt with the browser's private key
{
  const b = new Uint8Array(web.body), salt = b.slice(0, 16), asPub = b.slice(21, 86), ct = b.slice(86);
  const serverPub = await subtle.importKey('raw', asPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await subtle.deriveBits({ name: 'ECDH', public: serverPub }, browserKeys.privateKey, 256));
  const hkdf = async (salt, ikm, info, len) => new Uint8Array(await subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info },
    await subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), len * 8));
  const te = new TextEncoder(), uaPub = S.unb64u(WEB_KEYS.p256dh);
  const ikm = await hkdf(S.unb64u(WEB_KEYS.auth), shared, S.concat(te.encode('WebPush: info\0'), uaPub, asPub), 32);
  const cek = await hkdf(salt, ikm, te.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, te.encode('Content-Encoding: nonce\0'), 12);
  const plain = new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv: nonce }, await subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']), ct));
  const msg = JSON.parse(new TextDecoder().decode(plain.slice(0, plain.lastIndexOf(2))));
  ok(msg.title === '🎉 Team win' && msg.body === 'Riley made a sale' && msg.tag === 'win:1', 'browser: the browser can decrypt it back to the words');
}
ok(PL.db.push_devices.map(d => d.id).join() === 'd1,d2,d3', 'the dead iPhone and the gone browser are forgotten');
ok(PL.db.push_outbox.every(o => o.sent_at), 'all three are done (Dana has nowhere left to send)');
ok(/web 410/.test(PL.db.push_outbox.find(o => o.id === 3).error), 'and says why');

// Apple down: try again later
apnsStatus = 503;
queue = [row(4, JORDAN, 'Morgan posted in MegaPhone')];
PL.db.push_devices = PL.db.push_devices.filter(d => d.id !== 'd2');
r = await call({ action: 'send' }, { 'x-push-token': 'cron-token' });
ok(r.body.retry === 1 && !PL.db.push_outbox.find(o => o.id === 4).sent_at && /apns InternalServerError/.test(PL.db.push_outbox.find(o => o.id === 4).error), 'Apple down: left for a retry, with the reason');
ok(PL.db.push_devices.some(d => d.id === 'd1'), 'and the iPhone is kept');
apnsStatus = 200;

// iPhone not set up yet: skipped, not retried forever
const keep = process.env.APNS_KEY; delete process.env.APNS_KEY;
queue = [row(5, JORDAN, 'Dana made a sale')];
r = await call({ action: 'send' }, { 'x-push-token': 'cron-token' });
ok(r.body.dropped === 1 && PL.db.push_outbox.find(o => o.id === 5).error === 'ios_not_set_up', 'iPhone push not set up: skipped, says so');
process.env.APNS_KEY = keep;

// "Send a test": straight to your own devices, with each result
PL.db.push_devices.push({ id: 'd6', user_id: JORDAN, platform: 'web', token: 'https://push.example.com/jordan2', keys: WEB_KEYS, label: 'Firefox' });
r = await call({ action: 'test' }, { Authorization: 'Bearer jwt' });
ok(r.status === 200 && r.body.devices.length === 2 && r.body.devices.every(d => d.ok), 'a test reaches each of my devices: ' + JSON.stringify(r.body.devices));
PL.user = { id: DANA, email: 'dana@example.com' };
r = await call({ action: 'test' }, { Authorization: 'Bearer jwt' });
ok(r.status === 400 && r.body.error === 'no_devices', 'no devices yet: says so');

console.log(failures ? `${failures} FAILED` : 'ALL PUSH SEND TESTS PASSED');
process.exit(failures ? 1 : 0);

// How push-send reaches each kind of device, with nothing but Web Crypto:
//   iPhone   Apple's push service (APNs), signed with the .p8 push key
//   Android  Firebase Cloud Messaging (FCM v1), with a service account
//   browser  Web Push: VAPID-signed, the message encrypted for that browser
//            (RFC 8291, aes128gcm)
// Each send says whether it worked, and whether the device is gone for
// good (so push-send forgets it).

export type Msg = { title: string; body: string; url: string; collapse?: string | null };
export type Result = { ok: boolean; gone?: boolean; skip?: string; error?: string };

const enc = new TextEncoder();
const subtle = crypto.subtle;

export function b64u(buf: ArrayBuffer | Uint8Array): string {
  const a = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < a.length; i++) s += String.fromCharCode(a[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function unb64u(s: string): Uint8Array {
  let t = String(s).replace(/-/g, '+').replace(/_/g, '/').replace(/\s+/g, '');
  t += '='.repeat((4 - (t.length % 4)) % 4);
  const bin = atob(t);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
export function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
// A PEM key as pasted (real line breaks, or "\n" written out) -> DER bytes.
export function pemToDer(pem: string): Uint8Array {
  const body = String(pem).replace(/\\n/g, '\n').replace(/-----(BEGIN|END)[^-]*-----/g, '').replace(/\s+/g, '');
  return unb64u(body.replace(/\+/g, '-').replace(/\//g, '_'));
}

async function signJwt(header: Record<string, unknown>, payload: Record<string, unknown>, key: CryptoKey, alg: 'ES256' | 'RS256'): Promise<string> {
  const data = `${b64u(enc.encode(JSON.stringify(header)))}.${b64u(enc.encode(JSON.stringify(payload)))}`;
  const sig = await subtle.sign(alg === 'ES256' ? { name: 'ECDSA', hash: 'SHA-256' } : { name: 'RSASSA-PKCS1-v1_5' }, key, enc.encode(data));
  return `${data}.${b64u(sig)}`;
}

// ---------- iPhone: APNs ----------
export type ApnsConfig = { key: string; keyId: string; teamId: string; bundleId: string; sandbox?: boolean };
let apnsCache: { jwt: string; at: number; keyId: string } | null = null;
export async function apnsJwt(cfg: ApnsConfig, now = Date.now()): Promise<string> {
  // Apple wants a new token at most every 20 minutes and at least every hour.
  if (apnsCache && apnsCache.keyId === cfg.keyId && now - apnsCache.at < 40 * 60_000) return apnsCache.jwt;
  const key = await subtle.importKey('pkcs8', pemToDer(cfg.key), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const jwt = await signJwt({ alg: 'ES256', kid: cfg.keyId }, { iss: cfg.teamId, iat: Math.floor(now / 1000) }, key, 'ES256');
  apnsCache = { jwt, at: now, keyId: cfg.keyId };
  return jwt;
}
export async function sendApns(cfg: ApnsConfig, token: string, m: Msg): Promise<Result> {
  const host = cfg.sandbox ? 'https://api.sandbox.push.apple.com' : 'https://api.push.apple.com';
  const headers: Record<string, string> = {
    authorization: `bearer ${await apnsJwt(cfg)}`, 'apns-topic': cfg.bundleId, 'apns-push-type': 'alert',
    'apns-priority': '10', 'content-type': 'application/json',
  };
  if (m.collapse) headers['apns-collapse-id'] = m.collapse.slice(0, 64);
  const res = await fetch(`${host}/3/device/${encodeURIComponent(token)}`, {
    method: 'POST', headers, body: JSON.stringify({ aps: { alert: { title: m.title, body: m.body }, sound: 'default' }, url: m.url }),
  });
  if (res.status === 200) return { ok: true };
  const reason = String(((await res.json().catch(() => ({}))) as { reason?: string }).reason || res.status);
  return { ok: false, gone: res.status === 410 || ['BadDeviceToken', 'Unregistered', 'DeviceTokenNotForTopic'].includes(reason), error: `apns ${reason}` };
}

// ---------- Android: FCM v1 ----------
export type ServiceAccount = { project_id: string; client_email: string; private_key: string; token_uri?: string };
let fcmCache: { token: string; until: number; email: string } | null = null;
export async function fcmAccessToken(sa: ServiceAccount, now = Date.now()): Promise<string> {
  if (fcmCache && fcmCache.email === sa.client_email && now < fcmCache.until) return fcmCache.token;
  const key = await subtle.importKey('pkcs8', pemToDer(sa.private_key), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const iat = Math.floor(now / 1000);
  const aud = sa.token_uri || 'https://oauth2.googleapis.com/token';
  const assertion = await signJwt({ alg: 'RS256', typ: 'JWT' },
    { iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud, iat, exp: iat + 3600 }, key, 'RS256');
  const res = await fetch(aud, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: `grant_type=${encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer')}&assertion=${assertion}`,
  });
  const j = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string };
  if (!res.ok || !j.access_token) throw new Error(`fcm_auth ${j.error || res.status}`);
  fcmCache = { token: j.access_token, until: now + Math.max(60, (j.expires_in || 3600) - 300) * 1000, email: sa.client_email };
  return j.access_token;
}
export async function sendFcm(sa: ServiceAccount, token: string, m: Msg): Promise<Result> {
  let access: string;
  try { access = await fcmAccessToken(sa); } catch (e) { return { ok: false, error: String((e as Error).message || e) }; }
  // The app makes the "Team updates" channel (src/push.js); the brass tint
  // matches appointment reminders.
  const notification: Record<string, string> = { icon: 'ic_stat_paceledger', color: '#C49A3C', sound: 'default', channel_id: 'team' };
  if (m.collapse) notification.tag = m.collapse;
  const res = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
    method: 'POST', headers: { authorization: `Bearer ${access}`, 'content-type': 'application/json' },
    body: JSON.stringify({ message: { token, notification: { title: m.title, body: m.body }, data: { url: m.url }, android: { priority: 'HIGH', notification } } }),
  });
  if (res.ok) return { ok: true };
  const j = (await res.json().catch(() => ({}))) as { error?: { status?: string; message?: string; details?: { errorCode?: string }[] } };
  const code = (j.error && j.error.details && j.error.details.map(d => d.errorCode).find(Boolean)) || (j.error && j.error.status) || String(res.status);
  const gone = res.status === 404 || code === 'UNREGISTERED' || code === 'SENDER_ID_MISMATCH'
    || (res.status === 400 && /registration token/i.test((j.error && j.error.message) || ''));
  return { ok: false, gone, error: `fcm ${code}` };
}

// ---------- Browsers: Web Push ----------
export type Vapid = { publicKey: string; privateJwk: JsonWebKey; subject: string };
// A new key pair for the server's browser-push identity (made once).
export async function makeVapidKeys(): Promise<{ publicKey: string; privateJwk: JsonWebKey }> {
  const kp = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair;
  return { publicKey: b64u(await subtle.exportKey('raw', kp.publicKey)), privateJwk: await subtle.exportKey('jwk', kp.privateKey) };
}
async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, bytes: number): Promise<Uint8Array> {
  const key = await subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, bytes * 8));
}
// A raw P-256 private key (d) and its public key -> an ECDH key (tests use
// the RFC's fixed keys; real sends make a fresh pair each time).
export async function ecdhKeyFromRaw(d: Uint8Array, pub: Uint8Array): Promise<CryptoKeyPair> {
  const jwk = { kty: 'EC', crv: 'P-256', d: b64u(d), x: b64u(pub.slice(1, 33)), y: b64u(pub.slice(33, 65)), ext: true };
  const privateKey = await subtle.importKey('jwk', jwk, { name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const publicKey = await subtle.importKey('raw', pub, { name: 'ECDH', namedCurve: 'P-256' }, true, []);
  return { privateKey, publicKey };
}
// RFC 8291: the message, encrypted so only that browser can read it.
export async function encryptWebPush(plain: Uint8Array, p256dh: string, auth: string,
  fixed?: { serverKeys: CryptoKeyPair; salt: Uint8Array }): Promise<Uint8Array> {
  const uaPublic = unb64u(p256dh);
  const authSecret = unb64u(auth);
  const as = fixed ? fixed.serverKeys : await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']) as CryptoKeyPair;
  const asPublic = new Uint8Array(await subtle.exportKey('raw', as.publicKey));
  const salt = fixed ? fixed.salt : crypto.getRandomValues(new Uint8Array(16));
  const uaKey = await subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdhSecret = new Uint8Array(await subtle.deriveBits({ name: 'ECDH', public: uaKey }, as.privateKey, 256));
  const ikm = await hkdf(authSecret, ecdhSecret, concat(enc.encode('WebPush: info\0'), uaPublic, asPublic), 32);
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const aes = await subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const cipher = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv: nonce, tagLength: 128 }, aes, concat(plain, new Uint8Array([2]))));
  const rs = new Uint8Array([0, 0, 0x10, 0]); // record size 4096
  return concat(salt, rs, new Uint8Array([asPublic.length]), asPublic, cipher);
}
export async function vapidAuth(v: Vapid, endpoint: string, now = Date.now()): Promise<string> {
  const key = await subtle.importKey('jwk', { ...v.privateJwk, key_ops: ['sign'] }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const jwt = await signJwt({ typ: 'JWT', alg: 'ES256' },
    { aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: v.subject }, key, 'ES256');
  return `vapid t=${jwt}, k=${v.publicKey}`;
}
export async function sendWebPush(v: Vapid, sub: { endpoint: string; p256dh: string; auth: string }, m: Msg): Promise<Result> {
  const body = await encryptWebPush(enc.encode(JSON.stringify({ title: m.title, body: m.body, url: m.url, tag: m.collapse || undefined })), sub.p256dh, sub.auth);
  const headers: Record<string, string> = {
    authorization: await vapidAuth(v, sub.endpoint), TTL: '86400', Urgency: 'high',
    'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream',
  };
  // Topic: a newer message with the same one replaces a waiting one (max 32 URL-safe characters).
  if (m.collapse) headers.Topic = b64u(new Uint8Array(await subtle.digest('SHA-256', enc.encode(m.collapse))).slice(0, 24));
  const res = await fetch(sub.endpoint, { method: 'POST', headers, body });
  if (res.status >= 200 && res.status < 300) return { ok: true };
  return { ok: false, gone: res.status === 404 || res.status === 410, error: `web ${res.status}` };
}

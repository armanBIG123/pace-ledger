// ---------------------------------------------------------------------
// Push notifications: team wins, high-fives, challenge moves, badges,
// MegaPhone posts and Urgent help, on the phone apps and in browsers.
//
// The phone apps use the PushNotifications plugin (app builds from 1.0.2
// on; older builds say "update the app"). Browsers use Web Push with the
// small service worker in public/push-sw.js. Either way the device is
// saved with push_register, and the database decides who hears about what
// (see supabase/migrations/20261128200000_push_notifications.sql).
//
// On iPhone and Android, appointment reminders and push share one
// notifications permission, so anyone who allowed reminders gets push too,
// with no second question. Each kind can be turned off in Notifications.
// ---------------------------------------------------------------------
import { Capacitor, registerPlugin } from '@capacitor/core';
import { supabase } from './supabaseClient.js';
import { isAndroidApp, isNativeApp } from './native.js';

const PushNotifications = registerPlugin('PushNotifications');
const DEVICE_KEY = 'pl_push_device';
export const PUSH_DISMISS_KEY = 'pl_push_prompt_dismissed';

// What can be turned off, in the order Notifications shows them.
export const PUSH_KINDS = [
  { key: 'wins', label: 'Team wins', sub: 'Sales, recruits, licenses, promotions and 33-appointment weeks on your team.', activity: true },
  { key: 'cheers', label: 'High-fives', sub: 'When someone reacts to one of your wins.', activity: true },
  { key: 'challenges', label: 'Challenges', sub: 'When you move into the top 3, or someone passes you.', activity: true },
  { key: 'badges', label: 'Badges', sub: 'When you earn a new badge.', activity: true },
  { key: 'megaphone', label: 'MegaPhone', sub: 'New posts from leadership.' },
  { key: 'urgent', label: 'Urgent help', sub: 'When someone on your team asks for a hand in Urgent.', leaders: true },
];

const storage = {
  get(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } },
  set(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
};

export function nativePushReady() {
  try { return isNativeApp() && Capacitor.isPluginAvailable('PushNotifications'); } catch { return false; }
}
const iosBrowser = () => /iPhone|iPad|iPod/.test(navigator.userAgent || '') && !isNativeApp();
export function webPushReady() {
  return !isNativeApp() && typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

// Where this device stands:
//   'granted' | 'prompt' | 'denied'  the usual
//   'update-app'   a phone app from before push (1.0.1 and older)
//   'ios-browser'  Safari on an iPhone: notifications come in the app
//   'unsupported'  a browser that can't show them
export async function pushPermission() {
  if (isNativeApp()) {
    if (!nativePushReady()) return 'update-app';
    try {
      const p = (await PushNotifications.checkPermissions()).receive;
      return p === 'granted' ? 'granted' : p === 'denied' ? 'denied' : 'prompt';
    } catch { return 'unsupported'; }
  }
  if (!webPushReady()) return iosBrowser() ? 'ios-browser' : 'unsupported';
  const p = Notification.permission;
  return p === 'granted' ? 'granted' : p === 'denied' ? 'denied' : 'prompt';
}

// A name for this device in Notifications ("Chrome on Windows").
export function deviceLabel() {
  if (isNativeApp()) return isAndroidApp() ? 'Android app' : 'iPhone app';
  const ua = navigator.userAgent || '';
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox'
    : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone'
    : /Mac OS X/.test(ua) ? 'Mac' : /CrOS/.test(ua) ? 'Chromebook' : /Linux/.test(ua) ? 'Linux' : '';
  return os ? `${browser} on ${os}` : browser;
}

const thisDevice = () => storage.get(DEVICE_KEY);

async function save(platform, token, keys) {
  const { error } = await supabase.rpc('push_register', { p_platform: platform, p_token: token, p_keys: keys || null, p_label: deviceLabel() });
  if (error) return { ok: false, error: error.message || 'save_failed' };
  storage.set(DEVICE_KEY, { platform, token });
  window.dispatchEvent(new Event('paceledger:push-changed'));
  return { ok: true };
}

// ---- phone apps ----
let nativeToken = null;
async function nativeRegister() {
  if (isAndroidApp()) {
    // Its own channel, so people can tune it in Android's settings.
    await PushNotifications.createChannel({ id: 'team', name: 'Team updates', description: 'Wins, high-fives, challenges and MegaPhone posts', importance: 4, visibility: 1 }).catch(() => {});
  }
  const token = await new Promise((resolve, reject) => {
    const handles = [];
    const done = fn => v => { handles.forEach(h => h.then(x => x.remove())); clearTimeout(t); fn(v); };
    const t = setTimeout(done(reject), 20000, new Error('timeout'));
    handles.push(PushNotifications.addListener('registration', done(r => resolve(r && r.value))));
    handles.push(PushNotifications.addListener('registrationError', done(e => reject(new Error((e && e.error) || 'registration_failed')))));
    PushNotifications.register().catch(done(reject));
  });
  if (!token) return { ok: false, error: 'no_token' };
  nativeToken = token;
  return save(isAndroidApp() ? 'android' : 'ios', token, null);
}

// ---- browsers ----
const fromB64u = s => {
  const b = atob(String(s).replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((String(s).length + 3) % 4));
  return Uint8Array.from(b, c => c.charCodeAt(0));
};
const sameBytes = (a, b) => a && b && a.byteLength === b.byteLength && new Uint8Array(a).every((x, i) => x === new Uint8Array(b)[i]);

async function serverKey() {
  const { data } = await supabase.rpc('push_public_key');
  if (data) return data;
  // Not made yet: the server makes it the first time it's asked.
  const { data: made, error } = await supabase.functions.invoke('push-send', { body: { action: 'key' } });
  if (error || !made || !made.publicKey) throw new Error('no_key');
  return made.publicKey;
}

async function webRegister() {
  const reg = await navigator.serviceWorker.register('/push-sw.js', { scope: '/' });
  await navigator.serviceWorker.ready;
  const key = fromB64u(await serverKey());
  let sub = await reg.pushManager.getSubscription();
  // A subscription made with another key can't receive ours.
  if (sub && sub.options && sub.options.applicationServerKey && !sameBytes(sub.options.applicationServerKey, key)) {
    await sub.unsubscribe().catch(() => {});
    sub = null;
  }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  const j = sub.toJSON();
  return save('web', j.endpoint, j.keys);
}

// Asks (if needed) and turns notifications on for this device.
// Returns { ok } or { ok: false, error: 'denied' | … }.
export async function enablePush() {
  try {
    if (isNativeApp()) {
      if (!nativePushReady()) return { ok: false, error: 'update-app' };
      let p = (await PushNotifications.checkPermissions()).receive;
      if (p !== 'granted') p = (await PushNotifications.requestPermissions()).receive;
      if (p !== 'granted') return { ok: false, error: 'denied' };
      return await nativeRegister();
    }
    if (!webPushReady()) return { ok: false, error: 'unsupported' };
    const p = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
    if (p !== 'granted') return { ok: false, error: 'denied' };
    return await webRegister();
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }
}

// Quietly keeps this device registered when notifications are already
// allowed (tokens change now and then; this also covers reminders having
// been allowed on the phone).
export async function syncPush() {
  if ((await pushPermission()) !== 'granted') return { ok: false, error: 'not_allowed' };
  return enablePush();
}

// Before signing out: this device stops getting this person's notifications.
export async function forgetThisDevice() {
  const d = thisDevice();
  storage.set(DEVICE_KEY, null);
  if (!d || !d.token) return;
  try { await supabase.rpc('push_unregister', { p_token: d.token }); } catch { /* offline: the next person to sign in here takes the device over */ }
}

export const isThisDevice = token => {
  const d = thisDevice();
  return !!(d && d.token === token) || (!!nativeToken && nativeToken === token);
};

// ---- tapping a notification opens where it points ----
function openPath(url) {
  try {
    const u = new URL(url || '/', window.location.origin);
    if (u.origin !== window.location.origin) return;
    window.history.pushState(null, '', `${u.pathname}${u.search}${u.hash}`);
    window.dispatchEvent(new PopStateEvent('popstate'));
  } catch { /* a bad link: stay put */ }
}
export function onPushTapped(fn = openPath) {
  if (isNativeApp()) {
    if (!nativePushReady()) return () => {};
    let handle = null, stopped = false;
    PushNotifications.addListener('pushNotificationActionPerformed', a => {
      const data = (a && a.notification && a.notification.data) || {};
      fn(data.url || '/');
    }).then(h => { if (stopped) h.remove(); else handle = h; });
    return () => { stopped = true; handle?.remove(); };
  }
  if (!('serviceWorker' in navigator)) return () => {};
  const onMsg = e => { if (e.data && e.data.type === 'pl-push-open') fn(e.data.url || '/'); };
  navigator.serviceWorker.addEventListener('message', onMsg);
  return () => navigator.serviceWorker.removeEventListener('message', onMsg);
}

// ---- settings ----
export async function fetchPushSettings(userId) {
  const [prefs, devices] = await Promise.all([
    supabase.from('notification_prefs').select('*').eq('user_id', userId).maybeSingle(),
    supabase.from('push_devices').select('id, platform, label, token, created_at, last_seen_at').eq('user_id', userId).order('last_seen_at', { ascending: false }),
  ]);
  const p = prefs.data || {};
  return {
    prefs: Object.fromEntries(PUSH_KINDS.map(k => [k.key, p[k.key] !== false])),
    devices: (devices.data || []).map(d => ({ ...d, here: isThisDevice(d.token) })),
    error: prefs.error || devices.error ? 'load_failed' : null,
  };
}
export async function savePushPref(userId, key, on) {
  const { error } = await supabase.from('notification_prefs').upsert({ user_id: userId, [key]: !!on, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
  return !error;
}
export async function removePushDevice(id, token) {
  const { error } = await supabase.from('push_devices').delete().eq('id', id);
  if (!error && isThisDevice(token)) storage.set(DEVICE_KEY, null);
  return !error;
}
// "Send a test": { devices: [{ platform, label, ok, error }] } or { error }.
export async function sendTestPush() {
  const { data, error } = await supabase.functions.invoke('push-send', { body: { action: 'test' } });
  if (error) {
    let body = null;
    try { body = await error.context.json(); } catch { /* not JSON */ }
    return { error: (body && body.error) || 'failed' };
  }
  return data || { error: 'failed' };
}

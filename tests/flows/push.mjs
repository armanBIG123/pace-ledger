// Push notifications in the browser: the Today card, Notifications under
// your name (turn on, a test, what to tell you about, devices), a clicked
// notification opening where it points, and signing out stopping them.
// Also the service worker itself, with a real push delivered to it.
// Usage: node tests/flows/push.mjs (after tests/tools/build-app.mjs; npm test runs it all)
import fs from 'node:fs';
import path from 'node:path';
import { serve, openApp, shot, closeBrowser, getBrowser, OUT, APP } from '../tools/browser.mjs';
const [dist = APP, shotsArg] = process.argv.slice(2);
const SHOTS = shotsArg || path.join(OUT, 'shots/push');
fs.rmSync(SHOTS, { recursive: true, force: true });
const { srv, url } = await serve(dist);
let failures = 0;
const ok = (c, m) => { if (c) console.log('ok', m); else { failures++; console.log('FAIL', m); } };

const MORGAN = { id: '11111111-1111-1111-1111-111111111111', email: 'morgan@example.com' };
const JORDAN = { id: '22222222-2222-2222-2222-222222222222', email: 'jordan@example.com' };
const LEE = { id: '77777777-7777-7777-7777-777777777777', email: 'lee@example.com' };
const P = (id, name, role = 'advisor', sys = 's-big') => ({ id, display_name: name, role, solar_system_id: sys, manager_id: role === 'super_admin' ? null : MORGAN.id, created_at: '2026-06-01T00:00:00Z', hierarchy_tier: 'SA', activity_tools: null });
const db = () => ({
  profiles: [P(MORGAN.id, 'Morgan Lee', 'super_admin'), P(JORDAN.id, 'Jordan Ellis'), P(LEE.id, 'Lee Tran', 'advisor', 's-bhb')],
  solar_systems: [{ id: 's-big', short_name: 'BIG', name: 'Big Insurance Network', activity_tools_default: true },
    { id: 's-bhb', short_name: 'BHB', name: 'Big Huge Business', activity_tools_default: false }],
  org_directory: [], push_devices: [], notification_prefs: [],
  chat_rules: [{ user_id: MORGAN.id, accepted_at: '2026-09-01T00:00:00Z' }, { user_id: JORDAN.id, accepted_at: '2026-09-01T00:00:00Z' }],
});
// The server side, like the migration and push-send: register moves a
// device to whoever is signed in; the key; a test reaches your devices.
const SETUP = `window.__PL_SETUP = function (PL) {
  PL.rpc.push_public_key = () => 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4';
  PL.rpc.push_register = a => {
    if (a.p_platform === 'web' && !(a.p_keys && a.p_keys.p256dh && a.p_keys.auth)) throw new Error('bad_keys');
    PL.db.push_devices = PL.db.push_devices.filter(d => d.token !== a.p_token);
    PL.db.push_devices.push({ id: 'dev-' + PL.db.push_devices.length, user_id: PL.user.id, platform: a.p_platform, token: a.p_token, keys: a.p_keys, label: a.p_label, created_at: new Date().toISOString(), last_seen_at: new Date().toISOString() });
    return null;
  };
  PL.rpc.push_unregister = a => { PL.db.push_devices = PL.db.push_devices.filter(d => !(d.token === a.p_token && d.user_id === PL.user.id)); return null; };
  PL.fn['push-send'] = b => {
    if (b.action !== 'test') throw new Error('unknown');
    const mine = PL.db.push_devices.filter(d => d.user_id === PL.user.id);
    if (!mine.length) { const e = new Error('no_devices'); e.status = 400; throw e; }
    PL.tests = (PL.tests || 0) + 1;
    return { devices: mine.map(d => ({ platform: d.platform, label: d.label, ok: true, error: null })) };
  };
};`;
// A browser that can do push, without a real push service: the permission
// question, the service worker and the subscription are stand-ins.
const FAKE_PUSH = perm => `(() => {
  // Kept across reloads, like a real browser.
  const keep = (k, v) => { if (v === undefined) return JSON.parse(sessionStorage.getItem(k) || 'null'); sessionStorage.setItem(k, JSON.stringify(v)); };
  let permission = keep('__perm') || ${JSON.stringify(perm)};
  window.__asked = 0;
  Object.defineProperty(Notification, 'permission', { get: () => permission });
  Notification.requestPermission = async () => { window.__asked++; if (permission === 'default') permission = window.__answer || 'granted'; keep('__perm', permission); return permission; };
  const makeSub = (endpoint, key) => ({ endpoint, options: { applicationServerKey: key },
    toJSON() { return { endpoint: this.endpoint, keys: { p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', auth: 'tBHItJI5svbpez7KI4CCXg' } }; },
    unsubscribe: async () => { sub = null; keep('__sub', 0); return true; } });
  const saved = keep('__sub');
  let sub = saved ? makeSub(saved.endpoint, Uint8Array.from(saved.key)) : null;
  const key = () => sub && sub.options.applicationServerKey;
  const pushManager = {
    getSubscription: async () => sub,
    subscribe: async o => {
      const n = (keep('__subscribed') || 0) + 1;
      keep('__subscribed', n);
      sub = makeSub('https://fcm.googleapis.com/fcm/send/fake-' + n, new Uint8Array(o.applicationServerKey).buffer);
      keep('__sub', { endpoint: sub.endpoint, key: [...new Uint8Array(o.applicationServerKey)] });
      return sub;
    },
  };
  const reg = { pushManager, scope: location.origin + '/' };
  const sw = new EventTarget();
  sw.register = async (u, o) => { window.__swRegistered = u + ' ' + (o && o.scope); return reg; };
  sw.ready = Promise.resolve(reg);
  sw.getRegistration = async () => reg;
  Object.defineProperty(navigator, 'serviceWorker', { get: () => sw });
  window.__click = url => sw.dispatchEvent(new MessageEvent('message', { data: { type: 'pl-push-open', url } }));
})();`;
const open = (who, { perm = 'default', data = db(), ...opts } = {}) => openApp(url, { user: who, db: data, factors: [] }, { width: 1280, height: 900, init: [SETUP, FAKE_PUSH(perm)], ...opts });
const waitToday = page => page.locator('button:visible', { hasText: 'Today' }).first().waitFor({ timeout: 15000 });
const state = page => page.evaluate(() => ({ devices: window.__PL.db.push_devices, prefs: window.__PL.db.notification_prefs, calls: window.__PL.calls.filter(c => c.rpc || c.fn), asked: window.__asked, sw: window.__swRegistered, subscribed: JSON.parse(sessionStorage.getItem('__subscribed') || '0') }));
const errorsOk = page => {
  const bad = page.errors.filter(e => !/not mocked|favicon|Failed to load resource|ERR_/.test(e));
  if (bad.length) console.log(bad.join('\n'));
  return !bad.length;
};
const openNotifications = async page => {
  await page.locator('.tr-header-account').click();
  await page.locator('#tr-acct-menu').getByRole('menuitem', { name: 'Notifications' }).click();
  await page.locator('.tr-notif').waitFor();
  await page.waitForTimeout(300);
};

try {
  // ---- 1. The service worker: a real push, shown as a notification ----
  // (Headless Chromium can't show notifications, so the worker's
  // showNotification records what it was asked to show.)
  {
    const b = await getBrowser();
    const ctx = await b.newContext();
    const page = await ctx.newPage();
    await page.goto(`${url}/support.html`);
    await page.evaluate(async () => { await navigator.serviceWorker.register('/push-sw.js', { scope: '/' }); await navigator.serviceWorker.ready; });
    const worker = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
    ok(/\/push-sw\.js$/.test(worker.url()), 'the service worker registers at the site root');
    await worker.evaluate(() => {
      self.__shown = [];
      ServiceWorkerRegistration.prototype.showNotification = async function (title, o) { self.__shown.push({ title, ...o }); };
    });
    const cdp = await ctx.newCDPSession(page);
    const regs = [];
    cdp.on('ServiceWorker.workerRegistrationUpdated', e => regs.push(...e.registrations));
    await cdp.send('ServiceWorker.enable');
    await page.waitForTimeout(400);
    const push = data => cdp.send('ServiceWorker.deliverPushMessage', { origin: url, registrationId: regs[0].registrationId, data });
    await push(JSON.stringify({ title: '🎉 Team win', body: 'Riley Park made a sale', url: '/clients', tag: 'win:9' }));
    await page.waitForTimeout(500);
    let shown = await worker.evaluate(() => self.__shown);
    ok(shown.length === 1 && shown[0].title === '🎉 Team win' && shown[0].body === 'Riley Park made a sale' && shown[0].tag === 'win:9' && shown[0].renotify, 'a push shows as a notification: ' + JSON.stringify(shown[0] || null));
    ok(shown[0] && shown[0].data.url === '/clients' && shown[0].icon === '/app-icon-1024.png' && shown[0].badge === '/push-badge.png', 'with where it opens, the app icon and the badge');
    await push('not json');
    await page.waitForTimeout(400);
    shown = await worker.evaluate(() => self.__shown);
    ok(shown.length === 2 && shown[1].title === 'PaceLedger' && shown[1].body === 'not json' && shown[1].data.url === '/', 'plain text still shows, as PaceLedger');
    ok(fs.statSync(path.join(dist, 'push-badge.png')).size > 500, 'the badge icon ships with the site');
    await ctx.close();
  }
  // Clicking one: focus PaceLedger and go there, or open it.
  {
    const code = fs.readFileSync(path.join(dist, 'push-sw.js'), 'utf8');
    const run = tabs => {
      const on = {}, log = [];
      const self = {
        location: { origin: 'https://big-pace-ledger.com' }, addEventListener: (t, f) => { on[t] = f; }, skipWaiting() {},
        clients: { claim: async () => {}, matchAll: async () => tabs.map(u => ({ url: u, focus: async () => log.push('focus ' + u), postMessage: m => log.push('post ' + JSON.stringify(m)) })),
          openWindow: async u => log.push('open ' + u) },
      };
      new Function('self', code)(self);
      return { on, log };
    };
    const click = async (tabs, data) => {
      const sw = run(tabs);
      let p = null;
      sw.on.notificationclick({ notification: { data, close: () => sw.log.push('close') }, waitUntil: x => { p = x; } });
      if (p) await p;
      return sw.log;
    };
    let log = await click(['https://big-pace-ledger.com/clients'], { url: '/chat/urgent' });
    ok(log.join('|') === 'close|focus https://big-pace-ledger.com/clients|post {"type":"pl-push-open","url":"/chat/urgent"}', 'PaceLedger open: focus it and go there: ' + log.join('|'));
    log = await click([], { url: '/chat/urgent' });
    ok(log.join('|') === 'close|open https://big-pace-ledger.com/chat/urgent', 'not open: open it there');
    log = await click([], { url: 'https://evil.example.com/' });
    ok(log.join('|') === 'close', 'a link to another site: nothing');
  }

  // ---- 2. An advisor: the Today card turns them on ----
  let page = await open(JORDAN);
  await waitToday(page);
  const card = page.locator('.tr-connect-slim', { hasText: 'Never miss a win' });
  await card.waitFor({ timeout: 8000 });
  ok(/team makes a sale or recruits, someone high-fives you, or a challenge changes/.test(await card.innerText()), 'Today offers notifications');
  let st = await state(page);
  ok(st.asked === 0 && !st.devices.length, 'nothing is asked until you tap Turn on');
  await shot(page, `${SHOTS}/01-today-card.png`);
  await card.getByRole('button', { name: 'Turn on' }).click();
  await card.waitFor({ state: 'detached', timeout: 8000 });
  st = await state(page);
  ok(st.asked === 1 && st.sw === '/push-sw.js /', 'the browser asked once, and the service worker registered');
  ok(st.devices.length === 1 && st.devices[0].platform === 'web' && /^https:\/\/fcm\.googleapis\.com\/fcm\/send\/fake-1$/.test(st.devices[0].token)
    && st.devices[0].keys.p256dh && st.devices[0].user_id === JORDAN.id, 'this browser is saved for Jordan, with its keys');
  ok(st.devices[0].label === 'Chrome on Linux', 'named after the browser: ' + st.devices[0].label);
  ok(st.calls.some(c => c.rpc === 'push_public_key'), 'with the server’s key');

  // ---- 3. Notifications under your name ----
  await openNotifications(page);
  let sheet = (await page.locator('.tr-notif').innerText()).replace(/\s+/g, ' ');
  ok(/This browser On/.test(sheet) && /On\. You'll hear about the things switched on below\./.test(sheet), 'this browser: On');
  ok(/Team wins/.test(sheet) && /High-fives/.test(sheet) && /Challenges/.test(sheet) && /Badges/.test(sheet) && /MegaPhone/.test(sheet), 'the five kinds an advisor gets');
  ok(!/Urgent help/.test(sheet), 'no Urgent help for an advisor (that goes to leaders)');
  ok(/Getting notifications Chrome on Linux · this browser/i.test(sheet), 'the device list: ' + sheet.split(/Getting notifications/i)[1]);
  const switches = page.locator('.tr-notif-kinds [role=switch]');
  ok(await switches.count() === 5 && (await switches.evaluateAll(els => els.every(e => e.checked))), 'all on to start');
  await shot(page, `${SHOTS}/02-notifications.png`);
  await page.locator('.tr-notif-kind', { hasText: 'High-fives' }).locator('.tr-switch').click();
  await page.waitForTimeout(400);
  st = await state(page);
  ok(st.prefs.length === 1 && st.prefs[0].user_id === JORDAN.id && st.prefs[0].cheers === false, 'High-fives off is saved');
  ok(!(await page.getByRole('switch', { name: 'High-fives' }).isChecked()), 'and shows off');
  await page.locator('.tr-notif-kind', { hasText: 'High-fives' }).locator('.tr-switch').click();
  await page.waitForTimeout(400);
  ok((await state(page)).prefs[0].cheers === true, 'and back on');
  // a test
  await page.getByRole('button', { name: 'Send a test' }).click();
  await page.locator('.tr-notif-msg').waitFor();
  ok(/Sent to Chrome on Linux\. It should arrive in a few seconds\./.test(await page.locator('.tr-notif-msg').innerText()), 'Send a test: ' + await page.locator('.tr-notif-msg').innerText());
  ok((await page.evaluate(() => window.__PL.tests)) === 1, 'the test went to push-send');
  await shot(page, `${SHOTS}/03-test-sent.png`);
  await page.keyboard.press('Escape');

  // ---- 4. Clicking a notification opens where it points ----
  await page.evaluate(() => window.__click('/chat/urgent'));
  await page.waitForTimeout(800);
  ok(/^\/chat/.test(new URL(page.url()).pathname) && /Urgent help Need a hand right now\?/.test((await page.locator('main').innerText()).replace(/\s+/g, ' ')), 'a clicked Urgent notification opens Urgent help');
  await page.evaluate(() => window.__click('/'));
  await page.waitForTimeout(800);
  ok(await page.locator('.tr-ov-hello').isVisible(), 'a clicked win opens Today');
  await page.evaluate(() => window.__click('https://evil.example.com/x'));
  await page.waitForTimeout(300);
  ok(new URL(page.url()).host === new URL(url).host, 'a link to another site is ignored');

  // ---- 5. Reload: kept registered quietly, no card ----
  await page.reload();
  await waitToday(page);
  await page.waitForTimeout(1200);
  st = await state(page);
  ok(st.asked === 0 && st.devices.length === 1 && st.subscribed === 1, 'after a reload it re-saves the same browser without asking');
  ok(await page.locator('.tr-connect-slim', { hasText: 'Never miss a win' }).count() === 0, 'no card once on');

  // ---- 6. Signing out stops them here ----
  await page.locator('.tr-header-account').click();
  await page.locator('#tr-acct-menu').getByRole('menuitem', { name: 'Sign out' }).click();
  await page.waitForTimeout(800);
  st = await state(page);
  ok(st.calls.some(c => c.rpc === 'push_unregister' && /fake-1$/.test(c.args.p_token)) && st.devices.length === 0, 'signing out removes this browser');
  ok(errorsOk(page), 'no errors');
  await page.close();

  // ---- 7. Not now, and a blocked browser ----
  page = await open(JORDAN);
  await waitToday(page);
  await page.locator('.tr-connect-slim', { hasText: 'Never miss a win' }).getByRole('button', { name: 'Not now' }).click();
  await page.reload();
  await waitToday(page);
  await page.waitForTimeout(1000);
  ok(await page.locator('.tr-connect-slim', { hasText: 'Never miss a win' }).count() === 0, '"Not now" hides the card on this device');
  await openNotifications(page);
  ok(await page.getByRole('button', { name: 'Turn on' }).isVisible(), 'Notifications still offers Turn on');
  ok(await page.getByRole('button', { name: 'Send a test' }).count() === 0, 'no test with no devices');
  await page.evaluate(() => { window.__answer = 'denied'; });
  await page.getByRole('button', { name: 'Turn on' }).click();
  await page.locator('.tr-notif-msg').waitFor();
  ok(/blocking notifications from PaceLedger/.test(await page.locator('.tr-notif-msg').innerText()), 'saying no: how to allow them');
  ok(/blocking notifications/.test(await page.locator('.tr-notif .tr-conn-sub').first().innerText()), 'and the status says blocked');
  await page.close();
  page = await open(JORDAN, { perm: 'denied' });
  await waitToday(page);
  await page.waitForTimeout(1000);
  ok(await page.locator('.tr-connect-slim', { hasText: 'Never miss a win' }).count() === 0, 'blocked: no card on Today');
  await page.close();

  // ---- 8. A leader: Urgent help too; a browser moves between people ----
  const shared = db();
  page = await open(MORGAN, { perm: 'granted', data: shared });
  await waitToday(page);
  await page.waitForTimeout(1200);
  st = await state(page);
  ok(st.asked === 0 && st.devices.length === 1 && st.devices[0].user_id === MORGAN.id, 'already allowed: saved for Morgan without a question');
  await openNotifications(page);
  sheet = (await page.locator('.tr-notif').innerText()).replace(/\s+/g, ' ');
  ok(/Urgent help/.test(sheet) && /asks for a hand in Urgent/.test(sheet) && await page.locator('.tr-notif-kinds [role=switch]').count() === 6, 'leaders also get Urgent help');
  // remove it from the list
  await page.locator('.tr-notif-devices li', { hasText: 'Chrome on Linux' }).getByRole('button', { name: 'Remove' }).click();
  await page.waitForTimeout(500);
  ok((await state(page)).devices.length === 0 && /Allowed, but this browser isn't set up yet/.test(await page.locator('.tr-notif .tr-conn-sub').first().innerText()), 'Remove takes it off; Turn on brings it back');
  await page.getByRole('button', { name: 'Turn on' }).click();
  await page.waitForTimeout(800);
  ok((await state(page)).devices.length === 1, 'back on');
  ok(errorsOk(page), 'no errors');
  await page.close();

  // ---- 9. Without activity tools: MegaPhone only ----
  page = await open(LEE);
  await page.locator('.tr-my-contracting').waitFor({ timeout: 15000 });
  ok(await page.locator('.tr-connect-slim', { hasText: 'Never miss a win' }).count() === 0, 'no Today, no card');
  await openNotifications(page);
  sheet = (await page.locator('.tr-notif').innerText()).replace(/\s+/g, ' ');
  ok(/MegaPhone/.test(sheet) && !/Team wins|High-fives|Challenges|Badges|Urgent help/.test(sheet), 'just MegaPhone');
  await page.close();

  // ---- 10. Phone ----
  page = await open(JORDAN, { width: 390, height: 844, mobile: true });
  await waitToday(page);
  await page.locator('.tr-connect-slim', { hasText: 'Never miss a win' }).waitFor({ timeout: 8000 });
  await shot(page, `${SHOTS}/04-phone-card.png`);
  await openNotifications(page);
  await shot(page, `${SHOTS}/05-phone-notifications.png`);
  const over = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  ok(!over, 'fits a phone');
  ok(errorsOk(page), 'no errors');
  await page.close();
} catch (e) {
  failures++;
  console.log('FAIL', e.stack || e);
} finally {
  await closeBrowser();
  srv.close();
}
console.log(failures ? `${failures} FAILED` : 'ALL PUSH FLOW TESTS PASSED');
process.exit(failures ? 1 : 0);

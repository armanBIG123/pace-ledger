// ---------------------------------------------------------------------
// native — the few things that work differently inside the iPhone app
// (Capacitor) than in a web browser. Every helper here is safe to call on
// the web: it either does the normal web thing or nothing at all.
// ---------------------------------------------------------------------
import { Capacitor, registerPlugin } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Share } from '@capacitor/share';
import { LocalNotifications } from '@capacitor/local-notifications';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { onSolarSystemSite } from './lib/brand.js';

export { onSolarSystemSite };

// The public address of the site. Links we hand to other people (intake
// forms, recruit sign-ups) must always point here, never at the app.
export const PUBLIC_SITE_URL = 'https://big-pace-ledger.com';

export function isNativeApp() {
  try { return Capacitor.isNativePlatform(); } catch { return false; }
}
export function isAndroidApp() {
  try { return Capacitor.getPlatform() === 'android'; } catch { return false; }
}

// Picking a photo. In the iPhone app, the photo picker offers "Take Photo",
// and iPhones close an app that opens the camera without a note in its
// settings saying why. That note is in every app build after 1.0.0, so the
// 1.0.0 app sends people to the website for this instead.
export async function canPickPhotos() {
  if (!isNativeApp() || isAndroidApp()) return true;
  try {
    const info = await CapApp.getInfo();
    return !!(info && info.version && info.version !== '1.0.0');
  } catch { return false; }
}

// Each solar system's own web address (solar_systems.app_url; Fides:
// https://portal.fidesinsurancegroup.com), from the list loaded at sign-in
// (App.jsx), and the signed-in person's solar system.
const ADDRESS = /^https:\/\/[a-z0-9.-]+$/i;
let siteAddresses = {};
let homeSystemId = null;
export function setSiteAddresses(systems, homeId) {
  siteAddresses = {};
  (systems || []).forEach(s => { if (s && s.id && ADDRESS.test(s.app_url || '')) siteAddresses[s.id] = s.app_url; });
  homeSystemId = homeId || null;
}

// Base for shareable links (invites, client intake forms): the solar
// system's own address when it has one (the signed-in person's, or the one
// the link is for); otherwise the real site when running in the app or on
// a solar system's address, else this site's root (not the screen you're
// on: screens have their own addresses, like /team/pace).
export function publicBaseUrl(systemId) {
  const own = siteAddresses[systemId || homeSystemId];
  if (own) return `${own}/`;
  return isNativeApp() || onSolarSystemSite() ? `${PUBLIC_SITE_URL}/` : `${window.location.origin}/`;
}

// Google and Zoom sign-ins finish on big-pace-ledger.com: Google only sends
// people back to the address it approved. From the phone app they open in a
// browser sheet; from a solar system's own address (Fides' portal), in a new
// tab, and onDone runs when the person comes back to this one. Anywhere
// else this page itself goes to Google or Zoom and back.
export const connectLeavesPage = () => !isNativeApp() && !onSolarSystemSite();
export function openOnMainSite(path, onDone) {
  window.open(`${PUBLIC_SITE_URL}${path}`, '_blank', 'noopener');
  if (onDone) window.addEventListener('focus', () => onDone(), { once: true });
}

// Opens a page in an in-app Safari sheet (sign-in pages for Google and
// Zoom must run in a real browser, not inside the app's web view). Calls
// onClose once the person closes the sheet.
export async function openInBrowserSheet(url, onClose) {
  if (!isNativeApp()) { window.location.href = url; return; }
  let handle = null;
  if (onClose) {
    handle = await Browser.addListener('browserFinished', () => {
      handle?.remove();
      onClose();
    });
  }
  try {
    await Browser.open({ url });
  } catch (e) {
    handle?.remove();
    throw e;
  }
}

// In the app: the iPhone share sheet (Messages, Mail, Copy, …).
// On the web: copy to the clipboard. Returns 'shared' | 'copied' | 'failed'.
export async function shareOrCopy({ text, url, title }) {
  if (isNativeApp()) {
    try {
      await Share.share({ title, text, url, dialogTitle: title });
      return 'shared';
    } catch {
      return 'failed'; // includes the person cancelling the sheet
    }
  }
  const value = [text, url].filter(Boolean).join(' ');
  try { await navigator.clipboard.writeText(value); return 'copied'; } catch {
    window.prompt('Copy this:', value);
    return 'failed';
  }
}

// Saves a CSV and hands it to the share sheet in the app (a browser-style
// download does nothing inside an iPhone app). Returns true if handled.
export async function shareCsvFile(filename, csv) {
  if (!isNativeApp()) return false;
  const written = await Filesystem.writeFile({ path: filename, data: csv, directory: Directory.Cache, encoding: Encoding.UTF8 });
  try {
    await Share.share({ title: filename, url: written.uri, dialogTitle: 'Export' });
  } catch { /* the person closed the share sheet — that's fine */ }
  return true;
}

// ---- appointment reminders (phone notifications) ---------------------

export const REMINDER_MINUTES = 30;

export async function reminderPermission() {
  if (!isNativeApp()) return 'unsupported';
  try { return (await LocalNotifications.checkPermissions()).display; } catch { return 'unsupported'; }
}
export async function requestReminderPermission() {
  if (!isNativeApp()) return 'unsupported';
  try { return (await LocalNotifications.requestPermissions()).display; } catch { return 'denied'; }
}
// Android 12+: reminders only arrive exactly on time if the person allows
// "Alarms & reminders" for PaceLedger. Always 'granted' elsewhere.
export async function exactReminderStatus() {
  if (!isAndroidApp()) return 'granted';
  try { return (await LocalNotifications.checkExactNotificationSetting()).exact_alarm || 'granted'; } catch { return 'granted'; }
}
// Opens Android's "Alarms & reminders" setting for PaceLedger and returns
// the result when the person comes back.
export async function requestExactReminders() {
  if (!isAndroidApp()) return 'granted';
  try { return (await LocalNotifications.changeExactNotificationSetting()).exact_alarm || 'denied'; } catch { return 'denied'; }
}

// Stable 31-bit number from an appointment id (notification ids must be ints).
function notificationId(key) {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0;
  return Math.abs(h) || 1;
}

// Removes every reminder PaceLedger scheduled (used on sign-out, so the
// next person on this phone never sees someone else's clients).
export async function clearAppointmentReminders() {
  if (!isNativeApp()) return;
  try {
    const pending = await LocalNotifications.getPending();
    const ours = (pending.notifications || []).filter(n => n.extra && n.extra.source === 'paceledger-appt');
    if (ours.length) await LocalNotifications.cancel({ notifications: ours.map(n => ({ id: n.id })) });
  } catch { /* nothing to clear */ }
}

// How long after an appointment starts the "How did it go?" nudge comes
// (and never sooner than 15 minutes after it ends), and when the morning
// catch-up for anything still unlogged arrives.
export const LOG_NUDGE_MINUTES = 60;
const AFTER_END_MINUTES = 15;
export const CATCH_UP_HOUR = 9;
// The evening check-in: 8:30 PM.
export const EVENING_HOUR = 20;
export const EVENING_MINUTE = 30;

// Replaces every reminder PaceLedger scheduled:
// - one 30 minutes before each upcoming appointment (yours, or one you're
//   presenting or training on), over the next two weeks;
// - "How did it go with …?" about an hour after each of your own
//   appointments that isn't logged yet starts (or once a longer one ends);
// - at 8:30 PM, one for that day's appointments still waiting for an
//   outcome (and how many older ones are too: olderUnlogged, the ones from
//   before `appointments` starts);
// - at 9 AM, one catch-up for any of yours still waiting for an outcome.
// The evening and 9 AM ones open "Log them all".
// It runs again whenever appointments change or the app comes back, so
// logging something takes its nudges away. iOS keeps at most 64 pending;
// this stays under that.
export async function syncAppointmentReminders(appointments, userId = null, { olderUnlogged = 0 } = {}) {
  if ((await reminderPermission()) !== 'granted') return;
  const pending = await LocalNotifications.getPending();
  const ours = (pending.notifications || []).filter(n => n.extra && n.extra.source === 'paceledger-appt');
  if (ours.length) await LocalNotifications.cancel({ notifications: ours.map(n => ({ id: n.id })) });

  const now = Date.now();
  const horizon = now + 14 * 24 * 60 * 60 * 1000;
  const startOf = a => (a.appointmentAt ? new Date(a.appointmentAt).getTime() : NaN);
  // When to ask how it went: an hour after it starts, or once a longer
  // one has ended.
  const nudgeAt = a => Math.max(startOf(a) + LOG_NUDGE_MINUTES * 60 * 1000, startOf(a) + ((Number(a.durationMinutes) || 0) + AFTER_END_MINUTES) * 60 * 1000);
  const kindOf = a => {
    const types = [a.presentationType, a.presentationTypeSecondary];
    return [types.includes('recruit') ? 'Recruit' : null, types.includes('sale') ? 'Sale' : null].filter(Boolean).join(' & ');
  };
  const notifications = [];

  (appointments || [])
    .filter(a => a.appointmentAt && !a.status)
    .map(a => ({ a, at: startOf(a) - REMINDER_MINUTES * 60 * 1000 }))
    .filter(x => x.at > now + 30 * 1000 && x.at < horizon)
    .sort((x, y) => x.at - y.at)
    .slice(0, 40)
    .forEach(({ a, at }) => notifications.push({
      id: notificationId(a.id),
      title: `${a.client} in ${REMINDER_MINUTES} minutes`,
      body: [kindOf(a) || 'Appointment', a.presenter ? `with ${a.presenter}` : null, a.zoomUrl ? 'Zoom link ready' : null].filter(Boolean).join(' · '),
      schedule: { at: new Date(at), allowWhileIdle: true },
      extra: { source: 'paceledger-appt', appointmentId: a.id, zoomUrl: a.zoomUrl || null },
    }));

  if (userId) {
    const unlogged = (appointments || []).filter(a => a.userId === userId && a.appointmentAt && !a.followUpCompletedAt);
    unlogged
      .map(a => ({ a, at: nudgeAt(a) }))
      .filter(x => x.at > now + 30 * 1000 && x.at < horizon)
      .sort((x, y) => x.at - y.at)
      .slice(0, 15)
      .forEach(({ a, at }) => notifications.push({
        id: notificationId(`log:${a.id}`),
        title: `How did it go with ${a.client}?`,
        body: 'Tap to log it. Takes about 10 seconds.',
        schedule: { at: new Date(at), allowWhileIdle: true },
        extra: { source: 'paceledger-appt', kind: 'log', appointmentId: a.id },
      }));

    // The next 8:30 PM: that day's appointments whose time to log has come.
    const evening = new Date(now);
    evening.setHours(EVENING_HOUR, EVENING_MINUTE, 0, 0);
    if (evening.getTime() <= now + 30 * 1000) evening.setDate(evening.getDate() + 1);
    const eveningMs = evening.getTime();
    const dayStart = new Date(evening);
    dayStart.setHours(0, 0, 0, 0);
    const dayStartMs = dayStart.getTime();
    const thatDay = unlogged
      .filter(a => startOf(a) >= dayStartMs && nudgeAt(a) <= eveningMs)
      .sort((x, y) => startOf(x) - startOf(y));
    if (thatDay.length) {
      const older = Math.max(0, Number(olderUnlogged) || 0) + unlogged.filter(a => startOf(a) < dayStartMs).length;
      const n = thatDay.length;
      const names = thatDay.slice(0, 2).map(a => a.client);
      notifications.push({
        id: notificationId('log:evening'),
        title: n === 1 ? `How did it go with ${thatDay[0].client} today?` : `${n} of today's appointments need an outcome`,
        body: `${n === 1 ? '' : `${names.join(' and ')}${n > 2 ? ` and ${n - 2} more` : ''}. `}${older ? `Plus ${older} older one${older === 1 ? '' : 's'}. ` : ''}Tap to log ${n + older === 1 ? 'it' : 'them all'} in one go.`,
        schedule: { at: evening, allowWhileIdle: true },
        extra: { source: 'paceledger-appt', kind: 'log-list' },
      });
    }

    // The next 9 AM: anything from the two days before it (past the time
    // its own nudge would come) that still has no outcome.
    const nine = new Date(now);
    nine.setHours(CATCH_UP_HOUR, 0, 0, 0);
    if (nine.getTime() <= now + 30 * 1000) nine.setDate(nine.getDate() + 1);
    const nineMs = nine.getTime();
    const waiting = unlogged
      .filter(a => nudgeAt(a) < nineMs && startOf(a) > nineMs - 48 * 60 * 60 * 1000)
      .sort((x, y) => startOf(y) - startOf(x));
    if (waiting.length) {
      const names = waiting.slice(0, 2).map(a => a.client);
      notifications.push({
        id: notificationId('log:catch-up'),
        title: `${waiting.length} appointment${waiting.length === 1 ? '' : 's'} still need${waiting.length === 1 ? 's' : ''} an outcome`,
        body: `${names.join(' and ')}${waiting.length > 2 ? ` and ${waiting.length - 2} more` : ''}. Tap to log ${waiting.length === 1 ? 'it' : 'them'}.`,
        schedule: { at: nine, allowWhileIdle: true },
        extra: { source: 'paceledger-appt', kind: 'log-list' },
      });
    }
  }

  if (notifications.length) await LocalNotifications.schedule({ notifications });
}

// Runs `fn` whenever the app comes back to the foreground.
export function onAppResume(fn) {
  if (!isNativeApp()) return () => {};
  let handle = null, stopped = false;
  CapApp.addListener('appStateChange', ({ isActive }) => { if (isActive) fn(); })
    .then(h => { if (stopped) h.remove(); else handle = h; });
  return () => { stopped = true; handle?.remove(); };
}

// Tapping a reminder: `fn` gets what it carries (a Zoom link, or which
// appointment to log).
export function onReminderTapped(fn) {
  if (!isNativeApp()) return () => {};
  let handle = null, stopped = false;
  LocalNotifications.addListener('localNotificationActionPerformed', e => fn(e.notification && e.notification.extra))
    .then(h => { if (stopped) h.remove(); else handle = h; });
  return () => { stopped = true; handle?.remove(); };
}

// ---- Android only -----------------------------------------------------

// The Android app draws edge to edge (Android 15+ requires it). Light
// status-bar icons sit on the navy header; dark navigation-bar icons sit on
// the white bottom bar. (SystemBars is built into the Android app.)
const SystemBars = registerPlugin('SystemBars');
function initAndroidSystemBars() {
  if (!isAndroidApp()) return;
  SystemBars.setStyle({ bar: 'StatusBar', style: 'DARK' }).catch(() => {});
  SystemBars.setStyle({ bar: 'NavigationBar', style: 'LIGHT' }).catch(() => {});
}
initAndroidSystemBars();

// The phone's Back button/gesture. Returns a function that stops listening.
export function onAndroidBack(fn) {
  if (!isAndroidApp()) return () => {};
  let handle = null, stopped = false;
  CapApp.addListener('backButton', () => fn())
    .then(h => { if (stopped) h.remove(); else handle = h; });
  return () => { stopped = true; handle?.remove(); };
}
// Sends the app to the background (what Back does on the home screen).
export function minimizeAndroidApp() {
  try { CapApp.minimizeApp().catch(() => {}); } catch { /* not available */ }
}

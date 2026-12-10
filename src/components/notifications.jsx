// Notifications: keeping this device registered, the Notifications window
// (from the account menu), and the Today card that offers to turn them on.
import { useEffect, useState } from 'react';
import { Bell, BellOff, Globe, Smartphone, X } from 'lucide-react';
import { enablePush, fetchPushSettings, onPushTapped, PUSH_DISMISS_KEY, PUSH_KINDS, pushPermission, removePushDevice, savePushPref, sendTestPush, syncPush } from '../push.js';
import { isAndroidApp, isNativeApp, reminderPermission } from '../native.js';
import { hasTool, isAdmin } from '../lib/roles.js';
import { seesTeam } from '../data/team.js';
import { Modal } from './ui.jsx';

export const openNotifications = () => window.dispatchEvent(new Event('paceledger:open-notifications'));

// Signed in: keeps this device registered when notifications are allowed,
// and a tapped notification opens where it points.
export function usePush(user) {
  useEffect(() => {
    const sync = () => { syncPush().catch(() => {}); };
    sync();
    const offTap = onPushTapped();
    // Allowing appointment reminders on the phone allows these too.
    window.addEventListener('paceledger:reminders-enabled', sync);
    return () => { offTap(); window.removeEventListener('paceledger:reminders-enabled', sync); };
  }, [user.id]);
}

// Team wins, high-fives, challenges and badges show on Today.
const kindsFor = user => PUSH_KINDS.filter(k => (!k.activity || hasTool(user, 'today')) && (!k.leaders || seesTeam(user) || isAdmin(user)));

function blockedHelp() {
  if (isNativeApp()) return isAndroidApp()
    ? 'Notifications are off for PaceLedger. Turn them on in Settings › Apps › PaceLedger › Notifications.'
    : 'Notifications are off for PaceLedger. Turn them on in Settings › PaceLedger › Notifications.';
  return 'This browser is blocking notifications from PaceLedger. Click the icon at the left of the address bar, allow Notifications, then reload.';
}
const STATE_TEXT = {
  'update-app': `Update PaceLedger from the ${isAndroidApp() ? 'Play Store' : 'App Store'} to get notifications on this phone.`,
  'ios-browser': 'On iPhone, notifications come in the PaceLedger app. Get it from the App Store and sign in there.',
  unsupported: "This browser can't show notifications. Try Chrome, Edge, Firefox or Safari, or the PaceLedger app.",
};
const FAIL_TEXT = {
  denied: null, // shown as blockedHelp()
  timeout: "The phone didn't answer. Check you're online and try again.",
  'update-app': STATE_TEXT['update-app'],
};

export function NotificationsSheet({ user, onClose }) {
  const [perm, setPerm] = useState(null);
  const [settings, setSettings] = useState(null);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null); // { tone, text }
  const here = isNativeApp() ? 'this phone' : 'this browser';
  const kinds = kindsFor(user);
  const load = () => fetchPushSettings(user.id).then(setSettings).catch(() => setSettings({ prefs: {}, devices: [], error: 'load_failed' }));
  useEffect(() => {
    pushPermission().then(setPerm);
    load();
    const again = () => { pushPermission().then(setPerm); load(); };
    window.addEventListener('paceledger:push-changed', again);
    return () => window.removeEventListener('paceledger:push-changed', again);
  }, [user.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const registeredHere = !!settings && settings.devices.some(d => d.here);
  const on = perm === 'granted' && registeredHere;

  async function turnOn() {
    setBusy('on'); setMsg(null);
    const res = await enablePush();
    setBusy('');
    setPerm(await pushPermission());
    if (res.ok) { setMsg({ tone: 'ok', text: `Notifications are on for ${here}.` }); load(); return; }
    setMsg({ tone: 'err', text: res.error === 'denied' ? blockedHelp() : FAIL_TEXT[res.error] || "Couldn't turn them on. Try again in a minute." });
  }
  async function test() {
    setBusy('test'); setMsg(null);
    const r = await sendTestPush();
    setBusy('');
    if (r.error) { setMsg({ tone: 'err', text: r.error === 'no_devices' ? `Turn notifications on for ${here} first.` : "Couldn't send a test. Try again in a minute." }); return; }
    const good = r.devices.filter(d => d.ok), bad = r.devices.filter(d => !d.ok);
    const names = list => list.map(d => d.label || d.platform).join(', ');
    setMsg({
      tone: bad.length ? 'warn' : 'ok',
      text: [good.length ? `Sent to ${names(good)}. It should arrive in a few seconds.` : '',
        bad.length ? `Couldn't reach ${names(bad)}${bad.some(d => /not_set_up/.test(d.error || '')) ? ' (phone notifications are still being set up)' : ''}.` : ''].filter(Boolean).join(' '),
    });
    load();
  }
  async function toggle(key, value) {
    setSettings(s => ({ ...s, prefs: { ...s.prefs, [key]: value } }));
    if (!(await savePushPref(user.id, key, value))) {
      setSettings(s => ({ ...s, prefs: { ...s.prefs, [key]: !value } }));
      setMsg({ tone: 'err', text: "Couldn't save that. Check you're online and try again." });
    }
  }
  async function remove(d) {
    setBusy(`rm:${d.id}`);
    if (await removePushDevice(d.id, d.token)) load();
    setBusy('');
  }

  const stateLine = perm == null ? 'Checking…'
    : on ? `On. You'll hear about the things switched on below.`
    : perm === 'granted' ? `Allowed, but ${here} isn't set up yet.`
    : perm === 'denied' ? blockedHelp()
    : STATE_TEXT[perm] || `Get a notification on ${here} when your team wins, someone high-fives you, or a challenge changes.`;
  const canTurnOn = perm === 'prompt' || (perm === 'granted' && !registeredHere);
  return (
    <Modal onClose={onClose} className="tr-conn tr-notif" labelledBy="tr-notif-title">
      <div className="tr-modal-head">
        <h3 className="tr-h3" id="tr-notif-title">Notifications</h3>
        <button type="button" className="tr-icon-btn" onClick={onClose} aria-label="Close"><X size={18} /></button>
      </div>
      <div className={`tr-conn-row ${on ? 'tr-conn-row-on' : ''}`}>
        <span className="tr-conn-icon" aria-hidden="true">{on ? <Bell size={18} /> : <BellOff size={18} />}</span>
        <div className="tr-conn-text">
          <div className="tr-conn-title">{isNativeApp() ? 'This phone' : 'This browser'}
            {perm != null ? <span className={`tr-conn-state ${on ? 'tr-conn-state-on' : ''}`}>{on ? 'On' : 'Off'}</span> : null}</div>
          <div className="tr-conn-sub">{stateLine}</div>
        </div>
        <div className="tr-conn-act">
          {canTurnOn ? <button type="button" className="tr-btn tr-btn-brass tr-btn-sm" onClick={turnOn} disabled={!!busy}>{busy === 'on' ? 'Turning on…' : 'Turn on'}</button> : null}
          {settings && settings.devices.length ? <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={test} disabled={!!busy}>{busy === 'test' ? 'Sending…' : 'Send a test'}</button> : null}
        </div>
      </div>
      {msg ? <div className={`tr-notif-msg tr-notif-msg-${msg.tone}`} role="status">{msg.text}</div> : null}

      <div className="tr-notif-h" id="tr-notif-kinds">What to tell you about</div>
      <div className="tr-notif-kinds" role="group" aria-labelledby="tr-notif-kinds">
        {kinds.map(k => (
          <div key={k.key} className="tr-notif-kind">
            <div>
              <div className="tr-notif-kind-title" id={`tr-notif-${k.key}`}>{k.label}</div>
              <div className="tr-conn-sub">{k.sub}</div>
            </div>
            <label className="tr-switch">
              <input type="checkbox" role="switch" aria-labelledby={`tr-notif-${k.key}`} disabled={!settings || !!settings.error}
                checked={!settings || settings.prefs[k.key] !== false} onChange={e => toggle(k.key, e.target.checked)} />
              <span className="tr-switch-track" aria-hidden="true" />
            </label>
          </div>
        ))}
      </div>

      {settings && settings.devices.length ? (
        <>
          <div className="tr-notif-h">Getting notifications</div>
          <ul className="tr-notif-devices">
            {settings.devices.map(d => (
              <li key={d.id}>
                {d.platform === 'web' ? <Globe size={15} aria-hidden="true" /> : <Smartphone size={15} aria-hidden="true" />}
                <span>{d.label || d.platform}{d.here ? <em> · {here}</em> : null}</span>
                <button type="button" className="tr-link-btn" onClick={() => remove(d)} disabled={busy === `rm:${d.id}`}>Remove</button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </Modal>
  );
}

// Today: a one-line offer to turn notifications on (once; "Not now" hides
// it on this device). In the phone app it waits while the reminders card
// is showing: that one permission covers both.
export function PushPrompt({ user }) {
  const [perm, setPerm] = useState(null);
  const [waiting, setWaiting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [dismissed, setDismissed] = useState(() => { try { return localStorage.getItem(PUSH_DISMISS_KEY) === '1'; } catch { return false; } });
  useEffect(() => {
    let alive = true;
    const check = async () => {
      const p = await pushPermission();
      const r = isNativeApp() ? await reminderPermission() : 'granted';
      if (!alive) return;
      setPerm(p);
      setWaiting(r === 'prompt' || r === 'prompt-with-rationale');
    };
    check();
    window.addEventListener('paceledger:reminders-enabled', check);
    window.addEventListener('paceledger:push-changed', check);
    return () => { alive = false; window.removeEventListener('paceledger:reminders-enabled', check); window.removeEventListener('paceledger:push-changed', check); };
  }, [user.id]);
  if (dismissed || perm !== 'prompt' || waiting) return null;
  function notNow() {
    setDismissed(true);
    try { localStorage.setItem(PUSH_DISMISS_KEY, '1'); } catch { /* fine */ }
  }
  async function enable() {
    setBusy(true); setErr('');
    const res = await enablePush();
    setBusy(false);
    if (res.ok) { setPerm('granted'); return; }
    if (res.error === 'denied') { setPerm('denied'); return; }
    setErr("Couldn't turn them on. Try again from Notifications under your name.");
  }
  return (
    <div className="tr-connect-slim tr-connect-slim-on">
      <span className="tr-connect-dot" />
      <span className="tr-connect-text"><strong>Never miss a win.</strong> Get a notification when your team makes a sale or recruits, someone high-fives you, or a challenge changes.{err ? <span className="tr-push-err"> {err}</span> : null}</span>
      <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={notNow}>Not now</button>
      <button type="button" className="tr-btn tr-btn-brass tr-btn-sm" onClick={enable} disabled={busy}>{busy ? 'Turning on…' : 'Turn on'}</button>
    </div>
  );
}

// Light or dark (the account menu's Dark mode switch). Kept on this device;
// index.html applies it before the app draws so there's no flash.
const KEY = 'pl.theme';
const read = () => { try { return localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light'; } catch { return 'light'; } };
export const theme = read;
export function setTheme(t) {
  const v = t === 'dark' ? 'dark' : 'light';
  try { localStorage.setItem(KEY, v); } catch { /* private window: this visit only */ }
  applyTheme(v);
  window.dispatchEvent(new CustomEvent('paceledger:theme', { detail: v }));
}
export function applyTheme(v = read()) {
  const root = document.documentElement;
  if (v === 'dark') root.dataset.theme = 'dark'; else delete root.dataset.theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', v === 'dark' ? '#0A121A' : '#13212E');
}

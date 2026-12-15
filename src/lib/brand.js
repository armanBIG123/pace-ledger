// Each solar system's own brand: the logo and name in the header, the tab
// title, the browser and home-screen icons, and its colors (app.css,
// :root[data-brand=…]). A solar system without one shows PaceLedger's.
//
// A solar system can also have its own web address for the same site
// (solar_systems.app_url; Fides: portal.fidesinsurancegroup.com). Before
// anyone signs in there, the sign-in page wears that solar system's brand.
const BRANDS = {
  FIDES: { key: 'fides', name: 'Fides', sub: 'Insurance Group', title: 'Fides Insurance Group', logo: '/brands/fides-badge.png', touchIcon: '/brands/fides-touch-icon.png' },
};
// The addresses that belong to one solar system (index.html has the same
// list, to put the colors on before the page draws).
export const SITE_HOSTS = { 'portal.fidesinsurancegroup.com': 'FIDES' };

// This page's address (tests can stand in another with window.__PL_HOST).
export const siteHost = () => (typeof window !== 'undefined' && (window.__PL_HOST || (window.location && window.location.hostname))) || '';
// The solar system this address belongs to ('FIDES'), or null on big-pace-ledger.com.
export const siteSystemCode = () => SITE_HOSTS[siteHost()] || null;
export const onSolarSystemSite = () => !!siteSystemCode();

let current = null;
export const brand = () => current;
export const brandFor = system => (system && BRANDS[system.short_name]) || null;

function setLink(rel, href) {
  let el = document.querySelector(`link[rel="${rel}"]`);
  if (!href) { if (el && el.dataset.plBrand) el.remove(); else if (el && el.dataset.plDefault !== undefined) el.setAttribute('href', el.dataset.plDefault); return; }
  if (!el) { el = document.createElement('link'); el.rel = rel; el.dataset.plBrand = '1'; document.head.appendChild(el); }
  else if (el.dataset.plDefault === undefined && !el.dataset.plBrand) el.dataset.plDefault = el.getAttribute('href') || '';
  el.setAttribute('href', href);
}

// The signed-in person's solar system (App.jsx, once their profile loads),
// or null when no one is signed in: then this address's own brand, if any.
export function applyBrand(system) {
  current = system ? brandFor(system) : (BRANDS[siteSystemCode()] || null);
  const root = document.documentElement;
  if (current) root.dataset.brand = current.key; else delete root.dataset.brand;
  document.title = current ? current.title : 'PaceLedger';
  setLink('icon', current ? current.logo : null);
  setLink('apple-touch-icon', current ? current.touchIcon : null);
  return current;
}

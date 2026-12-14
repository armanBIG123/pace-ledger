// Each solar system's own brand: the logo and name in the header, the tab
// title and its colors (app.css, :root[data-brand=…]). A solar system
// without one shows PaceLedger's.
const BRANDS = {
  FIDES: { key: 'fides', name: 'Fides', sub: 'Insurance Group', title: 'Fides Insurance Group', logo: '/brands/fides-badge.png' },
};

let current = null;
export const brand = () => current;
export const brandFor = system => (system && BRANDS[system.short_name]) || null;

// The signed-in person's solar system (App.jsx, once their profile loads).
export function applyBrand(system) {
  current = brandFor(system);
  const root = document.documentElement;
  if (current) root.dataset.brand = current.key; else delete root.dataset.brand;
  document.title = current ? current.title : 'PaceLedger';
  const icon = document.querySelector('link[rel="icon"]');
  if (icon) {
    if (!icon.dataset.plDefault) icon.dataset.plDefault = icon.getAttribute('href') || '';
    icon.setAttribute('href', current ? current.logo : icon.dataset.plDefault);
  }
  return current;
}

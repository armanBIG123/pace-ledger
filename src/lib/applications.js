// Website applications (fidesinsurancegroup.com's "Join Fides" form) and
// each agent's recruiting link. See migration 20261218170000_website_applications.sql.

export const WEBSITE = 'https://fidesinsurancegroup.com';
export const refLink = code => (code ? `${WEBSITE}/?ref=${encodeURIComponent(code)}` : '');

export const APP_STATUSES = [
  { key: 'new', label: 'New' },
  { key: 'contacted', label: 'Contacted' },
  { key: 'invited', label: 'Invited' },
  { key: 'joined', label: 'Joined' },
  { key: 'not_a_fit', label: 'Not a fit' },
];
export const APP_STATUS_LABEL = Object.fromEntries(APP_STATUSES.map(s => [s.key, s.label]));
export const OPEN_APP_STATUSES = ['new', 'contacted', 'invited'];

const LICENSE = { licensed: 'Licensed', unlicensed: 'Not licensed yet', in_progress: 'Getting licensed', pending: 'Getting licensed' };
const INTEREST = { new: 'New to insurance', agent: 'Licensed agent', builder: 'Agency builder' };
export const licenseLabel = v => (v ? LICENSE[v] || v.replace(/_/g, ' ') : '');
export const interestLabel = v => (v ? INTEREST[v] || v.replace(/_/g, ' ') : '');

// A code someone may pick for their link: 3 to 40 letters, numbers, - or _.
export function refCodeError(code) {
  const c = String(code || '').trim();
  if (!c) return 'Type a code.';
  if (!/^[A-Za-z0-9_-]+$/.test(c)) return 'Use only letters, numbers, - and _.';
  if (c.length < 3 || c.length > 40) return 'Use 3 to 40 characters.';
  return '';
}

// Whether someone recruits through the Fides website: they're in Fides
// Insurance Group.
export function usesFidesWebsite(user) {
  const mine = ((user && user.solarSystems) || []).find(s => s.id === user.solarSystemId);
  return !!(mine && mine.short_name === 'FIDES');
}

// Open ones first (newest first), then the rest.
export function sortApplications(rows) {
  const open = r => OPEN_APP_STATUSES.includes(r.status);
  return [...rows].sort((a, b) => (open(b) - open(a)) || String(b.createdAt).localeCompare(String(a.createdAt)));
}

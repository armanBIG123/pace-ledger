// Roles and solar systems (see migration-solar-systems.sql).
//
// super_admin    The whole Galaxy. Everywhere they see their own solar
//                system; Org Chart and Manage Team have a tab for each
//                one (lib/systemScope.js).
// super_manager  Super-admin powers inside their own solar system only:
//                not the Profiles tab, and can't make Super Managers or
//                super admins.
// manager, advisor  As always, inside their own solar system.
// contracting    The contracting team (where a solar system does its own
//                contracting): the Contracting desk, never counted as an
//                agent (20261225170000_contracting_role.sql).

// Super-admin powers (in their own solar system, for a Super Manager).
export function isAdmin(user) {
  return !!user && (user.role === 'super_admin' || user.role === 'super_manager');
}
// The whole Galaxy.
export function isGalaxyAdmin(user) {
  return !!user && user.role === 'super_admin';
}
export function isSuperManager(user) {
  return !!user && user.role === 'super_manager';
}
// The contracting team's role.
export function isContracting(user) {
  return !!user && user.role === 'contracting';
}

// Tools, each turned on or off per person and per solar system in Manage
// Team (supabase/migrations/20261210170000_tool_switches.sql):
//   person.tools / system.tool_defaults: { tool: true | false }.
// The Quoter is offered only where system.quoter (Elite Financial Services,
// Fides); the Contracting desk only where the solar system contracts on its
// own (system.contracting = false), a Super Manager's unless turned off.
// Without Today, someone lands on Home; without any of the five activity
// tools they see Home, Contracting, Resources and Chat (plus the Quoter or
// the desk if they're on).
export const TOOLS = [
  { key: 'today', label: 'Today', sub: "Today's pace, Team wins, challenges and badges." },
  { key: 'clients', label: 'Clients', sub: 'Prospects, appointments, follow-ups and client forms.' },
  { key: 'calendar', label: 'Calendar', sub: 'Their calendar, Google Calendar and Zoom, and presenting hours.' },
  { key: 'growth', label: 'Growth', sub: 'Milestones, Business Plan, paycheck and licensing. Off: a Contracting tab instead.' },
  { key: 'team', label: 'Team views', sub: 'Team Overview, Prospecting, Pace, Production and Org Chart, for people who lead.' },
  { key: 'quoter', label: 'Quoter', sub: 'Final expense and term quotes with underwriting.' },
  // Person by person (Super Managers have it): only where a solar system contracts on its own.
  { key: 'desk', label: 'Contracting desk', sub: "Every agent's licensing and carrier appointments, for the contracting team.", personOnly: true },
];
export const ACTIVITY_TOOLS = ['today', 'clients', 'calendar', 'growth', 'team'];
export const toolLabel = key => (TOOLS.find(t => t.key === key) || {}).label || key;

// Whether a solar system offers a tool at all.
export const toolOffered = (key, system) => (key === 'quoter' ? !!(system && system.quoter) : key === 'desk' ? !!system && system.contracting === false : true);
// The tools a solar system offers, in order.
export const toolsOffered = system => TOOLS.filter(t => toolOffered(t.key, system));

const bool = v => (v === true || v === false ? v : undefined);
// What a solar system gives everyone without their own setting.
export function systemToolOn(system, key) {
  if (!toolOffered(key, system) || key === 'desk') return false;
  const def = bool(system && system.tool_defaults && typeof system.tool_defaults === 'object' ? system.tool_defaults[key] : undefined);
  if (def !== undefined) return def;
  if (key === 'quoter') return true;
  // Before the database update: the old single switch.
  return !system || system.activity_tools_default !== false;
}
// Whether a tool is on for someone (the database works it out the same
// way, pl_tool_on): super admins always; then their own setting; then
// their solar system's.
export function toolOn(person, system, key) {
  if (!person) return key !== 'quoter' && key !== 'desk';
  if (person.role === 'super_admin') return true;
  if (!toolOffered(key, system)) return false;
  const own = bool(person.tools && typeof person.tools === 'object' ? person.tools[key] : undefined);
  if (own !== undefined) return own;
  if (key === 'desk') return person.role === 'super_manager' || person.role === 'contracting';
  // The contracting team: no activity tools unless a super admin turns one on.
  if (person.role === 'contracting' && key !== 'quoter') return false;
  if (key !== 'quoter' && bool(person.activity_tools) !== undefined) return person.activity_tools;
  return systemToolOn(system, key);
}
// { today, clients, calendar, growth, team, quoter }
export function toolsFor(person, system) {
  const out = {};
  TOOLS.forEach(t => { out[t.key] = toolOn(person, system, t.key); });
  return out;
}
// Any of the five activity tools on (the full app rather than Contracting).
export const activityToolsOn = (person, system) => ACTIVITY_TOOLS.some(k => toolOn(person, system, k));

// The signed-in user (App.jsx works their tools out once).
export function hasTool(user, key) {
  if (!user || !user.tools) return key !== 'quoter' && key !== 'desk';
  return !!user.tools[key];
}
export const hasActivityTools = user => ACTIVITY_TOOLS.some(k => hasTool(user, k));

const LABELS = { super_admin: 'Admin', super_manager: 'Super Manager', manager: 'Manager', advisor: 'Advisor', contracting: 'Contracting' };
export function roleLabel(role) {
  return LABELS[role] || role || '';
}

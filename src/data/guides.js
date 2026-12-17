// Group Leaders and their promotion guidelines and comp schedules
// (supabase/migrations/20261221170000_group_guides.sql).
import { supabase } from '../supabaseClient.js';

const missing = error => !!error && (error.code === 'PGRST202' || error.code === '42883' || error.code === '42P01' || /could not find|does not exist/i.test(error.message || ''));
const NEEDS_UPDATE = 'Promotion guidelines need the latest database update. Ask Claude to check the migrations ran.';
const SAY = [
  [/not_allowed/, "You can't change this group's guidelines."],
  [/not_a_group_leader/, "They aren't a Group Leader anymore. Refresh and try again."],
  [/bad_group_name/, 'A group name is 2 to 60 characters.'],
  [/bad_pct/, 'A % is a number from 0 to 200, like 70 or 82.5.'],
  [/level_name_required/, 'Every level needs a name.'],
  [/bad_level_name/, 'A level name is up to 60 characters.'],
  [/too_many_levels/, 'Up to 20 levels.'],
  [/requirements_too_long/, "A level's requirements are up to 1,000 characters."],
  [/carrier_required/, 'Every row of the comp schedule needs a carrier.'],
  [/bad_carrier_name/, 'A carrier name is up to 60 characters.'],
  [/too_many_carriers/, 'Up to 40 carriers.'],
  [/intro_too_long/, 'The intro is up to 4,000 characters.'],
  [/bad_link/, 'Paste a full link that starts with https://'],
];
const fail = error => {
  if (missing(error)) return { ok: false, error: NEEDS_UPDATE };
  const hit = SAY.find(([re]) => re.test(error.message || ''));
  if (!hit) console.error(error);
  return { ok: false, error: hit ? hit[1] : "Couldn't save. Check your connection and try again." };
};

// What the signed-in person sees: { kind: 'group' | 'default', leader_id,
// leader_name, group_name, guide: { intro, link, levels, comp } | null, can_edit }.
export async function fetchMyGuide() {
  const { data, error } = await supabase.rpc('pl_my_guide');
  if (error) return { error: fail(error).error };
  return { mine: data };
}
// One guide for its editors: a Group Leader's or a solar system's default.
export async function fetchGuideFor({ leaderId = null, systemId = null }) {
  const { data, error } = await supabase.rpc('pl_guide_for', { p_leader: leaderId, p_system: systemId });
  return error ? fail(error) : { ok: true, guide: data.guide, groupName: data.group_name };
}
export async function saveGuide({ leaderId = null, systemId = null }, guide) {
  const { data, error } = await supabase.rpc('pl_save_guide', { p_leader: leaderId, p_system: systemId, p_guide: guide });
  return error ? fail(error) : { ok: true, guide: data.guide };
}
// [{ user_id, name, group_name, has_guide, members }]
export async function fetchGroupLeaders(systemId) {
  const { data, error } = await supabase.rpc('pl_group_leaders', { p_system: systemId });
  if (error) return { error: fail(error).error };
  return { leaders: Array.isArray(data) ? data : [] };
}
// name null takes it away (and their guidelines).
export async function setGroupLeader(userId, groupName) {
  const { data, error } = await supabase.rpc('pl_set_group_leader', { p_user: userId, p_group_name: groupName });
  return error ? fail(error) : { ok: true, leaders: Array.isArray(data) ? data : [] };
}
// The people in a solar system, for naming a Group Leader: [{ id, name }].
export async function fetchSystemPeople(systemId) {
  const { data, error } = await supabase.from('profiles').select('id, display_name, role').eq('solar_system_id', systemId).order('display_name');
  if (error) { console.error(error); return []; }
  return (data || []).filter(p => p.role !== 'super_admin').map(p => ({ id: p.id, name: p.display_name }));
}

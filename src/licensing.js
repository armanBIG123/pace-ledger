// ---------------------------------------------------------------------
// Licensing tracker — the path from "just joined" to licensed and
// appointed. The course and exam steps live in licensing_progress; the
// license number (NPN) and writing number live on profiles, as before.
// ---------------------------------------------------------------------
import { supabase } from './supabaseClient.js';

export const US_STATES = [
  'Alabama', 'Alaska', 'Arizona', 'Arkansas', 'California', 'Colorado', 'Connecticut', 'Delaware', 'District of Columbia',
  'Florida', 'Georgia', 'Hawaii', 'Idaho', 'Illinois', 'Indiana', 'Iowa', 'Kansas', 'Kentucky', 'Louisiana', 'Maine',
  'Maryland', 'Massachusetts', 'Michigan', 'Minnesota', 'Mississippi', 'Missouri', 'Montana', 'Nebraska', 'Nevada',
  'New Hampshire', 'New Jersey', 'New Mexico', 'New York', 'North Carolina', 'North Dakota', 'Ohio', 'Oklahoma', 'Oregon',
  'Pennsylvania', 'Rhode Island', 'South Carolina', 'South Dakota', 'Tennessee', 'Texas', 'Utah', 'Vermont', 'Virginia',
  'Washington', 'West Virginia', 'Wisconsin', 'Wyoming',
];

// The path from "just joined" to licensed and appointed. Most solar
// systems contract through BIG: a contracting link from the manager (or,
// with contracting in PaceLedger, the producer agreement), the contracting
// profile, then the F&G writing number. A solar system that contracts on
// its own (Elite Financial Services: solar_systems.contracting = false)
// skips the link, and one with its own carriers
// (solar_systems.writing_carriers) gets a writing number from each.
const BASE_STEPS = [
  { key: 'course', title: 'Start your pre-licensing course', short: 'Course started', leader: 'Start the pre-licensing course' },
  { key: 'courseDone', title: 'Finish the course', short: 'Course finished', leader: 'Finish the course' },
  { key: 'examBooked', title: 'Book your state exam', short: 'Exam booked', leader: 'Book the state exam' },
  { key: 'examPassed', title: 'Pass the exam', short: 'Exam passed', leader: 'Pass the exam' },
  { key: 'npn', title: 'Get your license number (NPN)', short: 'Licensed', leader: 'Get their license number (NPN)' },
  // Only in solar systems that contract on their own (Fides, EFS): the free
  // SuranceBay AML course, before the contracting profile.
  { key: 'aml', title: 'Take your AML course', short: 'AML done', leader: 'Have them take the AML course' },
  { key: 'insuracloud', title: 'Get your contracting link from your manager', short: 'Link sent', leader: 'Send them the contracting link' },
  { key: 'profileSubmitted', title: 'Submit your contracting profile', short: 'Profile submitted', leader: 'Submit their contracting profile' },
  { key: 'appointed', title: 'Get your F&G writing number', short: 'Appointed', leader: 'Get their F&G writing number' },
];
// Contracting in PaceLedger (Profiles -> Contracting -> Setup -> Turn it on)
// replaces the contracting link. The same two steps keep their place on the
// path: the producer agreement where the link was, and sending the
// contracting info where the profile was. Their dates are filled in by the
// database when the agreement is countersigned and the info is sent, so
// every screen that reads this path keeps working.
const IN_APP_WORDS = {
  insuracloud: { title: 'Sign your producer agreement', short: 'Agreement signed', leader: 'Have them sign their producer agreement' },
  profileSubmitted: { title: 'Send your contracting info', short: 'Info sent', leader: 'Have them send their contracting info' },
};
const CARRIER_WORDS = { title: 'Get your carrier writing numbers', short: 'Appointed', leader: 'Get their carrier writing numbers' };

// The solar systems (set once the signed-in person's profile loads), and
// whether contracting in PaceLedger is turned on.
const systems = new Map();
let mySystemId = null;
let contractingOn = false;
let inApp = false;
export function setLicensingSystems(list, homeId) {
  systems.clear();
  (list || []).forEach(x => systems.set(x.id, x));
  mySystemId = homeId || null;
  refreshMySteps();
}
// Someone's solar system: theirs if known, otherwise the signed-in person's.
const systemOf = person => systems.get((person && person.solar_system_id) || mySystemId) || null;
// Contracts on its own (not through BIG): no contracting link step.
const ownContracting = person => { const x = systemOf(person); return !!x && x.contracting === false; };
// Every carrier their solar system offers, or null for the F&G writing
// number (agency-wide screens use this one).
export function systemCarriersFor(person) {
  const x = systemOf(person);
  return x && Array.isArray(x.writing_carriers) && x.writing_carriers.length ? x.writing_carriers : null;
}
// The carriers the Contracting desk picked for someone (profiles.carrier_list,
// 20261224170000_agent_carriers.sql), out of all: null or none of them
// left means all of them.
export function pickCarriers(all, list) {
  if (!Array.isArray(all) || !Array.isArray(list)) return all;
  const mine = all.filter(c => list.includes(c));
  return mine.length ? mine : all;
}
// The signed-in person's own list (set once their profile loads).
let myCarrierList = null;
let myId = null;
export function setMyCarrierList(list, id = null) { myCarrierList = Array.isArray(list) ? list : null; myId = id || null; }
// Their carriers: the ones the Contracting desk picked for them, or all of
// their solar system's. null for the F&G writing number. (Someone loaded
// without carrier_list: theirs if it's the signed-in person, else all.)
export function carriersFor(person) {
  const list = person && person.carrier_list !== undefined ? person.carrier_list
    : !person || (myId && person.id === myId) ? myCarrierList : null;
  return pickCarriers(systemCarriersFor(person), list);
}
// The writing numbers someone has from those carriers ({ carrier: number }).
export function carrierNumbersOf(person) {
  const all = (person && person.carrier_writing_numbers) || {};
  const out = {};
  Object.keys(all).forEach(k => { if (all[k] && String(all[k]).trim()) out[k] = String(all[k]).trim(); });
  return out;
}

export const ownContractingOf = ownContracting;

// SuranceBay's free AML course (most carriers accept it; the certificate
// lands in their SureLC profile on its own).
export const AML_COURSE_URL = 'https://aml.surancebay.com/';
// Most carriers want it retaken every 2 years. { state: 'none' | 'ok' |
// 'due' (within 60 days) | 'expired', until: 'YYYY-MM-DD' }.
export function amlStatus(dateStr, today = new Date()) {
  if (!dateStr) return { state: 'none', until: null };
  const d = new Date(`${dateStr}T12:00:00`);
  d.setFullYear(d.getFullYear() + 2);
  const until = ymd(d);
  const left = Math.round((d.getTime() - today.getTime()) / 864e5);
  return { state: left < 0 ? 'expired' : left <= 60 ? 'due' : 'ok', until };
}

// Whether someone contracts in PaceLedger (producer agreement and form):
// it's turned on and their solar system contracts through BIG.
export const contractsInApp = person => contractingOn && !ownContracting(person);

// The steps on someone's path, in order.
export function stepsFor(person) {
  const own = ownContracting(person);
  const app = contractingOn && !own;
  const carriers = carriersFor(person);
  return BASE_STEPS
    .filter(x => !(own && x.key === 'insuracloud') && !(!own && x.key === 'aml'))
    .map(x => ({ ...x, ...(app && IN_APP_WORDS[x.key] ? IN_APP_WORDS[x.key] : {}), ...(carriers && x.key === 'appointed' ? CARRIER_WORDS : {}) }));
}

// The signed-in person's own path. Screens that show one person's path
// use licensingStatus(...).steps instead.
export const LICENSING_STEPS = BASE_STEPS.map(x => ({ ...x }));
function refreshMySteps() { LICENSING_STEPS.splice(0, LICENSING_STEPS.length, ...stepsFor(null)); }

// The next step in a leader's words ("Book the state exam", "Send them the
// contracting link").
export const leaderStepText = step => (step ? step.leader || step.title : '');

// contractingInApp(): the signed-in person contracts in PaceLedger (it's
// turned on, and their solar system contracts through BIG).
export const contractingInApp = () => inApp;
export function setContractingInApp(on, enabled = on) {
  inApp = !!on;
  contractingOn = !!enabled;
  refreshMySteps();
}

// The F&G writing number usually arrives within this many business days of
// the contracting profile being submitted. (Other carriers' timing varies,
// so there's no due date for those.)
export const WRITING_NUMBER_BUSINESS_DAYS = 2;

const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
// "YYYY-MM-DD" plus n weekdays (Saturdays and Sundays skipped).
export function addBusinessDays(dateStr, n) {
  const d = new Date(`${dateStr}T12:00:00`);
  let left = n;
  while (left > 0) { d.setDate(d.getDate() + 1); if (d.getDay() !== 0 && d.getDay() !== 6) left--; }
  return ymd(d);
}
// Weekdays from one date to another (0 if the second isn't later).
export function businessDaysBetween(fromStr, toStr) {
  const d = new Date(`${fromStr}T12:00:00`);
  const end = new Date(`${toStr}T12:00:00`);
  let n = 0;
  while (d < end) { d.setDate(d.getDate() + 1); if (d.getDay() !== 0 && d.getDay() !== 6) n++; }
  return n;
}

const filled = v => !!(v && String(v).trim());

// Any writing number: the F&G one, or one from any carrier.
export const hasAnyWritingNumber = profile => filled(profile && profile.fg_writing_number) || Object.keys(carrierNumbersOf(profile)).length > 0;

// Where someone is: their steps, which are done, the next one, and whether
// they're fully licensed. `profile` needs npn and fg_writing_number (and
// carrier_writing_numbers and solar_system_id, where there are any).
export function licensingStatus(progress, profile) {
  const p = progress || {};
  const steps = stepsFor(profile);
  const carriers = carriersFor(profile);
  const numbers = carrierNumbersOf(profile);
  const npn = filled(profile && profile.npn);
  const appointed = hasAnyWritingNumber(profile);
  const licensedNow = npn && appointed;
  // Anyone with a license number has, by definition, done the earlier steps.
  const done = {
    course: licensedNow || npn || !!p.course_started_on || !!p.course_completed_on || !!p.exam_on || !!p.exam_passed_on,
    courseDone: licensedNow || npn || !!p.course_completed_on || !!p.exam_passed_on,
    examBooked: licensedNow || npn || !!p.exam_on || !!p.exam_passed_on,
    examPassed: licensedNow || npn || !!p.exam_passed_on,
    npn,
    aml: appointed || !!p.aml_completed_on,
    insuracloud: appointed || !!p.contracting_sent_on || !!p.profile_submitted_on,
    profileSubmitted: appointed || !!p.profile_submitted_on,
    appointed,
  };
  const doneCount = steps.filter(s => done[s.key]).length;
  const next = steps.find(s => !done[s.key]) || null;
  const nextIndex = next ? steps.indexOf(next) : steps.length;
  // With carriers: which ones they have a number from so far.
  const carrierStatus = carriers ? carriers.map(c => ({ carrier: c, number: numbers[c] || '' })) : null;
  return { steps, done, doneCount, total: steps.length, next, nextIndex, licensed: licensedNow, carriers: carrierStatus, ownContracting: ownContracting(profile) };
}

export function daysBetween(a, b) {
  return Math.max(0, Math.round((new Date(b).getTime() - new Date(a).getTime()) / 864e5));
}
// "in 3 days", "today", "2 days ago" for an exam date (YYYY-MM-DD).
export function examWhen(dateStr) {
  if (!dateStr) return '';
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const d = new Date(`${dateStr}T00:00:00`);
  const n = Math.round((d.getTime() - today.getTime()) / 864e5);
  if (n === 0) return 'today';
  if (n === 1) return 'tomorrow';
  if (n > 1) return `in ${n} days`;
  if (n === -1) return 'yesterday';
  return `${-n} days ago`;
}

export async function fetchLicensingProgress(userId) {
  const { data, error } = await supabase.from('licensing_progress').select('*').eq('user_id', userId).maybeSingle();
  if (error) { console.error(error); return { error: true }; }
  return data || null;
}
export async function saveLicensingProgress(userId, patch) {
  const { data, error } = await supabase.from('licensing_progress')
    .upsert({ user_id: userId, ...patch }, { onConflict: 'user_id' }).select().single();
  if (error) { console.error(error); return { ok: false, error: error.message }; }
  return { ok: true, row: data };
}
// Everyone's progress the viewer is allowed to see (their downline, or
// everyone for super admins), keyed by user id.
export async function fetchLicensingForUsers(userIds) {
  if (!userIds.length) return new Map();
  const { data, error } = await supabase.from('licensing_progress').select('*').in('user_id', userIds);
  if (error) { console.error(error); return new Map(); }
  return new Map(data.map(r => [r.user_id, r]));
}

// A leader (or the person themselves) ticks a contracting step:
// 'sent' | 'unsent' | 'submitted' | 'unsubmitted'.
export async function markContractingStep(userId, step) {
  const { data, error } = await supabase.rpc('mark_contracting_step', { p_user: userId, p_step: step });
  if (error) { console.error(error); return { ok: false, error: error.message }; }
  return { ok: true, row: data };
}

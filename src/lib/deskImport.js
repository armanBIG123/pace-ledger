// The Contracting desk's Import agents: a contracting spreadsheet (CSV),
// one row per agent per carrier, turned into agents for the desk-import
// function. Pure, so tests/unit/deskImport.mjs can check it.
//
// Columns are matched by their headers, so the desk's own Export works, and
// so does a sheet with columns like Name, Email, NPN, Phone, Upline,
// Corporation, EIN, Submitted, Note, Carrier, Status, Writing number,
// Level, %, Contracted, Office status. Rows for the same agent (same email,
// or same name when there's no email) are put together.
import { toDate } from './leads.js';

const norm = h => String(h || '').toLowerCase().replace(/[^a-z0-9%#]+/g, ' ').trim();
const FIELDS = [
  ['name', /^(agent s name|agent name|name|full name|agent|names)$/],
  ['email', /^(email|e mail|email address)$/],
  ['npn', /^npn$/],
  ['phone', /^(phone|phone number|cell|mobile)$/],
  ['upline', /^(upline|direct upline|manager)$/],
  ['corp_name', /^(corporation|corporation name|agency|agency name|llc)$/],
  ['ein', /^ein$/],
  ['submitted_on', /^(submitted|profile submitted|date contract submitted|date submitted)$/],
  ['note', /^(note|notes|team note)$/],
  ['carrier', /^carrier$/],
  ['status', /^(status|carrier status|carrier status agent sees)$/],
  ['number', /^(writing number|writing #|writing|writing no)$/],
  ['level', /^(level|contract level)$/],
  ['pct', /^(%|pct|percent|comp|commission %)$/],
  ['contracted_on', /^(contracted|contracted date|contracted on)$/],
  ['office_status', /^(office status|status office use only)$/],
];

// header → { field: column index }
export function deskColumns(header) {
  const map = {};
  (header || []).forEach((h, i) => {
    const n = norm(h);
    const hit = FIELDS.find(([f, re]) => map[f] === undefined && re.test(n));
    if (hit) map[hit[0]] = i;
  });
  return map;
}

const STATUS_WORDS = { appointed: 'appointed', requested: 'requested', pending: 'pending', declined: 'declined', submitted: 'requested', 'not started': '' };

// rows (first is the header) → { agents, problems, carriers } for the import.
export function rowsToDeskAgents(rows, carriersAllowed = []) {
  const [header, ...body] = rows || [];
  const col = deskColumns(header);
  const problems = [];
  if (col.name === undefined) return { agents: [], problems: ["Couldn't find a Name column."], map: col };
  const allowed = new Map(carriersAllowed.map(c => [c.toLowerCase(), c]));
  const byKey = new Map();
  const get = (r, f) => (col[f] === undefined ? '' : String(r[col[f]] ?? '').trim());
  body.forEach((r, i) => {
    const name = get(r, 'name').replace(/\s+/g, ' ');
    if (!name) return;
    const email = get(r, 'email').toLowerCase();
    const key = email || `name:${name.toLowerCase()}`;
    let a = byKey.get(key);
    if (!a) {
      a = { name, email, npn: '', phone: '', upline: '', corp_name: '', ein: '', submitted_on: '', note: '', carriers: [] };
      byKey.set(key, a);
    }
    for (const f of ['npn', 'phone', 'upline', 'corp_name', 'ein', 'note']) if (!a[f] && get(r, f)) a[f] = get(r, f);
    const sub = toDate(get(r, 'submitted_on'));
    if (sub && !a.submitted_on) a.submitted_on = sub;
    const carrierRaw = get(r, 'carrier');
    if (!carrierRaw) return;
    const carrier = allowed.size ? allowed.get(carrierRaw.toLowerCase()) : carrierRaw;
    if (!carrier) { problems.push(`Row ${i + 2}: "${carrierRaw}" isn't one of this solar system's carriers.`); return; }
    const status = STATUS_WORDS[get(r, 'status').toLowerCase()] ?? '';
    const number = get(r, 'number');
    a.carriers.push({
      carrier, status: number ? 'appointed' : status, number: /^(na|n\/a|none)$/i.test(number) ? '' : number,
      level: get(r, 'level'), pct: get(r, 'pct').replace('%', ''), contracted_on: toDate(get(r, 'contracted_on')) || '', office_status: get(r, 'office_status'),
    });
  });
  const agents = [...byKey.values()];
  // An NPN is 4 to 10 digits; "pending" or "collect" means not yet.
  for (const a of agents) { const d = a.npn.replace(/\D/g, ''); a.npn = d.length >= 4 && d.length <= 10 ? d : ''; }
  for (const a of agents) if (!a.email) problems.push(`${a.name}: no email, so they'll be skipped until one is added.`);
  return { agents, problems, map: col };
}

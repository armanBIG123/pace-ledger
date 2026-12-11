// The Quoter's carrier data (quoter_data, see
// supabase/migrations/20261210180000_quoter.sql): read by people with the
// Quoter on, loaded and managed by super admins from Carrier data.
import { supabase } from '../supabaseClient.js';

const missing = error => !!error && (error.code === '42P01' || error.code === 'PGRST205' || error.code === 'PGRST202' || /does not exist|could not find/i.test(error.message || ''));
const NEEDS_UPDATE = 'The Quoter needs the latest database update. Ask Claude to check the migrations ran.';

let cache = null;

// { products: [product + _active, _updatedAt], conditions: [], medications: [], error? }
export async function fetchQuoterData({ fresh = false } = {}) {
  if (cache && !fresh) return cache;
  const { data, error } = await supabase.from('quoter_data').select('kind, id, data, active, updated_at');
  if (error) {
    if (!missing(error)) console.error(error);
    return { products: [], conditions: [], medications: [], error: missing(error) ? NEEDS_UPDATE : "Couldn't load the carriers. Check your connection and try again." };
  }
  const rows = data || [];
  const items = id => {
    const row = rows.find(r => r.kind === 'catalog' && r.id === id);
    return (row && row.data && Array.isArray(row.data.items)) ? row.data.items : [];
  };
  cache = {
    products: rows.filter(r => r.kind === 'product' && r.data).map(r => ({ ...r.data, id: r.id, _active: r.active !== false, _updatedAt: r.updated_at }))
      .sort((a, b) => `${a.carrier} ${a.product}`.localeCompare(`${b.carrier} ${b.product}`)),
    conditions: items('conditions'),
    medications: items('medications'),
  };
  return cache;
}

const LOAD_ERRORS = [
  [/not_allowed/, 'Only a super admin can load carrier data.'],
  [/bad_format/, "This isn't a Quoter data file."],
  [/bad_product: (.+)/, m => `Product "${m[1]}" is missing its id, carrier, product name, line or classes.`],
  [/bad_item: (.+)/, m => `"${m[1]}" in the conditions or medications needs an id and a name.`],
  [/too_big/, 'That file is too big to load at once. Split it into a few files.'],
  [/empty_bundle/, 'The file has nothing to load.'],
];

// Load a checked data file (super admins). { ok, counts } or { ok: false, error }.
export async function loadQuoterBundle(bundle) {
  const { data, error } = await supabase.rpc('pl_quoter_load', { p_bundle: bundle });
  cache = null;
  if (!error) return { ok: true, counts: data || {} };
  if (missing(error)) return { ok: false, error: NEEDS_UPDATE };
  const m = error.message || '';
  for (const [re, say] of LOAD_ERRORS) {
    const hit = re.exec(m);
    if (hit) return { ok: false, error: typeof say === 'function' ? say(hit) : say };
  }
  console.error(error);
  return { ok: false, error: "Couldn't load the file. Check your connection and try again." };
}

// Turn a product on or off for agents, or remove it (super admins).
export async function setQuoterProduct(id, { active = null, remove = false } = {}) {
  const { error } = await supabase.rpc('pl_quoter_product', { p_id: id, p_active: active, p_remove: remove });
  cache = null;
  if (!error) return { ok: true };
  if (missing(error)) return { ok: false, error: NEEDS_UPDATE };
  console.error(error);
  return { ok: false, error: /not_allowed/.test(error.message || '') ? 'Only a super admin can change carrier data.' : "Couldn't save. Check your connection and try again." };
}

// The signed-in person's carrier writing numbers (Contracting tab), so the
// Quoter can show the carriers they're appointed with. {} when none.
export async function fetchMyCarrierNumbers(userId) {
  const { data, error } = await supabase.from('profiles').select('carrier_writing_numbers').eq('id', userId).maybeSingle();
  if (error) { if (!missing(error)) console.error(error); return {}; }
  const n = data && data.carrier_writing_numbers;
  return n && typeof n === 'object' ? n : {};
}

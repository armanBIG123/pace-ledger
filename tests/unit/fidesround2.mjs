// Fides: the Contracting role's tools and tabs, and Home's What's next.
import { toolOn, roleLabel } from '../../src/lib/roles.js';
import { whatsNext } from '../../src/lib/whatsNext.js';
let f = 0; const ok = (c, m) => { if (c) console.log('ok', m); else { f++; console.log('FAIL', m); } };

const fides = { id: 's', contracting: false, quoter: true, tool_defaults: { today: false, clients: true, team: true } };
const staff = { role: 'contracting', tools: {} };
ok(toolOn(staff, fides, 'desk') && toolOn(staff, fides, 'quoter'), 'Contracting: the desk and the Quoter');
ok(!toolOn(staff, fides, 'clients') && !toolOn(staff, fides, 'team') && !toolOn(staff, fides, 'today'), 'no activity tools, whatever Fides gives everyone');
ok(toolOn({ role: 'contracting', tools: { clients: true } }, fides, 'clients'), 'unless a super admin turns one on');
ok(!toolOn(staff, { id: 'b', contracting: true }, 'desk'), 'no desk where a solar system doesn\'t contract on its own');
ok(!toolOn({ role: 'advisor', tools: {} }, fides, 'desk'), 'an advisor: no desk');
ok(roleLabel('contracting') === 'Contracting', 'labelled Contracting');

const status = (next, numbers = {}) => ({ next, nextIndex: 5, total: 7, carriers: ['AFLAC', 'Athene', 'CICA'].map(c => ({ carrier: c, number: numbers[c] || null })) });
const now = new Date('2026-12-18T12:00:00Z').getTime();
let items = whatsNext({ status: status({ title: 'Submit your contracting profile' }), requests: {
  Athene: { status: 'pending', note: 'Call Athene about your background check.', at: '2026-12-17T10:00:00Z' },
  CICA: { status: 'declined', note: 'Not in your state.', at: '2026-12-10T10:00:00Z' },
  AFLAC: { status: 'requested', note: null } }, docs: [
  { id: 'd1', shared: true, uploaded_by: 'desk', file_name: 'Athene welcome kit.pdf', created_at: '2026-12-16T10:00:00Z' },
  { id: 'd2', shared: true, uploaded_by: 'me', file_name: 'My E&O.pdf', created_at: '2026-12-16T10:00:00Z' },
  { id: 'd3', shared: true, uploaded_by: 'desk', file_name: 'Old.pdf', created_at: '2026-11-01T10:00:00Z' }], me: 'me', now });
ok(items.map(i => i.key).join(' ') === 'note:Athene note:CICA doc:d1 step', 'notes (newest first), then a new document, then the next step: ' + items.map(i => i.key).join(' '));
ok(items[0].body === 'Call Athene about your background check.' && items[0].go === 'contracting', 'the note itself, to Contracting');
items = whatsNext({ status: status(null, { AFLAC: '123', CICA: '9' }), requests: {}, docs: [], me: 'me', tools: { quoter: true }, now });
ok(items.length === 1 && items[0].title === 'Write business with your 2 carriers' && items[0].body === 'AFLAC, CICA' && items[0].go === 'quoter', 'appointed: the carriers to write with, and the Quoter');
items = whatsNext({ status: status(null, { AFLAC: '1', Athene: '2', CICA: '3' }), requests: { CICA: { status: 'declined', note: 'old note' } }, me: 'me', now });
ok(items.length === 1 && items[0].kind === 'write', 'a note on a carrier they now have doesn\'t show');
if (f) { console.log(`${f} failed`); process.exit(1); }

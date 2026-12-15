// The info pages (home, documentation, support, privacy policy, terms, delete
// account, offline) say "FIG Agent Portal" on portal.fidesinsurancegroup.com
// and go out exactly as written on big-pace-ledger.com, whose home page and
// privacy policy are the ones Google verified for sign-in.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import worker from '../../worker/index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PAGES = ['home', 'documentation', 'support', 'privacy-policy', 'terms-of-service', 'delete-account', 'offline'];
const file = name => fs.readFileSync(path.join(ROOT, 'public', `${name}.html`), 'utf8');
let failures = 0;
const ok = (c, m) => { if (c) console.log('ok', m); else { failures++; console.log('FAIL', m); } };

// Like Cloudflare's assets: /home serves home.html, /home.html redirects to /home.
const assets = { fetch: async req => {
  const u = new URL(req.url);
  const m = u.pathname.match(/^\/([a-z-]+)(\.html)?$/);
  if (m && PAGES.includes(m[1])) {
    if (m[2]) return new Response(null, { status: 307, headers: { location: `/${m[1]}` } });
    const body = file(m[1]);
    return new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8', etag: '"p1"', 'content-length': String(Buffer.byteLength(body)) } });
  }
  return new Response('x', { headers: { 'content-type': 'text/plain' } });
} };
const get = (url, init) => worker.fetch(new Request(url, init), { ASSETS: assets });
const NOTE = /<p class="site-note">[^<]*<\/p>/;

for (const name of PAGES) {
  // Fides' address
  const res = await get(`https://portal.fidesinsurancegroup.com/${name}`);
  const html = await res.text();
  ok(res.status === 200 && res.headers.get('content-type').includes('text/html'), `portal ${name}: served as HTML`);
  ok(/<title>FIG Agent Portal[^<]*<\/title>/.test(html), `portal ${name}: title says FIG Agent Portal`);
  const rest = html.replace(NOTE, '').replace(/The PaceLedger iPhone and Android apps|Open the PaceLedger app|remove Big Pace Ledger from/g, '');
  ok(!/PaceLedger|Pace Ledger|Pace<em>|big-pace-ledger|Big Insurance Network/.test(rest), `portal ${name}: no PaceLedger name left outside the note and app-store wording`);
  ok(!html.includes(''), `portal ${name}: no placeholder left`);
  ok(!/href="[^"]* [^"]*"/.test(html), `portal ${name}: no spaces inside a link`);
  ok(res.headers.get('x-frame-options') === 'DENY' && res.headers.get('x-content-type-options') === 'nosniff', `portal ${name}: security headers`);
  ok(!res.headers.get('etag') && !res.headers.get('content-length'), `portal ${name}: stale length and etag dropped`);
  if (name === 'offline') {
    ok(!html.includes('site-brand') && html.includes("'https://portal.fidesinsurancegroup.com/'"), 'portal offline: own look, Try again goes to the portal');
  } else {
    ok((html.match(/class="site-brand"/g) || []).length === 1 && html.includes('src="/brands/fides-badge.png"'), `portal ${name}: one Fides badge`);
    ok(NOTE.test(html) && /Google shows it as Big Pace Ledger/.test(html), `portal ${name}: note on where the PaceLedger name still shows`);
    ok(html.includes('<link rel="icon" type="image/png" href="/brands/fides-badge.png" />'), `portal ${name}: Fides tab icon`);
  }

  // The main address: byte for byte
  const main = await get(`https://big-pace-ledger.com/${name}`);
  ok(main.status === 200 && (await main.text()) === file(name), `main ${name}: exactly as written`);
  ok(main.headers.get('etag') === '"p1"' && main.headers.get('x-frame-options') === 'DENY', `main ${name}: etag kept, security headers added`);

  // The .html address still redirects
  const r = await get(`https://portal.fidesinsurancegroup.com/${name}.html`);
  ok(r.status === 307 && r.headers.get('location') === `/${name}`, `${name}.html: redirect passes through`);
}

{
  const home = await (await get('https://portal.fidesinsurancegroup.com/home')).text();
  ok(home.includes('<h1>Fides Insurance Group Agent Portal</h1>'), 'portal home: heading');
  ok(home.includes('The Fides Insurance Group Agent Portal (FIG Agent Portal) is an internal tool'), 'portal home: first sentence');
  ok(home.includes('The FIG Agent Portal asks only for') && home.includes('The FIG Agent Portal is built for internal use'), 'portal home: sentences start with The');
  ok(home.includes('<footer>Fides Insurance Group — portal.fidesinsurancegroup.com</footer>'), 'portal home: footer');
  const priv = await (await get('https://portal.fidesinsurancegroup.com/privacy-policy')).text();
  ok(priv.includes('The Fides Insurance Group Agent Portal ("FIG Agent Portal", portal.fidesinsurancegroup.com)'), 'portal privacy: about line');
  ok(priv.includes('remove Big Pace Ledger from') && priv.includes('The PaceLedger iPhone and Android apps'), 'portal privacy: Google and app-store names kept where people look for them');
  ok(priv.includes('<h1>FIG Agent Portal — Privacy Policy</h1>'), 'portal privacy: heading');
  const del = await (await get('https://portal.fidesinsurancegroup.com/delete-account')).text();
  ok(del.includes('FIG Agent Portal by Fides Insurance Group') && del.includes('<a href="https://portal.fidesinsurancegroup.com">portal.fidesinsurancegroup.com</a>'), 'portal delete account: owner line and link');
  ok(del.includes('subject=Delete%20my%20FIG%20Agent%20Portal%20account'), 'portal delete account: email subject stays a valid link');
  const head = await get('https://portal.fidesinsurancegroup.com/home', { method: 'HEAD' });
  ok(head.status === 200 && (await head.text()) === '', 'HEAD: no body');
  const other = await get('https://portal.fidesinsurancegroup.com/brands/fides-badge.png');
  ok((await other.text()) === 'x', 'other files pass straight through');
}

if (failures) { console.log(`${failures} failed`); process.exit(1); }

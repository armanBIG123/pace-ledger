// Link previews (text messages, Slack, Facebook) read the page's HTML without
// running the app, so worker/index.js puts the right title, description and
// share image in it for each address: Fides' on portal.fidesinsurancegroup.com,
// PaceLedger's everywhere else.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import worker, { SITES, withHead, INFO_PAGE } from '../../worker/index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const INDEX = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
let failures = 0;
const ok = (c, m) => { if (c) console.log('ok', m); else { failures++; console.log('FAIL', m); } };

const assets = { fetch: async req => {
  const u = new URL(req.url);
  if (u.pathname === '/' || u.pathname === '/index.html') {
    if (req.headers.get('if-none-match') === '"v1"') return new Response(null, { status: 304, headers: { etag: '"v1"' } });
    return new Response(INDEX, { headers: { 'content-type': 'text/html; charset=utf-8', etag: '"v1"', 'content-length': String(INDEX.length) } });
  }
  return new Response('console.log(1)', { headers: { 'content-type': 'application/javascript' } });
} };
const get = (url, init) => worker.fetch(new Request(url, init), { ASSETS: assets });
const meta = (html, prop) => (html.match(new RegExp(`<meta (?:property|name)="${prop}" content="([^"]*)"`)) || [])[1];

// Fides' address, including an invite link
{
  const res = await get('https://portal.fidesinsurancegroup.com/?join=tok_secret123');
  const html = await res.text();
  ok(res.status === 200 && res.headers.get('content-type').includes('text/html'), 'portal: page served as HTML');
  ok((html.match(/<title>/g) || []).length === 1 && html.includes('<title>FIG Agent Portal</title>'), 'portal: one title, FIG Agent Portal');
  ok(meta(html, 'og:title') === 'FIG Agent Portal' && meta(html, 'twitter:title') === 'FIG Agent Portal', 'portal: og:title and twitter:title');
  ok(!/[·|–—-]/.test(meta(html, 'og:title')), 'portal: og:title has no separator (Apple TN3156)');
  ok(meta(html, 'og:site_name') === 'Fides Insurance Group', 'portal: site name separate from the title');
  ok(meta(html, 'apple-mobile-web-app-title') === 'FIG Agent Portal' && meta(html, 'application-name') === 'FIG Agent Portal', 'portal: app-title tags');
  ok(/agent portal/.test(meta(html, 'og:description') || ''), 'portal: og:description');
  ok(meta(html, 'description') === meta(html, 'og:description'), 'portal: plain description matches');
  ok(meta(html, 'og:image') === 'https://portal.fidesinsurancegroup.com/brands/fides-og.png', 'portal: share image is an absolute URL on the portal');
  ok(meta(html, 'twitter:card') === 'summary_large_image', 'portal: wide card');
  ok(meta(html, 'og:url') === 'https://portal.fidesinsurancegroup.com/', 'portal: og:url is the bare address');
  ok(!html.includes('tok_secret123'), 'portal: the invite token never lands in the page');
  ok((html.match(/name="theme-color"/g) || []).length === 1 && meta(html, 'theme-color') === '#0a1a35', 'portal: one theme color, Fides navy');
  ok(html.includes('<link rel="icon" type="image/png" href="/brands/fides-badge.png" />'), 'portal: Fides tab icon');
  ok(html.includes('<link rel="apple-touch-icon" href="/brands/fides-touch-icon.png" />'), 'portal: Fides home-screen icon');
  ok(html.includes('<div id="root"></div>') && html.includes('src="/src/main.jsx"'), 'portal: the app itself is untouched');
  ok(html.includes("document.documentElement.dataset.brand = 'fides'"), 'portal: the early brand script stays');
  ok(res.headers.get('cache-control') === 'no-store', 'portal: page not cached');
  ok(res.headers.get('x-frame-options') === 'DENY' && res.headers.get('x-content-type-options') === 'nosniff', 'portal: security headers kept');
  ok(!res.headers.get('etag') && !res.headers.get('content-length'), 'portal: stale length and etag dropped');
}

// The main address
{
  const html = await (await get('https://big-pace-ledger.com/')).text();
  ok(html.includes('<title>PaceLedger</title>') && (html.match(/<title>/g) || []).length === 1, 'main: one title, PaceLedger');
  ok(/insurance agency/.test(meta(html, 'og:description') || ''), 'main: description');
  ok(meta(html, 'og:image') === 'https://big-pace-ledger.com/app-icon-1024.png' && meta(html, 'twitter:card') === 'summary', 'main: square app icon as the share image');
  ok(meta(html, 'theme-color') === '#13212E', 'main: original theme color');
  ok(meta(html, 'apple-mobile-web-app-title') === 'PaceLedger', 'main: app title PaceLedger');
  ok(!html.includes('fides-badge'), 'main: no Fides icon');
}
{
  const html = await (await get('https://big-pace-ledger.com/index.html')).text();
  ok(meta(html, 'og:title') === 'PaceLedger', '/index.html gets the same treatment');
}

// Everything else passes straight through
{
  const res = await get('https://portal.fidesinsurancegroup.com/assets/app.js');
  ok(res.headers.get('content-type') === 'application/javascript' && (await res.text()) === 'console.log(1)', 'files other than the page are untouched');
  const r304 = await get('https://portal.fidesinsurancegroup.com/', { headers: { 'if-none-match': '"v1"' } });
  ok(r304.status === 304, 'a 304 passes through');
  const head = await get('https://portal.fidesinsurancegroup.com/', { method: 'HEAD' });
  ok(head.status === 200 && (await head.text()) === '', 'HEAD: no body');
}

// Values are escaped; every site's image exists in public/
{
  const html = withHead('<html><head><title>x</title></head><body></body></html>', 'portal.fidesinsurancegroup.com', 'https://a"b');
  ok(html.includes('content="https://a&quot;b/"'), 'attribute values escaped');
  for (const [host, s] of Object.entries(SITES)) {
    ok(fs.existsSync(path.join(ROOT, 'public', s.image)), `${host}: ${s.image} is in public/`);
    if (s.icon) ok(fs.existsSync(path.join(ROOT, 'public', s.icon)), `${host}: ${s.icon} is in public/`);
  }
  ok(fs.existsSync(path.join(ROOT, 'public/app-icon-1024.png')), 'main share image is in public/');
}

// Every solar system address in the app has a preview here
{
  const brand = fs.readFileSync(path.join(ROOT, 'src/lib/brand.js'), 'utf8');
  const hosts = [...(brand.match(/SITE_HOSTS\s*=\s*\{([^}]*)\}/) || [, ''])[1].matchAll(/'([a-z0-9.-]+)'\s*:/g)].map(m => m[1]);
  ok(hosts.length > 0 && hosts.every(h => SITES[h]), 'every address in brand.js SITE_HOSTS has a share preview');
}

// wrangler.jsonc sends only the page and the info pages through the Worker
{
  const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'wrangler.jsonc'), 'utf8').replace(/^\s*\/\/.*$/gm, ''));
  ok(cfg.main === 'worker/index.js' && cfg.assets.binding === 'ASSETS', 'wrangler: Worker and assets binding');
  const first = cfg.assets.run_worker_first;
  ok(first[0] === '/' && first[1] === '/index.html', 'wrangler: the page runs the Worker');
  ok(first.slice(2).length > 0 && first.slice(2).every(p => INFO_PAGE.test(p)), 'wrangler: everything else that runs the Worker is an info page');
  ok(first.slice(2).every(p => p.endsWith('.html') ? fs.existsSync(path.join(ROOT, 'public', p)) : first.includes(`${p}.html`)), 'wrangler: each info page exists, with and without .html');
  ok(cfg.assets.not_found_handling === 'single-page-application', 'wrangler: app routes still fall back to the page');
}

if (failures) { console.log(`${failures} failed`); process.exit(1); }

// The site's front door on Cloudflare. Everything is a static file from dist/
// except the pages listed in run_worker_first (wrangler.jsonc):
//  - the app's page ("/" and "/index.html") gets the right title, description
//    and share image for the address it was opened on. Text messages, Slack,
//    Facebook and the like build their link previews from this HTML without
//    running the app, so it has to be in the page the server sends.
//  - the info pages (home, documentation, support, privacy policy, terms,
//    delete account, offline) wear a solar system's name on its own address.
//    On big-pace-ledger.com they go out exactly as written: big-pace-ledger.com/home
//    and its privacy policy are the pages Google verified for sign-in.
//
// A solar system's own address goes here too (src/lib/brand.js SITE_HOSTS).

// "PaceLedger" where it has to stay: the iPhone and Android app keeps that name
// in the App Store and Google Play.
const KEEP = '\uE000';

// The info pages on portal.fidesinsurancegroup.com. Each [from, to] runs in
// order over the page; the longer phrases come first.
const FIDES_PAGES = {
  brand: 'Fides Insurance Group',
  badge: '/brands/fides-badge.png',
  note: 'The FIG Agent Portal runs on PaceLedger. Google shows it as Big Pace Ledger when you connect your calendar, and the iPhone and Android app is called PaceLedger.',
  text: [
    ['PaceLedger (Big Pace Ledger) by Big Insurance Network', 'FIG Agent Portal by Fides Insurance Group'],
    [/Big Pace Ledger \("PaceLedger",\s*big-pace-ledger\.com\)/g, 'The Fides Insurance Group Agent Portal ("FIG Agent Portal", portal.fidesinsurancegroup.com)'],
    ['Big Pace Ledger (PaceLedger)', 'The Fides Insurance Group Agent Portal (FIG Agent Portal)'],
    ['<title>Big Pace Ledger</title>', '<title>FIG Agent Portal</title>'],
    ['<h1>Big Pace Ledger</h1>', '<h1>Fides Insurance Group Agent Portal</h1>'],
    ['Big Pace Ledger — big-pace-ledger.com', 'Fides Insurance Group — portal.fidesinsurancegroup.com'],
    ['Big Pace Ledger', 'The FIG Agent Portal'],
    // Google lists the connection under its own app name.
    ['remove PaceLedger from', 'remove Big Pace Ledger from'],
    ['Open the PaceLedger app', `Open the ${KEEP} app`],
    ['The PaceLedger iPhone and Android apps', `The ${KEEP} iPhone and Android apps`],
    ['Pace<em>Ledger</em>', 'FIG Agent Portal'],
    ['PaceLedger home', 'Agent Portal home'],
    ['%20PaceLedger%20', '%20FIG%20Agent%20Portal%20'],
    ['subject=PaceLedger%20', 'subject=FIG%20Agent%20Portal%20'],
    ['https://big-pace-ledger.com', 'https://portal.fidesinsurancegroup.com'],
    ['>big-pace-ledger.com<', '>portal.fidesinsurancegroup.com<'],
    ['PaceLedger', 'FIG Agent Portal'],
  ],
  style: `<style>
  .site-brand { display: flex; align-items: center; gap: 12px; margin: 0 0 28px; text-decoration: none; }
  .site-brand img { width: 56px; height: 56px; }
  .site-brand span { font-family: Georgia, serif; font-size: 14px; letter-spacing: .14em; text-transform: uppercase; color: #0a1a35; }
  h1, h2, h3 { color: #0a1a35; }
  .links a.primary { background: #0a1a35; border-color: #0a1a35; color: #fbfaf6; }
  .site-note { margin-top: 32px; font-size: 13px; color: #7C8998; }
</style>`,
};

export const SITES = {
  'portal.fidesinsurancegroup.com': {
    title: 'FIG Agent Portal',
    siteName: 'Fides Insurance Group',
    description: 'Sign in to the Fides Insurance Group agent portal: your licensing, contracting, quotes and team in one place.',
    image: '/brands/fides-og.png', imageWidth: 1200, imageHeight: 630, imageAlt: 'Fides Insurance Group agent portal',
    icon: '/brands/fides-badge.png', touchIcon: '/brands/fides-touch-icon.png',
    themeColor: '#0a1a35',
    pages: FIDES_PAGES,
  },
};

export const DEFAULT_SITE = {
  title: 'PaceLedger',
  siteName: 'PaceLedger',
  description: 'PaceLedger runs the daily habits that build an insurance agency: prospecting, appointments, recruiting, licensing and recognition.',
  image: '/app-icon-1024.png', imageWidth: 1024, imageHeight: 1024, imageAlt: 'PaceLedger',
  themeColor: '#13212E',
};

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// The <head> lines for one address. og:url is the bare address, never the
// link that was shared (an invite link carries a sign-up token). Apple's
// previews want og:title short and without the site name or a separator
// ("Name · Page"); the site name goes in og:site_name. The app-title tags
// name the page when it's saved to a home screen, and leave Messages nothing
// else to guess from.
export function headFor(hostname, origin) {
  const s = SITES[hostname] || DEFAULT_SITE;
  const big = s.imageWidth > s.imageHeight;
  const lines = [
    `<title>${esc(s.title)}</title>`,
    `<meta name="description" content="${esc(s.description)}" />`,
    `<meta name="theme-color" content="${esc(s.themeColor)}" />`,
    `<meta name="application-name" content="${esc(s.title)}" />`,
    `<meta name="apple-mobile-web-app-title" content="${esc(s.title)}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${esc(s.siteName)}" />`,
    `<meta property="og:title" content="${esc(s.title)}" />`,
    `<meta property="og:description" content="${esc(s.description)}" />`,
    `<meta property="og:url" content="${esc(origin)}/" />`,
    `<meta property="og:image" content="${esc(origin + s.image)}" />`,
    `<meta property="og:image:width" content="${s.imageWidth}" />`,
    `<meta property="og:image:height" content="${s.imageHeight}" />`,
    `<meta property="og:image:alt" content="${esc(s.imageAlt)}" />`,
    `<meta name="twitter:card" content="${big ? 'summary_large_image' : 'summary'}" />`,
    `<meta name="twitter:title" content="${esc(s.title)}" />`,
    `<meta name="twitter:description" content="${esc(s.description)}" />`,
    `<meta name="twitter:image" content="${esc(origin + s.image)}" />`,
  ];
  if (s.icon) lines.push(`<link rel="icon" type="image/png" href="${esc(s.icon)}" />`);
  if (s.touchIcon) lines.push(`<link rel="apple-touch-icon" href="${esc(s.touchIcon)}" />`);
  return lines.join('\n    ');
}

// index.html's own <title> and theme-color give way to the lines above.
export function withHead(html, hostname, origin) {
  const head = headFor(hostname, origin);
  const out = html
    .replace(/<title>[^<]*<\/title>/, '')
    .replace(/<meta name="theme-color"[^>]*>/, '');
  return out.includes('</head>') ? out.replace('</head>', `    ${head}\n  </head>`) : out;
}

// The info pages the Worker handles (wrangler.jsonc run_worker_first lists the same).
export const INFO_PAGE = /^\/(home|documentation|support|privacy-policy|terms-of-service|delete-account|offline)(\.html)?$/;

// One info page in a solar system's name: its words, plus its badge, colors and
// a note on where the PaceLedger name still shows. The offline page keeps its
// own look (it has a dark mode), so it only gets the words.
export function rebrandPage(html, pages, pathname) {
  let out = html;
  for (const [from, to] of pages.text) out = typeof from === 'string' ? out.split(from).join(to) : out.replace(from, to);
  out = out.split(KEEP).join('PaceLedger');
  if (/^\/offline(\.html)?$/.test(pathname)) return out;
  return out
    .replace('</head>', `<link rel="icon" type="image/png" href="${esc(pages.badge)}" />\n${pages.style}\n</head>`)
    .replace('<body>', `<body>\n<a class="site-brand" href="/"><img src="${esc(pages.badge)}" alt="" width="56" height="56" /><span>${esc(pages.brand)}</span></a>`)
    .replace('</body>', `<p class="site-note">${esc(pages.note)}</p>\n</body>`);
}

// Same as public/_headers, which doesn't reach a response the Worker builds.
const SECURITY_HEADERS = {
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};
const PAGE_HEADERS = { ...SECURITY_HEADERS, 'Cache-Control': 'no-store' };

export default {
  async fetch(request, env) {
    const res = await env.ASSETS.fetch(request);
    const type = res.headers.get('content-type') || '';
    if (res.status !== 200 || !type.includes('text/html')) return res;
    const url = new URL(request.url);
    const headers = new Headers(res.headers);
    if (INFO_PAGE.test(url.pathname)) {
      for (const [k, v] of Object.entries(SECURITY_HEADERS)) headers.set(k, v);
      const site = SITES[url.hostname];
      // Any other address: the page exactly as written.
      if (!site || !site.pages) return new Response(res.body, { status: 200, headers });
      const html = rebrandPage(await res.text(), site.pages, url.pathname);
      headers.delete('content-length');
      headers.delete('etag');
      return new Response(request.method === 'HEAD' ? null : html, { status: 200, headers });
    }
    const html = withHead(await res.text(), url.hostname, url.origin);
    headers.delete('content-length');
    headers.delete('etag');
    for (const [k, v] of Object.entries(PAGE_HEADERS)) headers.set(k, v);
    return new Response(request.method === 'HEAD' ? null : html, { status: 200, headers });
  },
};

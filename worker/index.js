// The site's front door on Cloudflare. Everything is a static file from dist/
// except the page itself ("/" and "/index.html", see run_worker_first in
// wrangler.jsonc), which gets the right title, description and share image
// for the address it was opened on. Text messages, Slack, Facebook and the
// like build their link previews from this HTML without running the app, so
// it has to be in the page the server sends.
//
// A solar system's own address goes here too (src/lib/brand.js SITE_HOSTS).

export const SITES = {
  'portal.fidesinsurancegroup.com': {
    title: 'FIG Agent Portal',
    siteName: 'Fides Insurance Group',
    description: 'Sign in to the Fides Insurance Group agent portal: your licensing, contracting, quotes and team in one place.',
    image: '/brands/fides-og.png', imageWidth: 1200, imageHeight: 630, imageAlt: 'Fides Insurance Group agent portal',
    icon: '/brands/fides-badge.png', touchIcon: '/brands/fides-touch-icon.png',
    themeColor: '#0a1a35',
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

// Same as public/_headers, which doesn't reach a response the Worker builds.
const PAGE_HEADERS = {
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Cache-Control': 'no-store',
};

export default {
  async fetch(request, env) {
    const res = await env.ASSETS.fetch(request);
    const type = res.headers.get('content-type') || '';
    if (res.status !== 200 || !type.includes('text/html')) return res;
    const url = new URL(request.url);
    const html = withHead(await res.text(), url.hostname, url.origin);
    const headers = new Headers(res.headers);
    headers.delete('content-length');
    headers.delete('etag');
    for (const [k, v] of Object.entries(PAGE_HEADERS)) headers.set(k, v);
    return new Response(request.method === 'HEAD' ? null : html, { status: 200, headers });
  },
};

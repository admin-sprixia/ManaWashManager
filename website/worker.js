// The public website: its static pages, and one page for every membership card's QR code (/c/<code>).
const API = 'https://api.manawashmanager.com';
const cardHeaders = (api) => ({
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': `default-src 'none'; img-src 'self'; style-src 'self'; script-src 'self'; connect-src ${api}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
});

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/c/')) return env.ASSETS.fetch(request);
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405 });
    const page = await env.ASSETS.fetch(new URL('/card', url));
    const res = new Response(page.body, page);
    for (const [name, value] of Object.entries(cardHeaders(env.API ?? API))) res.headers.set(name, value);
    return res;
  },
};

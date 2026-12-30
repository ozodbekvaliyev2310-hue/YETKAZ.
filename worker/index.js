/**
 * Uch ish: 1) video bo'laklari; 2) do'kon havolasi Telegram, Instagram kabi joyga tashlansa do'kon nomi va rasmi chiqadi;
 * 3) sitemap.xml ga ochiq do'konlar qo'shiladi; 4) qisqa havola yetkazgo.com/<do'kon> do'kon sahifasiga olib boradi (057). Odamlarga do'kon sahifasi o'zgarishsiz, kutmasdan beriladi.
 *
 * Video: Cloudflare statik fayllari "Range" so'roviga butun faylni qaytaradi, iPhone (Safari) esa bunday videoni ochmaydi.
 * Video yig'ishda 1 MB dan bo'linadi (scripts/video-bolak.mjs); so'ralgan joyi shu bo'laklardan ulab beriladi.
 * Boshqa hamma sahifa va fayllar bu kodga kirmaydi (wrangler.jsonc → run_worker_first).
 */
export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (url.pathname === '/store/') return shop(req, env, url);
    if (url.pathname === '/sitemap.xml') return siteMap(req, env, url);
    if (!url.pathname.startsWith('/qollanma/')) return other(req, env, url);
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') || '');
    if (!range || (!range[1] && !range[2]) || !/^\/qollanma\/[\w-]+\.mp4$/.test(url.pathname)) return withRanges(await env.ASSETS.fetch(req));
    const get = (p) => env.ASSETS.fetch(new Request(url.origin + url.pathname.replace('/qollanma/', '/qollanma/bolak/') + '/' + p));
    const m = await get('hajm.json');
    if (!m.ok) return withRanges(await env.ASSETS.fetch(req));
    const { size, part } = await m.json();
    let a = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    let b = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (a >= size || a > b) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } });
    const headers = {
      'Content-Type': 'video/mp4', 'Content-Length': String(b - a + 1), 'Content-Range': `bytes ${a}-${b}/${size}`,
      'Accept-Ranges': 'bytes', 'Cache-Control': 'public, max-age=2592000', 'X-Content-Type-Options': 'nosniff',
    };
    if (req.method === 'HEAD') return new Response(null, { status: 206, headers });
    const { readable, writable } = new FixedLengthStream(b - a + 1);
    ctx.waitUntil((async () => {
      try {
        for (let i = Math.floor(a / part); i <= Math.floor(b / part); i++) {
          const from = Math.max(0, a - i * part), to = Math.min(part, b - i * part + 1), full = Math.min(part, size - i * part);
          const r = await get(i + '.bin');
          if (!r.ok) throw new Error('bolak ' + i);
          if (from === 0 && to >= full) await r.body.pipeTo(writable, { preventClose: true });
          else { const w = writable.getWriter(); await w.write(new Uint8Array(await r.arrayBuffer(), from, to - from)); w.releaseLock(); }
        }
        await writable.close();
      } catch (e) { await writable.abort(e).catch(() => undefined); } // tomosha to'xtatildi
    })());
    return new Response(readable, { status: 206, headers });
  },
};

/** Bunday fayl ham, sahifa ham yo'q: qisqa do'kon havolasi bo'lsa do'konga, aks holda 404 sahifa */
async function other(req, env, url) {
  let name = '';
  try { name = decodeURIComponent(url.pathname).toLowerCase(); } catch { /* buzuq manzil */ }
  const slug = /^\/@?([a-z0-9][a-z0-9-]{0,119})\/?$/.exec(name)?.[1];
  const page = await env.ASSETS.fetch(req);
  if (page.status !== 404) return page;
  if (slug && (req.method === 'GET' || req.method === 'HEAD')) {
    const q = new URLSearchParams({ slug });
    const panel = url.searchParams.get('panel'); if (panel) q.set('panel', panel);
    return new Response(null, { status: 302, headers: { Location: url.origin + '/store/?' + q, 'Cache-Control': 'public, max-age=300' } });
  }
  let no = await env.ASSETS.fetch(new Request(url.origin + '/404'));
  if (no.status !== 200) no = await env.ASSETS.fetch(new Request(url.origin + '/404/'));
  const h = new Headers(no.headers); h.delete('ETag'); h.set('Cache-Control', 'no-cache');
  return new Response(req.method === 'HEAD' ? null : no.body, { status: 404, headers: h });
}

const BOT = /bot|crawl|spider|facebookexternalhit|facebookcatalog|whatsapp|telegram|viber|vkshare|skype|preview|embed/i;
/** Ochiq kalit bilan faqat ochiq do'konlar o'qiladi (bazadagi qoida). Baza javob bermasa — null, sahifa oddiy holicha beriladi */
async function stores(env, query) {
  try {
    const r = await fetch(env.SB_URL + '/rest/v1/stores?status=eq.APPROVED&' + query, { headers: { apikey: env.SB_KEY, Authorization: 'Bearer ' + env.SB_KEY }, signal: AbortSignal.timeout(3000) });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}
async function shop(req, env, url) {
  const page = await env.ASSETS.fetch(req);
  const slug = url.searchParams.get('slug') || '';
  if (page.status !== 200 || !/^[a-z0-9-]{1,120}$/.test(slug) || !BOT.test(req.headers.get('user-agent') || '')) return page;
  const s = (await stores(env, 'select=name,category,description,district,banner_url,logo_url&limit=1&slug=eq.' + slug))?.[0];
  if (!s) return page;
  const title = s.name + ' — YETKAZGO', link = url.origin + '/' + slug;
  const text = [[s.category, s.district].filter(Boolean).join(', '), (s.description || '').replace(/\s+/g, ' ').trim() || 'Menyuni ko‘ring va onlayn buyurtma bering'].filter(Boolean).join('. ').slice(0, 200);
  const img = s.banner_url || s.logo_url;
  const set = (v) => ({ element(e) { e.setAttribute('content', v); } });
  let w = new HTMLRewriter()
    .on('title', { element(e) { e.setInnerContent(title); } })
    .on('meta[name="description"],meta[property="og:description"],meta[name="twitter:description"]', set(text))
    .on('meta[property="og:title"],meta[name="twitter:title"]', set(title))
    .on('head', { element(e) { const u = link.replace(/&/g, '&amp;'); e.append(`<link rel="canonical" href="${u}"/><meta property="og:url" content="${u}"/>`, { html: true }); } });
  if (img) w = w.on('meta[property="og:image"],meta[name="twitter:image"]', set(img)).on('meta[property="og:image:alt"]', set(s.name))
    .on('meta[property="og:image:width"],meta[property="og:image:height"]', { element(e) { e.remove(); } });
  const h = new Headers(page.headers); h.delete('ETag'); h.set('Cache-Control', 'no-cache'); h.set('Vary', 'User-Agent');
  return w.transform(new Response(page.body, { status: 200, headers: h }));
}
async function siteMap(req, env, url) {
  const page = await env.ASSETS.fetch(new Request(url.origin + '/sitemap.xml'));
  const list = page.status === 200 ? await stores(env, 'select=slug&order=slug&limit=1000') : null;
  if (!list?.length) return page;
  const add = list.filter((s) => /^[a-z0-9-]+$/.test(s.slug)).map((s) => `<url><loc>${url.origin}/${s.slug}</loc><changefreq>daily</changefreq><priority>0.8</priority></url>\n`).join('');
  return new Response((await page.text()).replace('</urlset>', add + '</urlset>'), { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff' } });
}
function withRanges(r) { const h = new Headers(r.headers); if (r.status === 200) h.set('Accept-Ranges', 'bytes'); return new Response(r.body, { status: r.status, headers: h }); }

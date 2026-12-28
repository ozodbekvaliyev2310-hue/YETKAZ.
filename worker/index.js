/**
 * Faqat video uchun. Cloudflare statik fayllari "Range" so'roviga butun faylni qaytaradi, iPhone (Safari) esa bunday videoni ochmaydi.
 * Video yig'ishda 1 MB dan bo'linadi (scripts/video-bolak.mjs); so'ralgan joyi shu bo'laklardan ulab beriladi.
 * Boshqa hamma sahifa va fayllar bu kodga kirmaydi (wrangler.jsonc → run_worker_first).
 */
export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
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
function withRanges(r) { const h = new Headers(r.headers); if (r.status === 200) h.set('Accept-Ranges', 'bytes'); return new Response(r.body, { status: r.status, headers: h }); }

// =====================================================================
// YETKAZ — "Telegramni ulash" uchun Supabase Edge Function
// Deploy:  supabase functions deploy telegram-auth --no-verify-jwt
// Secret:  supabase secrets set TELEGRAM_BOT_TOKEN=<@BotFather bergan token> SITE_URL=https://yetkaz.uz
// Email bilan kirgan kafe egasi, xodim, kuryer yoki admin o'z hisobiga Telegramni bog'laydi: xabarlar shu yerga keladi.
// Telegram ma'lumoti bot tokeni bilan tekshiriladi (soxtasi o'tmaydi), kim ekanligi sessiya tokenidan aniqlanadi.
// Bu funksiya hisob ochmaydi va saytga kiritmaydi.
// Bot tokeni faqat shu serverda turadi, brauzerga hech qachon berilmaydi.
// =====================================================================
import { createClient } from 'npm:@supabase/supabase-js@2';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

const BOT_TOKEN = Deno.env.get('TELEGRAM_BOT_TOKEN') ?? '';
const SITE_URL = (Deno.env.get('SITE_URL') ?? '').replace(/\/$/, '');
const MAX_AGE_SEC = 86400;

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function cors(origin: string | null): Record<string, string> {
  // Faqat o'z saytimizdan (SITE_URL); sozlanmagan bo'lsa — so'rov kelgan manzil
  const allow = SITE_URL && origin !== SITE_URL ? SITE_URL : (origin ?? '*');
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
}

function json(body: unknown, status: number, origin: string | null) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...cors(origin) } });
}

type TgUser = { id: number | string; first_name?: string; last_name?: string; username?: string; photo_url?: string; auth_date: number | string; hash: string };

/** Telegram rasmiy tekshiruvi: secret = SHA256(bot_token), hash = HMAC_SHA256(secret, "kalit=qiymat" qatorlari) */
function validTelegram(u: TgUser): boolean {
  if (!u || typeof u.hash !== 'string' || !/^[0-9a-f]{64}$/.test(u.hash)) return false;
  const pairs = Object.entries(u)
    .filter(([k, v]) => k !== 'hash' && v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${k}=${v}`)
    .sort();
  const secret = createHash('sha256').update(BOT_TOKEN).digest();
  const calc = createHmac('sha256', secret).update(pairs.join('\n')).digest();
  const given = Buffer.from(u.hash, 'hex');
  return given.length === calc.length && timingSafeEqual(given, calc);
}

Deno.serve(async (req) => {
  const origin = req.headers.get('origin');
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(origin) });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405, origin);
  if (!BOT_TOKEN) return json({ error: 'Telegram kirish hali sozlanmagan' }, 503, origin);

  let u: TgUser;
  try {
    const body = await req.json();
    if (body?.mode !== 'link' || !body.user) return json({ error: 'Faqat Telegramni ulash (saytga kirish — email va parol bilan)' }, 400, origin);
    u = body.user as TgUser;
  } catch { return json({ error: 'Noto‘g‘ri so‘rov' }, 400, origin); }

  if (!validTelegram(u)) return json({ error: 'Telegram ma’lumoti tasdiqlanmadi' }, 401, origin);
  const age = Math.floor(Date.now() / 1000) - Number(u.auth_date);
  if (!Number.isFinite(age) || age < -60 || age > MAX_AGE_SEC) return json({ error: 'Kirish muddati o‘tgan, qaytadan urinib ko‘ring' }, 401, origin);

  const tgId = String(u.id);
  if (!/^[0-9]{1,20}$/.test(tgId)) return json({ error: 'Noto‘g‘ri Telegram id' }, 400, origin);

  {
    const jwt = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: who } = jwt ? await admin.auth.getUser(jwt) : { data: { user: null } };
    const uid = who?.user?.id;
    if (!uid) return json({ error: 'Avval hisobingizga kiring' }, 401, origin);
    const { data: other } = await admin.from('profiles').select('id').eq('telegram_id', tgId).maybeSingle();
    if (other && other.id !== uid) return json({ error: 'Bu Telegram boshqa YETKAZ hisobiga ulangan' }, 409, origin);
    const { error: uErr } = await admin.from('profiles').update({ telegram_id: tgId }).eq('id', uid);
    if (uErr) return json({ error: 'Saqlab bo‘lmadi' }, 500, origin);
    // Sinov xabari: bot yoza olishini tekshiradi (foydalanuvchi "botga yozishga ruxsat" bergan bo'lsa ketadi)
    let sent = false;
    try {
      const r = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: tgId, text: '✅ YETKAZ ulandi. Obuna tugashidan 1 kun oldin shu yerga eslatma keladi.' }),
      });
      sent = r.ok;
    } catch { /* */ }
    return json({ ok: true, sent }, 200, origin);
  }

});

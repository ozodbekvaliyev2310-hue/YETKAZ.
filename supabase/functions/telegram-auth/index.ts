// =====================================================================
// YETKAZ — "Telegram orqali kirish" uchun Supabase Edge Function
// Deploy:  supabase functions deploy telegram-auth --no-verify-jwt
// Secret:  supabase secrets set TELEGRAM_BOT_TOKEN=<@BotFather bergan token> SITE_URL=https://yetkaz.uz
// Ishlash tartibi:
//   1) Brauzer Telegram oynasidan foydalanuvchi ma'lumotini (id, ism, hash) oladi va shu yerga yuboradi.
//   2) Bu funksiya hash'ni bot tokeni bilan tekshiradi (soxta ma'lumot o'tmaydi), 24 soatdan eski bo'lsa rad etadi.
//   3) Telegram id bo'yicha foydalanuvchini topadi yoki yaratadi va bir martalik kirish kodini (token_hash) qaytaradi.
//   4) Brauzer supabase.auth.verifyOtp({ type: 'magiclink', token_hash }) bilan sessiya ochadi.
// "Telegramni ulash" (mode: 'link'): email bilan kirgan kafe egasi/xodim o'z hisobiga Telegramni bog'laydi —
//   obuna eslatmalari shu Telegramga keladi. Kim ekanligi so'rovdagi sessiya tokenidan aniqlanadi.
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
  let linkMode = false;
  try {
    const body = await req.json();
    if (body && body.mode === 'link' && body.user) { linkMode = true; u = body.user as TgUser; } else u = body as TgUser;
  } catch { return json({ error: 'Noto‘g‘ri so‘rov' }, 400, origin); }

  if (!validTelegram(u)) return json({ error: 'Telegram ma’lumoti tasdiqlanmadi' }, 401, origin);
  const age = Math.floor(Date.now() / 1000) - Number(u.auth_date);
  if (!Number.isFinite(age) || age < -60 || age > MAX_AGE_SEC) return json({ error: 'Kirish muddati o‘tgan, qaytadan urinib ko‘ring' }, 401, origin);

  const tgId = String(u.id);
  if (!/^[0-9]{1,20}$/.test(tgId)) return json({ error: 'Noto‘g‘ri Telegram id' }, 400, origin);

  if (linkMode) {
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

  const fullName = [u.first_name, u.last_name].filter(Boolean).join(' ').trim().slice(0, 80) || (u.username ? '@' + u.username : 'Telegram foydalanuvchi');
  const photo = typeof u.photo_url === 'string' && u.photo_url.startsWith('https://') ? u.photo_url : null;
  // Telegram email bermaydi — ichki, foydalanuvchiga ko'rinmaydigan manzil
  const email = `tg${tgId}@telegram.yetkaz.app`;

  // 1) Mavjud foydalanuvchi (telegram_id bo'yicha)
  const { data: prof, error: pErr } = await admin.from('profiles').select('id, email, full_name, avatar_url').eq('telegram_id', tgId).maybeSingle();
  if (pErr) return json({ error: 'Server xatosi' }, 500, origin);

  let loginEmail = prof?.email || email;
  if (!prof) {
    // 2) Yangi foydalanuvchi — profil handle_new_user trigger orqali avtomatik yaratiladi
    const { error: cErr } = await admin.auth.admin.createUser({
      email, email_confirm: true,
      user_metadata: { full_name: fullName, avatar_url: photo, telegram_id: tgId },
    });
    // Parallel ikkinchi bosishda foydalanuvchi allaqachon yaratilgan bo'lishi mumkin — davom etamiz
    if (cErr && !/already|registered|exists/i.test(cErr.message)) return json({ error: 'Hisob yaratilmadi' }, 500, origin);
    loginEmail = email;
  } else if ((!prof.full_name || !prof.avatar_url) && (fullName || photo)) {
    await admin.from('profiles').update({ full_name: prof.full_name || fullName, avatar_url: prof.avatar_url || photo }).eq('id', prof.id);
  }

  // 3) Bir martalik kirish kodi (email yuborilmaydi — kod faqat shu javobda)
  const { data: link, error: lErr } = await admin.auth.admin.generateLink({ type: 'magiclink', email: loginEmail });
  const token_hash = link?.properties?.hashed_token;
  if (lErr || !token_hash) return json({ error: 'Sessiya ochilmadi' }, 500, origin);

  return json({ token_hash }, 200, origin);
});

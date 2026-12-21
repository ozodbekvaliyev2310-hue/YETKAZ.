import { createClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';

export const supabaseConfigured = Boolean(url && anon);

// Build vaqtida kalit bo'lmasa ham sahifalar yig'ilsin — haqiqiy so'rovlar faqat brauzerda bo'ladi.
// Server javob bermasa sahifa cheksiz "yuklanmoqda"da qolmasin: oddiy so'rov 15 s, rasm/hujjat yuklash 90 s kutiladi.
function fetchWithTimeout(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const ms = href.includes('/storage/v1/') ? 90_000 : 15_000;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new DOMException('timeout', 'TimeoutError')), ms);
  const outer = init?.signal;
  if (outer) {
    if (outer.aborted) ctrl.abort(outer.reason);
    else outer.addEventListener('abort', () => ctrl.abort(outer.reason), { once: true });
  }
  return fetch(input, { ...init, signal: ctrl.signal }).finally(() => clearTimeout(timer));
}

export const supabase = createClient(url || 'https://placeholder.supabase.co', anon || 'placeholder-key', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  global: { fetch: fetchWithTimeout },
});

/** Supabase xatosidan foydalanuvchiga tushunarli matn chiqarish */
export function errText(e: unknown): string {
  if (!e) return 'Noma’lum xato';
  if (typeof e === 'string') return e;
  const m = (e as { message?: string }).message || '';
  if (m.includes('Invalid login credentials')) return 'Email yoki parol noto‘g‘ri';
  if (m.includes('User already registered')) return 'Bu email bilan allaqachon ro‘yxatdan o‘tilgan';
  if (m.includes('Email not confirmed')) return 'Emailingizga kelgan havola orqali tasdiqlang';
  if (m.includes('Password should be')) return 'Parol kamida 6 ta belgidan iborat bo‘lsin';
  if (m.includes('Failed to fetch') || m.includes('NetworkError') || m.includes('Load failed')) return 'Internet aloqasi yo‘q yoki server javob bermadi';
  if (m.includes('timeout') || m.includes('aborted') || m.includes('AbortError') || m.includes('TimeoutError')) return 'Server javob bermadi. Internetni tekshirib, qayta urinib ko‘ring';
  if (m.includes('row-level security') || m.includes('permission denied')) return 'Bu amalga ruxsat yo‘q';
  return m || 'Xato yuz berdi';
}

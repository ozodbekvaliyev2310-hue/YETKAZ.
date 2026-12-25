import { supabase } from './supabase';

/**
 * Parol bilan kirish — hamma oynada bitta qoida.
 * - telefon klaviaturasi parol chetiga qo'shib yuborgan bo'sh joy kirishga xalaqit bermaydi;
 * - hozirgina o'tmagan o'sha parol qayta yuborilmaydi (server ketma-ket urinishni cheklab qo'yadi va to'g'ri parol ham o'tmay qoladi).
 */
const failed = new Map<string, Set<string>>();
const SAME = 'Bu parol hozirgina o‘tmadi. “Ko‘rsatish”ni bosib tekshiring yoki boshqasini yozing';

export const isWrong = (e: unknown) => /invalid login/i.test((e as { message?: string } | null)?.message || '');
export const triesOf = (email: string) => failed.get(email)?.size || 0;

export async function signInPass(email: string, password: string) {
  const seen = failed.get(email);
  if (seen?.has(password)) return { data: { session: null, user: null }, error: { message: 'Invalid login credentials' }, note: SAME };
  let r = await supabase.auth.signInWithPassword({ email, password });
  if (isWrong(r.error) && password.trim() && password !== password.trim()) r = await supabase.auth.signInWithPassword({ email, password: password.trim() });
  if (isWrong(r.error)) failed.set(email, new Set([...(seen || []), password]));
  else if (!r.error) failed.delete(email);
  return { data: r.data, error: r.error, note: '' };
}

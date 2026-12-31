/** Telegram ichida ochilgan sahifa kimniki: Telegram imzosi bot kaliti bilan tekshiriladi (rasmiy qoida). Yolg'on yoki eskirgan bo'lsa null */
import { createHmac, timingSafeEqual } from 'node:crypto';
export type TgUser = { id: number; first_name?: string; last_name?: string };
export function whoIs(initData: string, token: string, maxAge = 3600): TgUser | null {
  if (!initData || !token || initData.length > 4096) return null;
  const p = new URLSearchParams(initData), hash = p.get('hash') || '';
  if (!/^[0-9a-f]{64}$/.test(hash)) return null;
  p.delete('hash');
  const text = [...p.entries()].map(([k, v]) => `${k}=${v}`).sort().join('\n');
  const mine = createHmac('sha256', createHmac('sha256', 'WebAppData').update(token).digest()).update(text).digest();
  if (!timingSafeEqual(mine, new Uint8Array(hash.match(/../g)!.map((x) => parseInt(x, 16))))) return null;
  const age = Date.now() / 1000 - Number(p.get('auth_date'));
  if (!(age > -300 && age < maxAge)) return null;
  try { const u = JSON.parse(p.get('user') || 'null'); return Number.isSafeInteger(u?.id) && u.id > 0 ? u : null; } catch { return null; }
}

import { nowMs } from './clock';
import type { Order } from './types';

/** Zakaz shu holatda qancha tursa "unutilgan" (daqiqa). Bazadagi stuck_minutes() bilan bir xil bo'lsin (038) */
function stuckAfter(o: Order): number | null {
  switch (o.status) {
    case 'TASDIQLANDI': return 10;
    case 'TAYYORLANMOQDA': return (o.prep_minutes ?? 30) + 10;
    case 'TAYYOR': return o.pickup ? 60 : o.courier_id ? 20 : 15;
    case 'ON_THE_WAY': return 60;
    default: return null;
  }
}
/** Necha daqiqadan beri joyida turibdi; vaqti o'tmagan bo'lsa 0 */
export function stuckMinutes(o: Order): number {
  const lim = stuckAfter(o);
  if (lim === null || !o.status_at) return 0;
  const m = Math.floor((nowMs() - new Date(o.status_at).getTime()) / 60000);
  return m >= lim ? m : 0;
}
/** Mijozga ko'rinadigan muddat matni */
export const spentParts = (m: number): [number, 'soat' | 'daqiqa'] => (m >= 120 ? [Math.floor(m / 60), 'soat'] : [m, 'daqiqa']);

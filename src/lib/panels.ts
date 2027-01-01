import type { Profile, Store } from './types';

/** Har do'konda 3 xil ish (081): Egasi, Sotuvchi, Kuryer. Umumiy parol yo'q: har bir odam o'z telefoni va paroli bilan kiradi */
export type PanelKey = 'pro' | 'sotuvchi' | 'kuryer';
export const PANELS: { key: PanelKey; title: string; text: string; icon: string }[] = [
  { key: 'pro', title: 'Egasi', text: 'Do‘kon ma’lumoti va tushum', icon: 'shield-check' },
  { key: 'sotuvchi', title: 'Sotuvchi', text: 'Mahsulot joylaydi', icon: 'building-store' },
  { key: 'kuryer', title: 'Kuryer', text: 'Zakazni qabul qiladi, yetkazadi', icon: 'motorbike' },
];
export const panelInfo = (k: PanelKey) => PANELS.find((p) => p.key === k) as (typeof PANELS)[number];
export const isPanel = (k: string | null): k is PanelKey => PANELS.some((p) => p.key === k);

/** Shu odam bu do'konning qaysi panelida turibdi */
export function panelHere(p: Profile | null | undefined, store: Pick<Store, 'id'> & { owner_id?: string }): PanelKey | null {
  if (!p) return null;
  if (store.owner_id ? store.owner_id === p.id : p.role === 'seller' && p.store_id === store.id) return 'pro';
  if (p.store_id !== store.id) return null;
  return p.role === 'courier' ? 'kuryer' : p.role === 'manager' ? 'sotuvchi' : null;
}

/** Oxirgi kirilgan do'kon paneli: kirish sahifasida bir bosishda qaytish uchun. Parol saqlanmaydi */
const LAST = 'yetkaz_panel_v1';
export interface LastPanel { slug: string; name: string; panel: PanelKey }
export const lastPanel = {
  get(): LastPanel | null { try { const v = JSON.parse(localStorage.getItem(LAST) || 'null'); return v?.slug && isPanel(v.panel) ? v : null; } catch { return null; } },
  set(v: LastPanel) { try { localStorage.setItem(LAST, JSON.stringify(v)); } catch { /* */ } },
};
export const doorPath = (slug: string, k?: PanelKey) => '/store/?slug=' + encodeURIComponent(slug) + '&panel=' + (k || '1');

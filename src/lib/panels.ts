import type { Profile, Store } from './types';

/** Har do'konda 3 ta panel (062): Egasi — do'kon ma'lumoti va tushum; Sotuvchi — mahsulot joylaydi; Kuryer — zakazni qabul qiladi va yetkazadi (067).
 *  'admin' — eski Admin paroli: yangi do'konda yo'q, bor do'konda Egasi paneliga (pulsiz) kiraveradi */
export type PanelKey = 'pro' | 'admin' | 'sotuvchi' | 'kuryer';
export const PANELS: { key: PanelKey; title: string; text: string; icon: string }[] = [
  { key: 'pro', title: 'Egasi', text: 'Do‘kon ma’lumoti va tushum', icon: 'shield-check' },
  { key: 'sotuvchi', title: 'Sotuvchi', text: 'Mahsulot joylaydi', icon: 'building-store' },
  { key: 'kuryer', title: 'Kuryer', text: 'Zakazni qabul qiladi, yetkazadi', icon: 'motorbike' },
  { key: 'admin', title: 'Admin', text: 'Eski Admin paroli: puldan boshqa hammasi', icon: 'shield-check' },
];
/** Eshikda ko'rinadiganlari */
export const DOORS = PANELS.filter((p) => p.key !== 'admin');
export const panelInfo = (k: PanelKey) => PANELS.find((p) => p.key === k) as (typeof PANELS)[number];
export const isPanel = (k: string | null): k is PanelKey => PANELS.some((p) => p.key === k);

/** Kirish nomi: baza (panel_email) bilan bir xil bo'lishi shart */
export const panelEmail = (storeId: string, k: Exclude<PanelKey, 'pro'>) => k + '.' + storeId + '@panel.yetkaz.invalid';

/** Shu odam bu do'konning qaysi panelida turibdi */
export function panelHere(p: Profile | null | undefined, store: Pick<Store, 'id'> & { owner_id?: string }): PanelKey | null {
  if (!p) return null;
  if (store.owner_id ? store.owner_id === p.id : p.role === 'seller' && p.store_id === store.id) return 'pro';
  if (p.store_id !== store.id) return null;
  if (p.panel) return p.panel;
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

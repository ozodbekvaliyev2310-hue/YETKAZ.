/** 086: saytga birinchi kirgan odamga yo'l ko'rsatish holati (faqat shu telefonda) */
export type Kim = 'mijoz' | 'dokon' | 'kuryer';
const KIM = 'yetkaz_kim_v1', YOL = 'yetkaz_yol3_mijoz', EV = 'yetkaz-yol';
const get = (k: string) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } };
const put = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* xotira yopiq */ } window.dispatchEvent(new Event(EV)); };
export const kim = { get: () => get(KIM) as Kim | '', set: (k: Kim) => put(KIM, k) };
/** '' — hali boshlanmagan, 'on' — ko'rsatilyapti, 'off' — tugagan yoki yopilgan */
export const yol = { get: () => get(YOL) as '' | 'on' | 'off', set: (v: 'on' | 'off') => put(YOL, v), event: EV };

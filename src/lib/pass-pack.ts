/**
 * Yangi do'konning parollari (egasi tanlagan, 29-dekabr): sayt yaratadi va bir marta ko'rsatadi.
 * Bazada faqat shifrlangan holda turadi. Ochiq matni egasi "Saqlab oldim" deguncha faqat shu telefonda saqlanadi:
 * internet uzilsa yoki sahifa yopilib qolsa ham parollar yo'qolmasin.
 */
const KEY = 'yetkaz_parollar_v1';
export const PASS_EVENT = 'yetkaz:parollar';
export interface PassPack { uid: string; name: string; phone: string; /** null: egasi o'zi qo'ygan paroli bilan kiradi */ pro: string | null; /** 062 gacha yuborilgan arizalarda bor */ admin?: string; sotuvchi: string; kuryer: string; /** baza qabul qildi */ ready: boolean }
const tell = () => { try { window.dispatchEvent(new Event(PASS_EVENT)); } catch { /* */ } };
export const passPack = {
  get(uid?: string | null): PassPack | null { try { const v = JSON.parse(localStorage.getItem(KEY) || 'null') as PassPack | null; return v?.sotuvchi && uid && v.uid === uid ? v : null; } catch { return null; } },
  set(v: PassPack) { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* xotira yopiq */ } tell(); },
  clear() { try { localStorage.removeItem(KEY); } catch { /* */ } tell(); },
};

const LET = 'abcdefghjkmnpqrstuvwxyz', NUM = '23456789', ALL = LET + NUM; // o'xshash belgilar (l, 1, i, o, 0) yo'q
/** 10 belgi, telefonda yozish oson: faqat kichik harf va raqam. Tasodifiyligini brauzerning xavfsiz generatori beradi */
export function makePassword(): string {
  for (;;) {
    let s = '';
    while (s.length < 10) for (const b of crypto.getRandomValues(new Uint8Array(16))) if (b < 248 && s.length < 10) s += ALL[b % ALL.length]; // 248 = 31 × 8: hamma belgi teng ehtimolli
    if (/[a-z]/.test(s) && /\d/.test(s)) return s;
  }
}

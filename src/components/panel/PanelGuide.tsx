'use client';

import type { Role } from '@/lib/types';
import { TIcon } from '../Icons';

type Row = { key: string; label: string; icon: string; text: string };
const SELLER: Row[] = [
  { key: 'orders', label: 'Buyurtmalar', icon: 'receipt', text: 'Yangi buyurtmani qabul qilasiz, tayyor bo‘lsa belgilaysiz, chek chiqarasiz.' },
  { key: 'products', label: 'Mahsulotlar', icon: 'package', text: 'Taom, narx, rasm, porsiya va qo‘shimchalarni yozasiz, tugasa “Tugadi” deysiz.' },
  { key: 'staff', label: 'Jamoa', icon: 'users', text: 'Kuryer arizalarini ko‘rib o‘zingiz tanlaysiz, taklif kodi berasiz, jamoadan olasiz.' },
  { key: 'panels', label: 'Parollar', icon: 'lock', text: 'Admin (o‘zingizniki), sotuvchi va kuryer parolini almashtirasiz.' },
  { key: 'promos', label: 'Promokodlar', icon: 'discount', text: 'Chegirma kodi yaratasiz: foiz, muddat, necha marta ishlashi.' },
  { key: 'store', label: 'Do‘kon sozlamalari', icon: 'settings', text: 'Ish vaqti, yetkazish narxi, do‘kon telefoni, manzil va suratlar.' },
  { key: 'customers', label: 'Mijozlar', icon: 'address-book', text: 'Kim, necha marta va qanchaga buyurtma qilgani, izohlar va qora ro‘yxat.' },
  { key: 'stats', label: 'Tushum', icon: 'chart-bar', text: 'Oxirgi 7 kun tushumi, har kun alohida va jami. Karta raqamingiz ham shu yerda.' },
  { key: 'inventory', label: 'Ombor jurnali', icon: 'list-check', text: 'Mahsulot qachon va qancha kirib-chiqqani.' },
  { key: 'delivery', label: 'Yetkazish', icon: 'motorbike', text: 'Zakazni qabul qilib, o‘zingiz yetkazasiz: mijoz joyi, telefoni va olinadigan pul shu yerda.' },
];
const ADMIN: Row[] = [
  { key: 'apps', label: 'Arizalar', icon: 'file-text', text: 'Do‘kon va kuryer arizasini ko‘rib, tasdiqlaysiz yoki rad etasiz.' },
  { key: 'stats', label: 'Moliyaviy tahlil', icon: 'chart-bar', text: 'Hamma do‘konlar savdosi, foyda va kam qolgan mahsulotlar.' },
  { key: 'stores', label: 'Do‘konlar', icon: 'building-store', text: 'Tarifni o‘zgartirasiz, muddatini uzaytirasiz, bloklaysiz, QR olasiz.' },
  { key: 'orders', label: 'Buyurtmalar', icon: 'receipt', text: 'Hamma buyurtmani kuzatasiz, bekor qilasiz, qaytarilgan pulni belgilaysiz.' },
  { key: 'blacklist', label: 'Qora ro‘yxat', icon: 'ban', text: 'Soxta buyurtma bergan raqamlar. Xato bloklanganini chiqarasiz.' },
  { key: 'users', label: 'Foydalanuvchilar', icon: 'users', text: 'Kimga qaysi panel ochilishini belgilaysiz.' },
  { key: 'geo', label: 'MFY ro‘yxati', icon: 'map-2', text: 'Mahallalarni qo‘shasiz yoki o‘chirasiz.' },
  { key: 'settings', label: 'Sozlamalar', icon: 'settings', text: 'Tarif narxlari va xizmat haqi.' },
  { key: 'audit', label: 'Audit jurnal', icon: 'list-check', text: 'Kim, qachon, nima qilgani.' },
];
const PRO: Record<string, string> = {
  stores: 'Do‘konlar ro‘yxati, tarifi va muddatini ko‘rasiz.',
  orders: 'Hamma buyurtmalarni ko‘rasiz. O‘zgartirish — Super Adminda.',
};
const COURIER: Row[] = [
  { key: 'free', label: 'Bo‘sh', icon: 'package', text: 'Tayyor buyurtmani o‘zingizga olasiz.' },
  { key: 'mine', label: 'Mening', icon: 'motorbike', text: 'Do‘kondan olganda “Yo‘lda”, topshirganda “Yetkazildi” deysiz. Yo‘l va qo‘ng‘iroq shu yerda.' },
  { key: 'history', label: 'Tarix', icon: 'list-check', text: 'Yetkazgan buyurtmalaringiz.' },
];

/** Panelda nima qilsa bo'lishi: birma-bir, bir qatordan. onPick bo'lsa — bosilganda o'sha bo'lim ochiladi */
export function PanelGuide({ role, keys, view, onPick, title = 'Bu panelda nima qila olasiz' }: { title?: string; role: Role; keys?: string[]; view?: boolean; onPick?: (k: string) => void }) {
  const base = role === 'courier' ? COURIER : role === 'super_admin' || role === 'pro_admin' ? ADMIN : SELLER;
  const rows = base.filter((r) => role === 'courier' || !keys || keys.includes(r.key))
    .map((r) => (view && r.key === 'orders' ? { ...r, text: 'Buyurtmalarni kuzatasiz. Qabul qilish — Sotuvchi panelida.' } : role === 'pro_admin' && PRO[r.key] ? { ...r, text: PRO[r.key] } : role === 'super_admin' && r.key === 'stores' ? { ...r, label: 'Moderatsiya' } : r));
  const pick = role === 'courier' ? undefined : onPick;
  return (
    <section className="pg" aria-label="Panelda nima qila olasiz">
      <h3>{title}</h3>
      <ul>
        {rows.map((r) => {
          const inner = <><span className="pg-ic"><TIcon name={r.icon} size={18} sw={1.9} /></span><span className="pg-txt"><strong>{r.label}</strong><span>{r.text}</span></span>{pick && <TIcon name="chevron-right" size={16} sw={2} />}</>;
          return <li key={r.key}>{pick ? <button type="button" onClick={() => { pick(r.key); window.scrollTo({ top: 0 }); }}>{inner}</button> : <div>{inner}</div>}</li>;
        })}
      </ul>
    </section>
  );
}

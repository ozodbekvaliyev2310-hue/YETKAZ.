'use client';

import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { useApp } from '@/lib/app';
import { tf } from '@/lib/i18n';
import { kim, yol } from '@/lib/yol';
import { TIcon } from './Icons';

/** Qaysi ekranda nimani bosish: [qadam, sarlavha, izoh, ajratib ko'rsatiladigan tugma] */
type Step = [number, string, string, string];
const has = (s: string) => !!document.querySelector(s);
function stepOf(path: string): Step | null {
  if (path === '/') {
    if (has('.area-ask')) return [1, 'Hududingizni tanlang', 'Viloyat va tumaningizni tanlasangiz, do‘konlar chiqadi', '.area-ask'];
    const ok = '.home .sb:not(.sb-off):not(:has(em))'; // shu hududga yetkazadigan ochiq do'kon
    if (!has(ok) && has('.home .sb:not(.sb-off)')) return [1, 'Hududingizni tanlang', 'Viloyat va tumaningizni tanlasangiz, do‘konlar chiqadi', '.loc-pill'];
    return has(ok) ? [1, 'Do‘kon ustiga bosing', 'Ichida mahsulotlari va narxi ko‘rinadi', ok] : null;
  }
  if (path === '/store/') {
    if (has('.float-cart-inner')) return [2, 'Tanlab bo‘ldingizmi? Savatni bosing', 'Yana mahsulot qo‘shsangiz ham bo‘ladi', '.float-cart-inner'];
    const add = '.pc-buy:not([disabled]), .pc-add:not([disabled])';
    return has(add) ? [2, 'Mahsulotni savatga qo‘shing', 'Yoqqan mahsulot yonidagi yashil tugmani bosing', add] : null;
  }
  if (path === '/cart/') {
    const b = '.co-bar-btn:not([disabled])';
    if (has('#co-name')) return [4, 'Ism, raqam va manzilingizni yozing', 'Keyingi safar o‘zi chiqadi', has('.notice.red') ? '' : b];
    if (has('.pay-opt')) return [5, 'Tekshirib, “Buyurtma berish”ni bosing', 'To‘lov usulini ham shu yerda tanlaysiz', b];
    return has('.co-bar') ? [3, 'Savatni tekshiring, “Davom etish”ni bosing', 'Yetkazish joyi va jami summa shu yerda', b] : null;
  }
  return null;
}

/** 086: birinchi marta kirgan mijozga har sahifada navbatdagi qadamni aytadi. Ekranni to'smaydi, yopsa qaytmaydi */
export function Yol() {
  const path = usePathname();
  const { savedOrders, profile, ready } = useApp();
  const [s, setS] = useState<Step | null>(null);
  const off = useCallback(() => { yol.set('off'); setS(null); }, []);
  useEffect(() => {
    const clean = () => document.querySelectorAll('.yol-on').forEach((e) => e.classList.remove('yol-on'));
    const staff = !!profile && profile.role !== 'customer';
    let last = '';
    const run = () => {
      if (!ready || document.hidden) return;
      const now = yol.get();
      // zakaz ketdi: o'rgandi
      if (now === 'on' && path === '/track/') { yol.set('off'); return; }
      const on = !staff && now !== 'off' && (now === 'on' || (!savedOrders.length && (kim.get() === '' || kim.get() === 'mijoz') && path !== '/'));
      const x = on ? stepOf(path) : null;
      if (x && now === '') yol.set('on');
      const key = x ? x.join('|') : '';
      const el = x?.[3] ? [...document.querySelectorAll<HTMLElement>(x[3])].find((e) => e.offsetWidth > 0) : null;
      if (key !== last || (el && !el.classList.contains('yol-on'))) { clean(); el?.classList.add('yol-on'); }
      if (key !== last) { last = key; setS(x); }
    };
    run();
    const t = setInterval(run, 400);
    window.addEventListener(yol.event, run);
    return () => { clearInterval(t); window.removeEventListener(yol.event, run); clean(); setS(null); };
  }, [path, savedOrders.length, profile, ready]);
  if (!s) return null;
  return (
    <div className="yol" role="status">
      <b className="tabular">{tf('{0} / {1}', s[0], 5)}</b>
      <div><strong>{s[1]}</strong><small>{s[2]}</small></div>
      <button type="button" onClick={off} aria-label="Yo‘l ko‘rsatishni yopish"><TIcon name="x" size={18} sw={2.2} /></button>
    </div>
  );
}

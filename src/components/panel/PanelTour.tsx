'use client';

import { useEffect, useState } from 'react';
import { tf } from '@/lib/i18n';

const STEPS: Record<'egasi' | 'sotuvchi' | 'kuryer', [string, string][]> = {
  egasi: [
    ['Buyurtma', 'Yangi zakaz shu yerda chiqadi. “Qabul qilish”ni bosasiz, keyingi tugma o‘zi chiqadi.'],
    ['Menyu', 'Taom qo‘shasiz: rasm, nom va narx yetarli. Taom tugasa “Tugadi”ni bosasiz.'],
    ['Do‘kon', 'Ish vaqti, yetkazish narxi, QR kod va ishchilar paroli shu yerda.'],
  ],
  sotuvchi: [
    ['Buyurtma', 'Yangi zakaz shu yerda chiqadi. “Qabul qilish”ni bosasiz, keyingi tugma o‘zi chiqadi.'],
    ['Menyu', 'Taom tugasa “Tugadi”ni bosasiz, mijoz uni ololmaydi.'],
    ['Yana', '“Ovoz va Telegram”ni oching va zakaz ovozini yoqing.'],
  ],
  kuryer: [
    ['Yangi', 'Tayyor zakaz shu yerda chiqadi. Birinchi bo‘lib “Qabul qilish”ni bosing.'],
    ['Menda', 'Mijoz manzili va telefoni shu yerda. Bergach “Yetkazildi”ni bosasiz.'],
    ['Tarix', 'Nechta yetkazganingiz va do‘konga topshiradigan naqd pulingiz.'],
  ],
};

/** Panelga birinchi kirganda 3 qadam (egasi so'radi, 30-dekabr). Ekranni to'smaydi: shu payt zakaz kelsa ham ishlayveradi */
export function PanelTour({ who }: { who: keyof typeof STEPS }) {
  const key = 'yetkaz_yol_' + who;
  const [n, setN] = useState(-1);
  useEffect(() => { try { if (!localStorage.getItem(key)) setN(0); } catch { /* xotira yopiq: ko'rsatilmaydi */ } }, [key]);
  const step = STEPS[who][n];
  const name = step?.[0];
  // Pastdagi kerakli tugma halqa bilan ajratiladi
  useEffect(() => {
    if (!name) return;
    const i = { Buyurtma: 0, Yangi: 0, Menyu: 1, Menda: 1, Tarix: 2 }[name] ?? -1;
    const all = document.querySelectorAll('.panel-nav .panel-btn');
    const b = i < 0 ? all[all.length - 1] : all[i];
    b?.classList.add('tour-on');
    return () => b?.classList.remove('tour-on');
  }, [name]);
  if (!step) return null;
  const end = () => { try { localStorage.setItem(key, '1'); } catch { /* */ } setN(-1); };
  const last = n === STEPS[who].length - 1;
  return (
    <section className="card tour" aria-label="Panel bilan tanishuv">
      <small className="tabular">{tf('{0} / {1}', n + 1, STEPS[who].length)}</small>
      <strong>{step[0]}</strong>
      <p>{step[1]}</p>
      <div className="tour-b">
        <button type="button" className="btn btn-primary" onClick={() => (last ? end() : setN(n + 1))}>{last ? 'Tushunarli' : 'Keyingi'}</button>
        {!last && <button type="button" className="auth-link soft" onClick={end}>O‘tkazib yuborish</button>}
      </div>
    </section>
  );
}

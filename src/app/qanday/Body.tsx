'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useApp } from '@/lib/app';
import { getLang, tf, tj } from '@/lib/i18n';
import { kim, yol, type Kim } from '@/lib/yol';
import { TIcon } from '@/components/Icons';
import { WHO } from '@/components/WhoAre';

/** Sarlavha, tushuntirish, rasm (public/qanday/<til>/<nom>.webp) */
const STEPS: Record<Kim, [string, string, string][]> = {
  mijoz: [
    ['Do‘konni tanlang', 'Bosh sahifada hududingizni tanlang, keyin do‘kon ustiga bosing.', 'm1'],
    ['Mahsulotni qo‘shing', 'Mahsulot ostidagi yashil tugmani bosing. Hammasini tanlagach, pastdagi “Savat”ni bosing.', 'm2'],
    ['Savatni tekshiring', 'Sonini “+” va “−” bilan o‘zgartiring, yetkazish joyini tanlang, “Davom etish”ni bosing.', 'm3'],
    ['Ism, raqam va manzil yozing', 'Bir marta yozasiz, keyingi safar o‘zi chiqadi. Ro‘yxatdan o‘tish kerak emas.', 'm4'],
    ['Buyurtma bering', 'Naqd yoki kartaga o‘tkazmani tanlang, “Buyurtma berish”ni bosing. Holati shu telefonda ko‘rinadi. 4 xonali kodni kuryerga faqat mahsulotni olganda ayting.', 'm5'],
  ],
  dokon: [
    ['Tarifni tanlang', 'Tariflar sahifasida narxi va muddati yozilgan. O‘zingizga mosini bosing.', 'd1'],
    ['Arizani to‘ldiring', 'Do‘kon nomi, telefoni, manzili, yetkazish narxi va rasmini yozasiz. Panelga kirish parolini sayt o‘zi yaratadi: saqlab oling.', 'd2'],
    ['Tasdiqlashni kuting', 'Tarif pullik bo‘lsa, chek rasmini yuborasiz. Ish vaqtida 1 soat ichida tasdiqlanadi.', 'd3'],
    ['Mahsulot joylang', '“Mahsulot” bo‘limida rasm, nom va narxni yozasiz.', 'd4'],
    ['Kuryer va sotuvchi qo‘shing', '“Do‘kon” → “Jamoa”da ismi va raqamini yozasiz. Kuryer zakaz xabarini yoqmaguncha mijoz zakaz bera olmaydi.', 'd5'],
    ['QR kod va havolani qo‘ying', 'QR kodni eshik, kassa va stollarga, havolani Instagram va Telegramga qo‘ying. Zakaz kelsa telefon jiringlaydi.', 'd6'],
  ],
  kuryer: [
    ['Ariza yuboring', 'Saytning pastidagi “Kuryer bo‘lib ishlash”ni bosing, do‘konni tanlab, ismingiz va raqamingizni yozing.', 'k1'],
    ['Panelga kiring', 'Do‘kon sizni qabul qilgach, shu oynada hisob ochasiz. Keyin pastdagi “Do‘kon uchun”ni bosib, raqam va parolingiz bilan kirasiz.', 'k2'],
    ['Zakazni qabul qiling', 'Birinchi bosgan kuryer oladi. Yangi mijoz bo‘lsa, avval unga qo‘ng‘iroq qiling. Qo‘lingizda ko‘pi bilan 3 ta zakaz bo‘ladi.', 'k3'],
    ['Do‘konga boring', 'Mahsulot tayyor bo‘lishiga 5 daqiqa qolganda “Yo‘lga chiqdim”ni, olganda “Oldim — yo‘ldaman”ni bosing.', 'k4'],
    ['Kod bilan topshiring', '“Yetkazildi”ni bosib, mijoz aytgan 4 xonali kodni yozing. Naqd bo‘lsa, pulini oling.', 'k5'],
  ],
};

export function Body() {
  const { setCourierOpen } = useApp();
  const router = useRouter();
  const [who, setWho] = useState<Kim | null>(null);
  useEffect(() => {
    const read = () => { const k = new URLSearchParams(window.location.search).get('kim'); setWho(k === 'dokon' || k === 'kuryer' ? k : 'mijoz'); };
    read(); window.addEventListener('popstate', read);
    return () => window.removeEventListener('popstate', read);
  }, []);
  if (!who) return <div className="col g-4 help"><h1>Qanday ishlaydi</h1></div>;
  const pick = (k: Kim) => { setWho(k); window.history.replaceState(window.history.state, '', '/qanday/?kim=' + k); };
  const start = () => {
    kim.set(who);
    if (who === 'mijoz') { yol.set('on'); router.push('/'); } else if (who === 'dokon') router.push('/pricing/'); else setCourierOpen(true);
  };
  const til = getLang() === 'ru' ? 'ru' : getLang() === 'kir' ? 'kir' : 'uz';
  const go = who === 'mijoz' ? 'Zakaz berishni boshlash' : who === 'dokon' ? 'Do‘kon ochishni boshlash' : 'Ariza yuborish';
  return (
    <div className="col g-4 help qn">
      <h1>Qanday ishlaydi</h1>
      <div className="qn-tabs" role="tablist" aria-label="Kimligingiz">
        {WHO.map(([k, ic, t]) => <button key={k} type="button" role="tab" aria-selected={k === who} className={k === who ? 'on' : ''} onClick={() => pick(k)}><TIcon name={ic} size={20} sw={2} /><span>{t}</span></button>)}
      </div>
      <button type="button" className="btn btn-primary btn-lg" onClick={start}>{go}</button>
      <ol className="qn-list">
        {STEPS[who].map(([t, d, img], i) => (
          <li key={img} className="card">
            <div><b className="tabular">{i + 1}</b><div><strong>{t}</strong><p>{d}</p></div></div>
            <img src={`/qanday/${til}/${img}.webp`} width={585} height={720} loading={i ? 'lazy' : 'eager'} alt={tf('{0}-qadam: {1}', i + 1, t)} />
          </li>
        ))}
      </ol>
      <button type="button" className="btn btn-primary btn-lg" onClick={start}>{go}</button>
      <p className="hint" style={{ textAlign: 'center' }}>{tj('Tushunmagan joyingiz bo‘lsa, {0}', <Link className="warn-link" href="/yordam/">bizga yozing</Link>)}</p>
    </div>
  );
}

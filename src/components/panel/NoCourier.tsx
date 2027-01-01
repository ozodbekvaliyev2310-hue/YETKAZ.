'use client';

import type { Store } from '@/lib/types';

/** 074: kuryerga xabar bormaguncha do'kon yetkazishga zakaz olmaydi. Egasi va sotuvchi buni birinchi ekranda ko'radi */
export function NoCourier({ store, boss, onGo }: { store: Store; boss: boolean; onGo: (section: string) => void }) {
  if (store.status !== 'APPROVED' || store.courier_ready !== false) return null;
  const title = store.pickup_enabled ? 'Yetkazishga zakaz olinmayapti' : 'Do‘kon zakaz olmayapti';
  if (store.courier_rest) return (
    <section className="card al-box warn nk" role="alert">
      <div className="al-head"><strong>{title}</strong><span>Kuryer dam olyapti. U “Ishdaman”ni bossa, do‘kon o‘zi ochiladi.</span></div>
      <p className="hint">{boss ? 'Kuryerga qo‘ng‘iroq qiling. O‘zingiz yetkazsangiz, pastdagi tugmani bosing.' : 'Kuryerga yoki do‘kon egasiga ayting.'}</p>
      {boss && <button type="button" className="btn btn-outline" onClick={() => onGo('delivery')}>O‘zim yetkazaman</button>}
    </section>
  );
  return (
    <section className="card al-box warn nk" role="alert">
      <div className="al-head"><strong>{title}</strong><span>Kuryer ulanmagan: zakaz tushsa, unga xabar bormaydi. Ulansa, do‘kon o‘zi ochiladi.</span></div>
      {boss ? <>
        <ol>
          <li>“Jamoa”da kuryerga hisob oching va parolini yuboring.</li>
          <li>U o‘z raqami bilan kirib, “Telegramni ulash”ni bosadi.</li>
        </ol>
        <button type="button" className="btn btn-primary" onClick={() => onGo('staff')}>Kuryer qo‘shish</button>
        <button type="button" className="btn btn-outline" onClick={() => onGo('delivery')}>O‘zim yetkazaman</button>
      </> : <p className="hint">Do‘kon egasiga ayting: kuryerni u qo‘shadi.</p>}
    </section>
  );
}

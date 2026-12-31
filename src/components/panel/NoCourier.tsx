'use client';

import { tf, tj } from '@/lib/i18n';
import { siteUrl } from '@/lib/format';
import { doorPath } from '@/lib/panels';
import type { Store } from '@/lib/types';
import { TIcon } from '../Icons';

/** 074: kuryerga xabar bormaguncha do'kon yetkazishga zakaz olmaydi. Egasi va sotuvchi buni birinchi ekranda ko'radi */
export function NoCourier({ store, boss }: { store: Store; boss: boolean }) {
  if (store.status !== 'APPROVED' || store.courier_ready !== false) return null;
  if (store.courier_rest) return (
    <section className="card al-box warn nk" role="alert">
      <div className="al-head"><strong>{store.pickup_enabled ? 'Yetkazishga zakaz olinmayapti' : 'Do‘kon zakaz olmayapti'}</strong><span>Kuryer dam olyapti. U “Ishdaman”ni bossa, do‘kon o‘zi ochiladi.</span></div>
      <p className="hint">{boss ? 'Kuryerga qo‘ng‘iroq qiling. O‘zingiz yetkazsangiz, kuryer paneliga kirib “Ishdaman”ni bosing.' : 'Kuryerga yoki do‘kon egasiga ayting.'}</p>
    </section>
  );
  const link = siteUrl() + doorPath(store.slug, 'kuryer');
  return (
    <section className="card al-box warn nk" role="alert">
      <div className="al-head"><strong>{store.pickup_enabled ? 'Yetkazishga zakaz olinmayapti' : 'Do‘kon zakaz olmayapti'}</strong><span>Kuryer ulanmagan: zakaz tushsa, unga xabar bormaydi. Ulansa, do‘kon o‘zi ochiladi.</span></div>
      <ol>
        <li>{tj('{0} Kuryerga panel havolasini yuboring.', <b data-raw="">1.</b>)}</li>
        <li>{tj('{0} U parolini yozib kiradi va “Telegramni ulash”ni bosadi.', <b data-raw="">2.</b>)}</li>
      </ol>
      {boss ? <a className="btn btn-telegram" target="_blank" rel="noopener noreferrer" href={'https://t.me/share/url?url=' + encodeURIComponent(link) + '&text=' + encodeURIComponent(tf('«{0}»: kuryer paneli. Havolani oching, parolni yozing va “Telegramni ulash”ni bosing.', store.name))}><TIcon name="brand-telegram" size={20} sw={1.9} />Kuryerga havola yuborish</a>
        : <p className="hint">Do‘kon egasiga ayting: kuryerni u ulaydi.</p>}
      {boss && <p className="hint">O‘zingiz yetkazasizmi? Kuryer paroli bilan o‘zingiz kirib, Telegramingizni ulang.</p>}
    </section>
  );
}

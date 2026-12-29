'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { supabase } from '@/lib/supabase';
import { doorPath } from '@/lib/panels';
import type { Store } from '@/lib/types';
import { QrModal, QR_TAKEN, qrTaken } from '../Catalog';
import { TIcon } from '../Icons';

/**
 * Do'kon ochilgandagi birinchi 3 qadam: taom, yetkazish narxi, QR. Bajarilgani belgilanadi, uchalasi tugagach karta qayta chiqmaydi.
 * admin — Admin panelida (sozlama shu yerda ochiladi); aks holda PRO panelda: kerakli panelning eshigi ochiladi.
 */
export function FirstSteps({ store, admin, onSettings }: { store: Store; admin?: boolean; onSettings?: () => void }) {
  const [menu, setMenu] = useState<boolean | null>(null);
  const [took, setTook] = useState(false);
  const [qr, setQr] = useState(false);
  useEffect(() => {
    let on = true;
    const f = () => { if (document.hidden) return; setTook(qrTaken(store.slug)); supabase.from('products').select('id').eq('store_id', store.id).limit(1).then(({ data, error }) => { if (on && !error) setMenu(!!data?.length); }); };
    f(); document.addEventListener('visibilitychange', f); window.addEventListener(QR_TAKEN, f);
    return () => { on = false; document.removeEventListener('visibilitychange', f); window.removeEventListener(QR_TAKEN, f); };
  }, [store.id, store.slug]);
  if (menu === null) return null; // holati noma'lum: yolg'on “bajarilmagan” chiqmasin
  const price = store.delivery_fee !== null || (store.delivery_areas || []).some((a) => a.fee !== null && a.fee !== undefined);
  const code = took || !!store.qr_done?.length;
  if (menu && price && code) return qr ? <QrModal kit duty={admin} store={store} open onClose={() => setQr(false)} /> : null;
  const seller = doorPath(store.slug, 'sotuvchi'), boss = doorPath(store.slug, 'admin');
  const rows: [boolean, string, string, React.ReactNode][] = [
    [menu, 'Taom qo‘shing', 'Sotuvchi panelida: nomi, narxi va rasmi', <Link key="a" className="btn btn-outline btn-sm" href={seller}>Ochish</Link>],
    [price, 'Yetkazish narxini yozing', 'Admin panelida, Kafe sozlamalari bo‘limida', admin ? <button key="b" type="button" className="btn btn-outline btn-sm" onClick={onSettings}>Ochish</button> : <Link key="b" className="btn btn-outline btn-sm" href={boss}>Ochish</Link>],
    [code, 'QR kodni yuklab oling', 'Eshik, kassa va stollarga qo‘yasiz', <button key="c" type="button" className="btn btn-outline btn-sm" onClick={() => setQr(true)}>Ochish</button>],
  ];
  return (
    <section className="card al-box" id="birinchi-qadam">
      <div className="al-app"><strong>Birinchi 3 qadam</strong><ol>
        {rows.map(([ok, title, text, action], i) => (
          <li key={title} className={ok ? 'ok' : ''}>
            <span className="al-ic">{ok ? <TIcon name="circle-check" size={24} sw={2} /> : <b className="al-n">{i + 1}</b>}</span>
            <div><strong>{title}</strong><span>{ok ? 'Bajarildi' : text}</span></div>
            {!ok && action}
          </li>
        ))}
      </ol></div>
      <QrModal kit duty={admin} store={store} open={qr} onClose={() => setQr(false)} />
    </section>
  );
}

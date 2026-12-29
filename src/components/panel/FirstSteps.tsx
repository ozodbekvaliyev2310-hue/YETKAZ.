'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { tf, tj } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { doorPath } from '@/lib/panels';
import type { Store } from '@/lib/types';
import { QrModal, QR_TAKEN, qrTaken } from '../Catalog';
import { TIcon } from '../Icons';

const DISHES = 5;
const hideKey = (id: string) => 'yetkaz_tayyorlik_yopildi_' + id;

/**
 * Do'kon tayyorligi (egasi tanlagan, 29-dekabr): nima qolganini foizda ko'rsatadi, 100% bo'lsa qayta chiqmaydi.
 * Asosiy 3 tasi (taom, narx, QR) bajarilgach yopib qo'ysa ham bo'ladi.
 * admin — Admin panelida (sozlama shu yerda ochiladi); aks holda PRO panelda: kerakli panelning eshigi ochiladi.
 */
export function FirstSteps({ store, admin, onSettings }: { store: Store; admin?: boolean; onSettings?: () => void }) {
  const [menu, setMenu] = useState<number | null>(null);
  const [sound, setSound] = useState<boolean | null>(null);
  const [took, setTook] = useState(false);
  const [shut, setShut] = useState(true);
  const [qr, setQr] = useState(false);
  useEffect(() => {
    let on = true;
    const f = () => {
      if (document.hidden) return;
      setTook(qrTaken(store.slug));
      try { setShut(localStorage.getItem(hideKey(store.id)) === '1'); } catch { setShut(false); }
      supabase.from('products').select('id').eq('store_id', store.id).limit(DISHES).then(({ data, error }) => { if (on && !error) setMenu((data || []).length); });
      supabase.rpc('store_alerts').then(({ data, error }) => { if (on && !error) setSound(Number((data as { seller: number }).seller) > 0); });
    };
    f(); document.addEventListener('visibilitychange', f); window.addEventListener(QR_TAKEN, f);
    return () => { on = false; document.removeEventListener('visibilitychange', f); window.removeEventListener(QR_TAKEN, f); };
  }, [store.id, store.slug]);
  if (menu === null || sound === null) return null; // holati noma'lum: yolg'on “bajarilmagan” chiqmasin
  const seller = doorPath(store.slug, 'sotuvchi'), boss = doorPath(store.slug, 'admin');
  const go = (href: string) => <Link className="btn btn-outline btn-sm" href={href}>Ochish</Link>;
  const setup = admin ? <button type="button" className="btn btn-outline btn-sm" onClick={onSettings}>Ochish</button> : go(boss);
  const rows: { k: string; ok: boolean; title: string; text: React.ReactNode; action: React.ReactNode }[] = [
    { k: 'taom', ok: menu >= DISHES, title: tf('Kamida {0} ta taom qo‘shing', DISHES), text: menu ? tj('Hozir {0} ta bor. Sotuvchi panelida qo‘shasiz', menu) : 'Sotuvchi panelida: nomi, narxi va rasmi', action: go(seller) },
    { k: 'narx', ok: store.delivery_fee !== null || (store.delivery_areas || []).some((a) => a.fee !== null && a.fee !== undefined), title: 'Yetkazish narxini yozing', text: 'Admin panelida, Do‘kon sozlamalari bo‘limida', action: setup },
    { k: 'qr', ok: took || !!store.qr_done?.length, title: 'QR kodni yuklab oling', text: 'Eshik, kassa va stollarga qo‘yasiz', action: <button type="button" className="btn btn-outline btn-sm" onClick={() => setQr(true)}>Ochish</button> },
    { k: 'muqova', ok: !!store.banner_url, title: 'Muqova rasmini qo‘ying', text: 'Mijozlar birinchi shuni ko‘radi', action: setup },
    { k: 'logo', ok: !!store.logo_url, title: 'Logo qo‘ying', text: 'Do‘kon sahifangizda nom ustida turadi', action: setup },
    { k: 'ovoz', ok: sound, title: 'Zakaz ovozini ulang', text: 'Sotuvchi panelida “Yoqish”ni bosing', action: go(seller) },
  ];
  const done = rows.filter((r) => r.ok).length, pct = Math.round((done / rows.length) * 100);
  const window_ = <QrModal kit duty={admin} store={store} open={qr} onClose={() => setQr(false)} />;
  if (done === rows.length || shut) return qr ? window_ : null;
  const base = menu > 0 && rows[1].ok && rows[2].ok;
  const hide = () => { try { localStorage.setItem(hideKey(store.id), '1'); } catch { /* */ } setShut(true); };
  return (
    <section className="card al-box" id="birinchi-qadam">
      <div className="fs-head"><strong>{tj('Do‘kon tayyorligi: {0}', <b className="tabular" data-raw="">{pct}%</b>)}</strong>{base && <button type="button" className="auth-link soft" onClick={hide}>Yashirish</button>}</div>
      <div className="fs-bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Do‘kon tayyorligi"><i style={{ width: pct + '%' }} /></div>
      <div className="al-app"><ol>
        {rows.filter((r) => !r.ok).map((r) => (
          <li key={r.k}><div><strong>{r.title}</strong><span>{r.text}</span></div>{r.action}</li>
        ))}
      </ol></div>
      {done > 0 && <p className="fs-done">{rows.filter((r) => r.ok).map((r) => <span key={r.k}><TIcon name="circle-check" size={16} sw={2.2} />{({ taom: 'Taomlar', narx: 'Yetkazish narxi', qr: 'QR kod', muqova: 'Muqova', logo: 'Logo', ovoz: 'Zakaz ovozi' } as Record<string, string>)[r.k]}</span>)}</p>}
      {window_}
    </section>
  );
}

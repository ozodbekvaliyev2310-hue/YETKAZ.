'use client';

import { useState } from 'react';
import { useApp } from '@/lib/app';
import { TIcon } from './Icons';

/** Birinchi marta kirgan mijoz (074): hududini o'zi tanlaydi, keyin faqat o'sha viloyat do'konlari chiqadi. Do'konga kirganda o'zgarmaydi */
export function AreaAsk() {
  const { regions, districts, location, setLocation } = useApp();
  const [r, setR] = useState('');
  const list = districts.filter((d) => d.region_id === r);
  const pick = (id: string) => {
    const d = list.find((x) => String(x.id) === id);
    if (d) setLocation({ ...location, regionId: d.region_id, city: d.name, mfy: '', address: '', landmark: '', lat: d.lat, lng: d.lng, accuracy: null });
  };
  return (
    <section className="card area-ask" aria-label="Hududingiz">
      <div className="area-ask-h"><span><TIcon name="map-pin" size={24} sw={2} /></span><div><strong>Qayerga yetkazamiz?</strong><small>Hududingizdagi do‘konlar chiqadi</small></div></div>
      <div><label className="field-label" htmlFor="aa-region">Viloyat</label>
        <select id="aa-region" className="select" value={r} onChange={(e) => setR(e.target.value)}><option value="">Viloyatni tanlang</option>{regions.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
      <div><label className="field-label" htmlFor="aa-district">Tuman / shahar</label>
        <select id="aa-district" className="select" value="" disabled={!r} onChange={(e) => pick(e.target.value)}><option value="">{r ? 'Tumanni tanlang' : 'Avval viloyatni tanlang'}</option>{list.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></div>
    </section>
  );
}

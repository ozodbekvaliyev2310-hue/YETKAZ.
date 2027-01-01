'use client';

import { tj } from '@/lib/i18n';
import { useEffect, useRef, useState } from 'react';
import { joinHouse, splitHouse, type House } from '@/lib/address';

/** Ko'cha, uy raqami, xonadon va mo'ljal — mijoz ham, do'kon ochayotgan odam ham shu bilan yozadi */
export function HouseFields({ id, address, landmark, onChange, shop = false, free = false }: {
  id: string; address: string; landmark: string; onChange: (v: { address: string; landmark: string }) => void; shop?: boolean;
  /** 087: mo'ljal har doim ixtiyoriy */ free?: boolean;
}) {
  const [h, setH] = useState<House>(() => splitHouse(address));
  const sent = useRef(address);
  // Saqlangan manzil tanlansa yoki tuman almashsa — tashqaridan kelgan qiymat
  useEffect(() => { if (address !== sent.current) { sent.current = address; setH(splitHouse(address)); } }, [address]);
  const put = (p: Partial<House>) => {
    const n = { ...h, ...p };
    setH(n); sent.current = joinHouse(n);
    onChange({ address: sent.current, landmark });
  };
  // "Navoiy 12" deb bitta qatorga yozib yuborsa, raqam o'z katagiga o'tadi
  const tidy = () => {
    if (h.house || h.noHouse) return;
    const s = splitHouse(h.street);
    if (s.house) put({ street: s.street, house: s.house, flat: h.flat || s.flat });
  };
  return (
    <>
      <div>
        <label className="field-label" htmlFor={id + '-addr'}>Ko‘cha nomi</label>
        <input id={id + '-addr'} className="input" value={h.street} maxLength={120} onChange={(e) => put({ street: e.target.value })} onBlur={tidy}
          placeholder="Masalan: Navoiy ko‘chasi" autoComplete="address-line1" />
      </div>
      <div className={'house-row' + (shop ? ' one' : '')}>
        <div>
          <label className="field-label" htmlFor={id + '-house'}>{shop ? 'Bino raqami' : 'Uy raqami'}</label>
          <input id={id + '-house'} className="input" value={h.house} maxLength={10} disabled={h.noHouse} autoComplete="off"
            onChange={(e) => put({ house: e.target.value.replace(/[^0-9A-Za-zА-Яа-я/\- ]/g, '') })} placeholder={h.noHouse ? 'Raqamsiz' : 'Masalan: 12A'} />
        </div>
        {!shop && <div>
          <label className="field-label" htmlFor={id + '-flat'}>{tj('Xonadon {0}', <span className="co-opt">(bo‘lsa)</span>)}</label>
          <input id={id + '-flat'} className="input" value={h.flat} maxLength={5} inputMode="numeric" autoComplete="off"
            onChange={(e) => put({ flat: e.target.value.replace(/[^0-9A-Za-z]/g, '') })} placeholder="Masalan: 24" />
        </div>}
      </div>
      <label className="house-none"><input type="checkbox" checked={h.noHouse} onChange={(e) => put({ noHouse: e.target.checked, house: '' })} />{shop ? 'Binoning raqami yo‘q' : 'Uyimning raqami yo‘q'}</label>
      <div>
        <label className="field-label" htmlFor={id + '-land'}>{tj('Mo‘ljal {0}', h.noHouse && !free ? <span className="co-opt">(shart)</span> : <span className="co-opt">(ixtiyoriy)</span>)}</label>
        <input id={id + '-land'} className="input" value={landmark} maxLength={120} onChange={(e) => onChange({ address: sent.current, landmark: e.target.value })}
          placeholder={shop ? 'Masalan: Dehqon bozori yonida' : free ? 'Masalan: bozor yonida, maktab orqasida' : 'Masalan: 5-maktab orqasida, ko‘k darvoza'} />
      </div>
    </>
  );
}

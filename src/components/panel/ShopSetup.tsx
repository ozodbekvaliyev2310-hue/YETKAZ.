'use client';

import { useState } from 'react';
import { useApp } from '@/lib/app';
import { entryUsed } from '@/lib/format';
import { tf } from '@/lib/i18n';
import { supabase, errText } from '@/lib/supabase';
import type { Store } from '@/lib/types';
import { Modal, ModalHead } from '../ui';

/** Bitta do'konning tarifi (individual narx ham). Mijozga ko'rinishini do'kon egasi o'zi tanlaydi (058) */
export function ShopSetup({ s, onClose, onDone }: { s: Store; onClose: () => void; onDone: () => void }) {
  const { toast, plans } = useApp();
  const [plan, setPlan] = useState(s.plan_id);
  const [price, setPrice] = useState(String(s.custom_price ?? ''));
  const [products, setProducts] = useState(String(s.custom_max_products ?? plans.find((p) => p.is_custom)?.max_products ?? 100));
  const [busy, setBusy] = useState(false);
  const pl = plans.find((p) => p.id === plan);
  const terms = !!pl?.is_custom && (Number(price) !== s.custom_price || Number(products) !== s.custom_max_products);
  const go = async () => {
    if (pl?.is_custom && !price) { toast('Kelishilgan 1 oy narxini kiriting', 'error'); return; }
    if (pl?.is_custom && !(Number(products) >= 1 && Number(products) <= 100000)) { toast('Mahsulot limiti 1 – 100 000', 'error'); return; }
    setBusy(true);
    if (plan !== s.plan_id || terms) {
      const c = pl?.is_custom;
      const { error } = await supabase.rpc('admin_change_plan', { p_store: s.id, p_plan: plan, p_price: c ? Number(price) : null, p_products: c ? Number(products) : null, p_staff: c ? pl.max_staff : null });
      if (error) { setBusy(false); toast(errText(error), 'error'); return; }
    }
    setBusy(false); toast(tf('{0}: saqlandi', s.name)); onDone();
  };
  return (
    <Modal open onClose={onClose}>
      <div className="col g-3">
        <ModalHead title="Tarif" sub={s.name} onClose={onClose} />
        <div><label className="field-label" htmlFor="ss-plan">Tarif</label>
          <select id="ss-plan" className="select" value={plan} onChange={(e) => setPlan(e.target.value)}>
            {plans.map((p) => <option key={p.id} value={p.id} disabled={p.is_trial && entryUsed(s) && s.plan_id !== p.id}>{p.name}</option>)}
          </select></div>
        {pl?.is_custom && <div className="grid-2">
          <div><label className="field-label" htmlFor="ss-price">1 oy narxi (so‘m)</label><input id="ss-price" className="input tabular" inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value.replace(/\D/g, '').slice(0, 9))} placeholder="Masalan: 450000" /></div>
          <div><label className="field-label" htmlFor="ss-prod">Mahsulot limiti</label><input id="ss-prod" className="input tabular" inputMode="numeric" value={products} onChange={(e) => setProducts(e.target.value.replace(/\D/g, '').slice(0, 6))} /></div>
        </div>}
        <button type="button" className="btn btn-primary" disabled={busy} onClick={go}>{busy ? 'Saqlanmoqda...' : 'Saqlash'}</button>
      </div>
    </Modal>
  );
}

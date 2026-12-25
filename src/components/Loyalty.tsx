'use client';

import { useEffect, useState } from 'react';
import { useApp } from '@/lib/app';
import { normalizePhone } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import type { Store } from '@/lib/types';
import { TIcon } from './Icons';

export interface LoyaltyInfo { every: number; pct: number; /** bonusgacha qolgan buyurtma; 0 — hozirgisi bonusli; null — noma'lum */ left: number | null }

/** Bonus holati. Raqamning o'zi bilan so'rab bo'lmaydi: baza faqat shu telefondagi (kaliti bor) buyurtmalarni sanaydi */
export function useLoyalty(store: Pick<Store, 'id' | 'loyalty_every' | 'loyalty_pct'> | null | undefined, phone?: string, again?: unknown): LoyaltyInfo | null {
  const { savedOrders, ready } = useApp();
  const [r, setR] = useState<LoyaltyInfo | null>(null);
  const id = store?.loyalty_every ? store.id : '';
  const ph = phone ? normalizePhone(phone) || '' : '';
  useEffect(() => {
    if (!id || !ready) { setR(null); return; }
    let on = true;
    supabase.rpc('loyalty_status', { p_store: id, p_tokens: savedOrders.slice(0, 60).map((s) => s.token), p_phone: ph || null })
      .then(({ data, error }) => { if (on) setR(error ? null : (data as LoyaltyInfo | null)); });
    return () => { on = false; };
  }, [id, ph, ready, savedOrders, again]);
  return r;
}

export function LoyaltyNote({ info }: { info: LoyaltyInfo | null }) {
  if (!info) return null;
  const { every, pct, left } = info;
  return (
    <div className={'co-ready loy' + (left === 0 ? ' due' : '')} role="note"><TIcon name="star" size={18} sw={2} />
      <span>
        <strong>{left === null ? `Har ${every}-buyurtmaga ${pct}% bonus` : left === 0 ? `Navbatdagi buyurtmangizga ${pct}% bonus` : `Bonusgacha yana ${left} ta buyurtma`}</strong>
        <small>{left === null ? 'Telefon raqamingiz bo‘yicha o‘zi hisoblanadi' : left === 0 ? 'Chegirma o‘zi qo‘llanadi' : `Undan keyingi buyurtmangizga ${pct}% chegirma`}</small>
      </span>
    </div>
  );
}

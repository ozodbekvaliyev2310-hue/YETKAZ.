'use client';

import { useEffect, useState } from 'react';
import { tj } from '@/lib/i18n';
import { offersFor, pairsOf } from '@/lib/pairs';
import { supabase } from '@/lib/supabase';
import type { CartItem, Product, Store } from '@/lib/types';
import { ProductCard } from './Catalog';

export interface Offer { section: string; items: Product[] }
const FIRST = 6; // har bo'limdan avval shuncha ko'rinadi

/** Savat ochiq turganda takliflar oldindan bitta so'rovda olinadi: tugma bosilganda kutilmaydi. Kelmasa — bu qadam o'tkazib yuboriladi */
export function useOffers(store: Store | null | undefined, cart: CartItem[]): Offer[] {
  const [list, setList] = useState<{ key: string; items: Product[] }>({ key: '', items: [] });
  const wanted = store ? offersFor(cart.map((i) => i.category || ''), pairsOf(store)) : [];
  const key = store && wanted.length ? store.id + '|' + wanted.join('|') : '';
  useEffect(() => {
    if (!key || !store) return;
    let on = true;
    supabase.from('products').select('*').eq('store_id', store.id).eq('is_active', true).eq('sold_out', false).gt('stock', 0).in('category', wanted)
      .order('popular', { ascending: false }).order('price').limit(60)
      .then(({ data, error }) => { if (on && !error) setList({ key, items: (data as Product[]) || [] }); });
    return () => { on = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!key || list.key !== key) return [];
  const inCart = new Set(cart.map((i) => i.product_id));
  return wanted.map((section) => ({ section, items: list.items.filter((p) => p.category === section && !inCart.has(p.id)) })).filter((o) => o.items.length);
}

/** "Yoniga nima olasiz?": Savat bilan Manzil orasidagi qadam (061) */
export function AddOns({ offers, store }: { offers: Offer[]; store: Store }) {
  const [open, setOpen] = useState<string[]>([]);
  return (
    <>
      {offers.map(({ section, items }) => {
        const all = open.includes(section) || items.length <= FIRST;
        return (
          <section key={section} className="ao">
            <h2>{section}</h2>
            <div className="grid-b">
              {(all ? items : items.slice(0, FIRST)).map((p) => <ProductCard key={p.id} p={p} storeName={store.name} storePrep={null} layout="B" />)}
            </div>
            {!all && <button type="button" className="btn btn-outline" onClick={() => setOpen([...open, section])}>{tj('Yana {0} ta', items.length - FIRST)}</button>}
          </section>
        );
      })}
    </>
  );
}

'use client';

import { tf } from '@/lib/i18n';
import { orderNo } from '@/lib/format';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useApp } from '@/lib/app';
import { errText, supabase } from '@/lib/supabase';
import { lineKey, pickOf } from '@/lib/options';
import type { CartItem, Order, Product } from '@/lib/types';
import { TIcon } from './Icons';

/** Eski buyurtma tarkibini bugungi narx va zaxira bilan savatga qaytaradi */
export function ReorderButton({ o, className = 'btn btn-soft btn-sm' }: { o: Order; className?: string }) {
  const { cart, loadCart, ask, toast } = useApp();
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  const go = async () => {
    const lines = (o.order_items || []).filter((i) => i.product_id);
    if (!lines.length) { toast('Bu mahsulotlar do‘kondan olib tashlangan', 'error'); return; }
    setBusy(true);
    const { data, error } = await supabase.from('products').select('*').in('id', Array.from(new Set(lines.map((i) => i.product_id as string)))).eq('is_active', true);
    setBusy(false);
    if (error) { toast(errText(error), 'error'); return; }
    const list = ((data as Product[]) || []).filter((p) => p.store_id === o.store_id && p.stock > 0 && !p.sold_out);
    // Har qator o'z tanlovi bilan; porsiya yoki qo'shimcha menyudan olingan bo'lsa — o'sha qator tushib qoladi
    const used = new Map<string, number>();
    const items: CartItem[] = [];
    for (const i of lines) {
      const p = list.find((x) => x.id === i.product_id);
      const pick = { variant: i.variant || null, extras: (i.extras || []).map((x) => x.name) };
      const is = p && pickOf(p, pick);
      const qty = p ? Math.min(i.qty, p.stock - (used.get(p.id) || 0)) : 0;
      if (!p || !is || qty <= 0) continue;
      used.set(p.id, (used.get(p.id) || 0) + qty);
      const line: CartItem = { product_id: p.id, store_id: p.store_id, name: is.name, price: is.price, image_url: p.image_url, qty, stock: p.stock, category: p.category, prep_minutes: p.prep_minutes ?? null,
        ...(is.note ? { variant: pick.variant, extras: is.extras, base: p.name, note: is.note } : {}) };
      const same = items.find((x) => lineKey(x) === lineKey(line));
      if (same) same.qty += qty; else items.push(line);
    }
    if (!items.length) { toast('Bu mahsulotlar hozir mavjud emas', 'error'); return; }
    if (cart.length && !(await ask(tf('Savatdagi mahsulotlar o‘rniga {0} buyurtma tarkibi qo‘yilsinmi?', orderNo(o.id)), 'Almashtirish'))) return;
    loadCart(items, o.store_name);
    const less = items.reduce((n, i) => n + i.qty, 0) < (o.order_items || []).reduce((n, i) => n + i.qty, 0);
    toast(less ? 'Savatga qo‘shildi — ba’zi mahsulotlar hozir yo‘q yoki kam' : 'Buyurtma savatga qaytarildi', less ? 'info' : 'success');
    router.push('/cart/');
  };

  return (
    <button type="button" className={className} disabled={busy} onClick={go}>
      <TIcon name="refresh" size={16} sw={2.1} />{busy ? 'Tekshirilmoqda...' : 'Yana buyurtma'}
    </button>
  );
}

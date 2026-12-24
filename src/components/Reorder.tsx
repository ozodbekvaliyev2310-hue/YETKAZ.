'use client';

import { orderNo } from '@/lib/format';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useApp } from '@/lib/app';
import { errText, supabase } from '@/lib/supabase';
import type { CartItem, Order, Product } from '@/lib/types';
import { TIcon } from './Icons';

/** Eski buyurtma tarkibini bugungi narx va zaxira bilan savatga qaytaradi */
export function ReorderButton({ o, className = 'btn btn-soft btn-sm' }: { o: Order; className?: string }) {
  const { cart, loadCart, ask, toast } = useApp();
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  const go = async () => {
    const want = new Map<string, number>();
    (o.order_items || []).forEach((i) => { if (i.product_id) want.set(i.product_id, (want.get(i.product_id) || 0) + i.qty); });
    if (!want.size) { toast('Bu taomlar kafe menyusidan olib tashlangan', 'error'); return; }
    setBusy(true);
    const { data, error } = await supabase.from('products').select('*').in('id', Array.from(want.keys())).eq('is_active', true);
    setBusy(false);
    if (error) { toast(errText(error), 'error'); return; }
    const list = ((data as Product[]) || []).filter((p) => p.store_id === o.store_id && p.stock > 0 && !p.sold_out);
    if (!list.length) { toast('Bu taomlar hozir mavjud emas', 'error'); return; }
    if (cart.length && !(await ask('Savatdagi taomlar o‘rniga ' + orderNo(o.id) + ' buyurtma tarkibi qo‘yilsinmi?', 'Almashtirish'))) return;
    const items: CartItem[] = list.map((p) => ({
      product_id: p.id, store_id: p.store_id, name: p.name, price: p.price, image_url: p.image_url,
      qty: Math.min(want.get(p.id) || 1, p.stock), stock: p.stock, category: p.category, prep_minutes: p.prep_minutes ?? null,
    }));
    loadCart(items, o.store_name);
    const less = (o.order_items || []).length > items.length || items.some((i) => i.qty < (want.get(i.product_id) || 0));
    toast(less ? 'Savatga qo‘shildi — ba’zi taomlar hozir yo‘q yoki kam' : 'Buyurtma savatga qaytarildi', less ? 'info' : 'success');
    router.push('/cart/');
  };

  return (
    <button type="button" className={className} disabled={busy} onClick={go}>
      <TIcon name="refresh" size={16} sw={2.1} />{busy ? 'Tekshirilmoqda...' : 'Yana buyurtma'}
    </button>
  );
}

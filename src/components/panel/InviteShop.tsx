'use client';

import { tf } from '@/lib/i18n';
import { useEffect, useState } from 'react';
import { useApp } from '@/lib/app';
import { copyText } from '@/lib/copy';
import { supabase } from '@/lib/supabase';
import type { Store } from '@/lib/types';
import { TIcon } from '../Icons';

/** Do'kon do'kon olib kelsa (065): har 2 ta to'lagan do'kon uchun 1 oy bepul */
export function InviteShop({ store }: { store: Pick<Store, 'slug' | 'name'> }) {
  const { toast } = useApp();
  const [n, setN] = useState<{ wait: number; paid: number; months: number } | null>(null);
  useEffect(() => { supabase.rpc('my_referrals').then(({ data, error }) => { if (!error) setN(data as { wait: number; paid: number; months: number }); }); }, []);
  if (!n) return null;
  const link = window.location.origin + '/pricing/?dost=' + store.slug;
  const copy = async () => { toast((await copyText(link)) ? 'Havola nusxalandi' : 'Nusxa olinmadi. Havolani bosib turib nusxalang', 'info'); };
  const share = async () => { if (navigator.share) { try { await navigator.share({ title: 'YETKAZGO', url: link }); } catch { /* yopdi */ } return; } copy(); };
  return (
    <section className="card link-card">
      <strong>2 ta do‘kon olib keling: 1 oy bepul</strong>
      <ol className="ios-steps">
        <li>Pastdagi havolani tanish do‘konlarga yuboring.</li>
        <li>Ular shu havoladan do‘kon ochib, jami 2 oy uchun tarif to‘laydi.</li>
        <li>2 tasi 2 oydan to‘lagach, tarifingizga 1 oy o‘zi qo‘shiladi. Yana 2 tasi bo‘lsa, yana 1 oy.</li>
      </ol>
      <p className="hint">O‘zingizning boshqa do‘koningiz hisoblanmaydi: telefon, manzil yoki karta raqami bir xil bo‘lmasin.</p>
      <div className="inv-n" role="img" aria-label={tf('To‘lagan do‘konlar: {0} / 2', n.paid)}><i className={n.paid > 0 ? 'on' : ''} /><i /><b className="tabular">{n.paid} / 2</b></div>
      {n.wait > 0 && <p className="hint">{tf('{0} ta do‘kon ochgan, hali 2 oy to‘lamagan.', n.wait)}</p>}
      {n.months > 0 && <p className="hint">{tf('Siz olgan bepul oylar: {0}', n.months)}</p>}
      <a className="link-url" href={link} target="_blank" rel="noopener noreferrer" data-raw="">{link.replace(/^https?:\/\//, '')}</a>
      <div className="grid-2">
        <button type="button" className="btn btn-primary btn-sm" onClick={share}>Ulashish</button>
        <button type="button" className="btn btn-outline btn-sm" onClick={copy}><TIcon name="copy" size={16} sw={2} />Havoladan nusxa</button>
      </div>
    </section>
  );
}

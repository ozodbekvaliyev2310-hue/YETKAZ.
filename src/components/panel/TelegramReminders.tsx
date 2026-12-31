'use client';

import { tf } from '@/lib/i18n';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '@/lib/app';
import { errText, supabase } from '@/lib/supabase';
import { telegramLinkUrl, telegramUnlink } from '@/lib/telegram';
import { TIcon } from '../Icons';

type Kind = 'plan' | 'owner' | 'orders' | 'admin' | 'courier' | 'customer' | 'super' | 'wait';
/** [sarlavha, ulanmagan, ulangan] */
const TEXT: Record<Kind, [string, string, string]> = {
  plan: ['Tarif eslatmasi Telegramda', 'Tarif tugashidan 1 kun oldin Telegramga eslatma keladi.', 'Ulangan. Tarif tugashidan 1 kun oldin eslatma keladi.'],
  owner: ['Zakaz va tarif xabari Telegramda', 'Har yangi zakaz, kunlik hisobot va tarif eslatmasi sizga ham keladi. Sotuvchi ko‘rmay qolsa ham bilasiz.', 'Ulangan. Har yangi zakaz, kunlik hisobot va tarif eslatmasi keladi.'],
  orders: ['Yangi buyurtma Telegramda', 'Har yangi buyurtma Telegramga darhol keladi — panel yopiq bo‘lsa ham.', 'Ulangan. Har yangi buyurtma Telegramga darhol keladi.'],
  admin: ['Yangi zakazlar Telegramda', 'Yangi zakaz tushsa va kuryer arizasi kelsa, Telegramga xabar keladi. Panel yopiq bo‘lsa ham.', 'Ulangan. Yangi zakaz tushsa va kuryer arizasi kelsa, Telegramga xabar keladi.'],
  courier: ['Yangi buyurtma Telegramda', 'Zakaz tushganda va mahsulot tayyor bo‘lganda Telegramga xabar keladi — panel yopiq bo‘lsa ham.', 'Ulangan. Tayyor buyurtma chiqsa Telegramga xabar keladi.'],
  customer: ['Buyurtma holati Telegramda', 'Do‘kon qabul qilsa, kuryer yo‘lga chiqsa va yetkazilganda Telegramga xabar keladi — saytni ochib o‘tirmaysiz.', 'Ulangan. Do‘kon qabul qilsa, kuryer yo‘lga chiqsa va yetkazilganda Telegramga xabar keladi.'],
  super: ['Arizalar Telegramda', 'Yangi do‘kon arizasi Telegramga keladi va shu yerning o‘zida tasdiqlaysiz.', 'Ulangan. Yangi do‘kon arizasi Telegramga keladi va shu yerning o‘zida tasdiqlaysiz.'],
  wait: ['Javobni Telegramda oling', 'Arizangiz tasdiqlansa, Telegramga darhol xabar keladi. Keyin har yangi zakaz ham shu yerga keladi.', 'Ulangan. Arizangiz tasdiqlansa va har yangi zakaz tushsa, Telegramga xabar keladi.'],
};

/**
 * Tugma → Telegram ochiladi → Start → ulandi. Saytga qaytganda karta o'zi yangilanadi.
 * hideWhenLinked — panel tepasida faqat ulanmaganlarga ko'rsatish uchun; Profilda ikkinchi telefon ham ulanadi.
 */
export function TelegramReminders({ hideWhenLinked = false, kind = 'plan' }: { hideWhenLinked?: boolean; kind?: Kind }) {
  const { profile, refreshProfile, toast } = useApp();
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const until = useRef(0); // tugma bosilgach shu vaqtgacha "ulandimi" deb qaraladi
  const id = profile?.id;
  const linked = !!profile?.telegram_id;
  const off = hideWhenLinked && linked;

  // Kod oldindan olinadi: tugma oddiy havola bo'lib turadi, iPhone uni bloklamaydi
  const load = useCallback(() => { telegramLinkUrl().then(setUrl).catch(() => undefined); }, []);
  useEffect(() => {
    if (!id || off) return;
    load();
    const t = setInterval(load, 15 * 60000);
    return () => clearInterval(t);
  }, [id, off, linked, load]);
  useEffect(() => {
    if (!id || off) return;
    const look = () => {
      if (document.hidden || Date.now() > until.current) return;
      if (linked) { load(); return; } // ikkinchi telefon: kod ishlatilgan bo'lishi mumkin
      // faqat belgi so'raladi: profil har safar yangilansa panel qayta yuklanib turadi
      supabase.from('profiles').select('telegram_id').eq('id', id).maybeSingle().then(({ data }) => { if (data?.telegram_id) refreshProfile().catch(() => undefined); });
    };
    const t = setInterval(look, 3000);
    document.addEventListener('visibilitychange', look);
    window.addEventListener('focus', look);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', look); window.removeEventListener('focus', look); };
  }, [id, off, linked, load, refreshProfile]);
  const was = useRef<boolean | null>(null);
  useEffect(() => {
    if (!id) return;
    if (was.current === false && linked && until.current) { until.current = 0; toast('Telegram ulandi'); }
    was.current = linked;
  }, [id, linked, toast]);

  if (!profile || off || (!url && !linked)) return null;

  const unlink = async () => {
    setBusy(true);
    try { await telegramUnlink(); await refreshProfile(); toast('Telegram xabarlari o‘chirildi'); }
    catch (e) { toast(errText(e), 'error'); }
    setBusy(false);
  };
  const [title, before, after] = TEXT[kind];

  return (
    <div className={'card tg-remind' + (linked ? ' on' : '')}>
      <span className="tg-remind-ic"><TIcon name="brand-telegram" size={22} sw={1.9} /></span>
      <div className="col g-1" style={{ minWidth: 0, flex: 1 }}>
        <strong>{title}</strong>
        <span>{linked ? after : tf('{0} Telegram ochilgach Start ni bosing.', before)}</span>
        {linked && url && <a className="warn-link" href={url} target="_blank" rel="noopener noreferrer" onClick={() => { until.current = Date.now() + 120000; }}>Yana bir telefon ulash</a>}
      </div>
      {linked
        ? <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={unlink}>O‘chirish</button>
        : <a className="btn btn-telegram btn-sm" href={url!} target="_blank" rel="noopener noreferrer" onClick={() => { until.current = Date.now() + 300000; }}>Telegramni ulash</a>}
    </div>
  );
}

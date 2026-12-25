'use client';

import { useEffect, useState } from 'react';
import { useApp } from '@/lib/app';
import { errText } from '@/lib/supabase';
import { demoTelegramLinked, preloadTelegram, telegramConfigured, telegramLink, telegramUnlink } from '@/lib/telegram';
import { TIcon } from '../Icons';

/**
 * plan — kafe egasi: tarif eslatmasi va kunlik hisobot; orders — sotuvchi: yangi buyurtma; admin — kuryer arizasi.
 * hideWhenLinked — panel tepasida faqat ulanmaganlarga ko'rsatish uchun.
 */
export function TelegramReminders({ hideWhenLinked = false, kind = 'plan' }: { hideWhenLinked?: boolean; kind?: 'plan' | 'orders' | 'admin' | 'courier' | 'customer' }) {
  const { profile, refreshProfile, toast } = useApp();
  const [busy, setBusy] = useState(false);
  const [demoLinked, setDemoLinked] = useState(false);

  useEffect(() => { setDemoLinked(demoTelegramLinked()); preloadTelegram().catch(() => undefined); }, []);

  if (!telegramConfigured || !profile) return null;
  const tgBorn = /^tg\d+@telegram\.yetkaz\.app$/.test(profile.email || '');
  const linked = !!profile.telegram_id || demoLinked;
  if (hideWhenLinked && linked) return null;

  const link = async () => {
    setBusy(true);
    try {
      const r = await telegramLink();
      if (r.status === 'ok') {
        setDemoLinked(demoTelegramLinked());
        await refreshProfile();
        toast(r.sent ? 'Telegram ulandi — botdan tasdiq xabari keldi' : 'Telegram ulandi. Xabar kelishi uchun botga /start yozing');
      }
    } catch (e) { toast(errText(e), 'error'); }
    setBusy(false);
  };
  const unlink = async () => {
    setBusy(true);
    try { await telegramUnlink(); setDemoLinked(false); await refreshProfile(); toast('Telegram xabarlari o‘chirildi'); }
    catch (e) { toast(errText(e), 'error'); }
    setBusy(false);
  };

  return (
    <div className={'card tg-remind' + (linked ? ' on' : '')}>
      <span className="tg-remind-ic"><TIcon name="brand-telegram" size={22} sw={1.9} /></span>
      <div className="col g-1" style={{ minWidth: 0, flex: 1 }}>
        <strong>{kind === 'courier' ? 'Yangi buyurtma Telegramda' : kind === 'customer' ? 'Buyurtma holati Telegramda' : kind === 'orders' ? 'Yangi buyurtma Telegramda' : kind === 'admin' ? 'Kuryer arizalari Telegramda' : 'Tarif eslatmasi Telegramda'}</strong>
        <span>{kind === 'customer'
          ? (linked ? 'Ulangan. Kafe qabul qilsa, kuryer yo‘lga chiqsa va yetkazilganda Telegramga xabar keladi.' : 'Kafe qabul qilsa, kuryer yo‘lga chiqsa va yetkazilganda Telegramga xabar keladi — saytni ochib o‘tirmaysiz.')
          : kind === 'courier'
          ? (linked ? 'Ulangan. Hududingizda tayyor buyurtma chiqsa Telegramga xabar keladi.' : 'Hududingizda tayyor buyurtma chiqishi bilan Telegramga xabar keladi — panel yopiq bo‘lsa ham.')
          : kind === 'orders'
          ? (linked ? 'Ulangan. Har yangi buyurtma Telegramga darhol keladi.' : 'Har yangi buyurtma Telegramga darhol keladi — panel yopiq bo‘lsa ham.')
          : kind === 'admin'
          ? (linked ? 'Ulangan. Kuryer bo‘lmoqchi bo‘lgan odam ariza yuborsa, Telegramga xabar keladi.' : 'Kuryer bo‘lmoqchi bo‘lgan odam ariza yuborsa, Telegramga xabar keladi.')
          : (linked ? 'Ulangan. Tarif tugashidan 1 kun oldin eslatma keladi.' : 'Tarif tugashidan 1 kun oldin Telegramga eslatma keladi.')}</span>
      </div>
      {linked
        ? (!tgBorn && <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={unlink}>O‘chirish</button>)
        : <button type="button" className="btn btn-telegram btn-sm" disabled={busy} onClick={link}>{busy ? 'Ulanmoqda...' : 'Telegramni ulash'}</button>}
    </div>
  );
}

'use client';

import { useEffect, useState } from 'react';
import { useApp } from '@/lib/app';
import { errText } from '@/lib/supabase';
import { demoTelegramLinked, preloadTelegram, telegramConfigured, telegramLink, telegramUnlink } from '@/lib/telegram';
import { TIcon } from '../Icons';

/**
 * Kafe egasi va xodimlari uchun: obuna tugashidan 1 kun oldin Telegramga eslatma.
 * hideWhenLinked — panel tepasida faqat ulanmaganlarga ko'rsatish uchun.
 */
export function TelegramReminders({ hideWhenLinked = false, kind = 'plan' }: { hideWhenLinked?: boolean; kind?: 'plan' | 'courier' | 'customer' }) {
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
        <strong>{kind === 'courier' ? 'Yangi buyurtma Telegramda' : kind === 'customer' ? 'Buyurtma holati Telegramda' : 'Buyurtma va obuna xabarlari Telegramda'}</strong>
        <span>{kind === 'customer'
          ? (linked ? 'Ulangan. Kafe qabul qilsa, kuryer yo‘lga chiqsa va yetkazilganda Telegramga xabar keladi.' : 'Kafe qabul qilsa, kuryer yo‘lga chiqsa va yetkazilganda Telegramga xabar keladi — saytni ochib o‘tirmaysiz.')
          : kind === 'courier'
          ? (linked ? 'Ulangan. Hududingizda tayyor buyurtma chiqsa Telegramga xabar keladi.' : 'Hududingizda tayyor buyurtma chiqishi bilan Telegramga xabar keladi — panel yopiq bo‘lsa ham.')
          : (linked ? 'Ulangan. Har yangi buyurtma va tarif tugashidan 1 kun oldin Telegramga xabar keladi.' : 'Har yangi buyurtma Telegramga darhol keladi — panel yopiq bo‘lsa ham. Tarif tugashidan 1 kun oldin eslatma ham.')}</span>
      </div>
      {linked
        ? (!tgBorn && <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={unlink}>O‘chirish</button>)
        : <button type="button" className="btn btn-telegram btn-sm" disabled={busy} onClick={link}>{busy ? 'Ulanmoqda...' : 'Telegramni ulash'}</button>}
    </div>
  );
}

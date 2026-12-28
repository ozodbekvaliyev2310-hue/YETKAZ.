'use client';

import { tf, tj } from '@/lib/i18n';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useApp } from '@/lib/app';
import { errText, supabase } from '@/lib/supabase';
import { notifyState, pushOn, type NotifyState } from '@/lib/notify';
import { onSound, playTune, soundReady } from '@/lib/sound';
import { telegramLinkUrl } from '@/lib/telegram';
import { InstallButton, useInstall } from '../Install';
import { TIcon } from '../Icons';
import { TelegramReminders } from './TelegramReminders';
import { Modal, ModalHead } from '../ui';

interface State { push: number; tg: number }

/**
 * Sotuvchi va kuryer: zakaz kelganda telefon jiringlaydimi? Uch yo'l — ochiq turganda ovoz, telefon xabari, Telegram.
 * Yopiq turganda ishlaydigan yo'l (xabar yoki Telegram) ulanmaguncha panel tepasida turadi, keyin pastga tushib qoladi.
 */
export function AlertSetup({ place, courier = false }: { place: 'top' | 'bottom'; courier?: boolean }) {
  const { profile, sound, setSound, refreshProfile, toast } = useApp();
  const [st, setSt] = useState<State | null>(null);
  const [old, setOld] = useState(false); // baza hali 035 ga yangilanmagan
  const [perm, setPerm] = useState<NotifyState>('default');
  const [tg, setTg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [help, setHelp] = useState(false);
  const ready = useSyncExternalStore(onSound, soundReady, () => false);
  const kind = useInstall();
  const linked = !!profile?.telegram_id;

  const load = useCallback(async () => {
    setPerm(notifyState());
    const { data, error } = await supabase.rpc('alert_state');
    if (!error) { setSt(data as State); setOld(false); } else if (error.code === 'PGRST202') setOld(true);
  }, []);
  useEffect(() => {
    (async () => { if (notifyState() === 'granted') await pushOn().catch(() => undefined); await load(); })();
    const back = () => { if (!document.hidden) load(); };
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, [load, linked]);
  useEffect(() => { if (!linked) telegramLinkUrl().then(setTg).catch(() => undefined); }, [linked]);
  // Telegram'da Start bosib qaytganda
  useEffect(() => { if (st?.tg && !linked) refreshProfile().catch(() => undefined); }, [st, linked, refreshProfile]);

  if (old) return (place === 'top') === courier ? <TelegramReminders hideWhenLinked kind={courier ? 'courier' : 'orders'} /> : null;
  if (!st) return null;
  const reach = st.push > 0 || st.tg > 0; // sayt yopiq bo'lsa ham eshitiladi
  if ((place === 'top') === reach) return null;

  const push = async () => {
    if (perm === 'denied') { toast('Bildirishnoma bloklangan. Telefon sozlamalarida YETKAZ uchun ruxsat bering', 'error'); return; }
    setBusy(true);
    const how = await pushOn().catch(() => 'off' as const);
    setBusy(false); await load();
    toast(how === 'push' ? 'Yoqildi — sayt yopiq bo‘lsa ham xabar keladi' : how === 'local' ? 'Yoqildi, lekin faqat sayt ochiq turganda. Telegramni ham ulang' : 'Ruxsat berilmadi', how === 'push' ? 'success' : 'error');
  };
  const test = async () => {
    setBusy(true);
    const { error } = await supabase.rpc('alert_test');
    setBusy(false);
    toast(error ? errText(error) : 'Telefonni hozir qulflang: 10 soniyadan keyin 3 marta jiringlaydi', error ? 'error' : 'success');
  };
  const row = (ok: boolean, title: string, text: string, action: React.ReactNode) => (
    <li className={ok ? 'ok' : ''}>
      <span className="al-ic"><TIcon name={ok ? 'circle-check' : 'bell'} size={20} sw={2} /></span>
      <div><strong>{title}</strong><span>{text}</span></div>
      {(!ok || title === 'Sayt ochiq turganda') && action}
    </li>
  );
  const iosWeb = perm === 'ios-install';
  return (
    <section className={'card al-box' + (reach ? '' : ' warn')}>
      <div className="al-head">
        <strong>{reach ? 'Zakaz ovozi' : courier ? 'Tayyor zakazni eshitmay qolasiz' : 'Yangi zakazni eshitmay qolasiz'}</strong>
        <span>{reach ? 'Zakaz qabul qilinmaguncha har 15 soniyada qayta xabar keladi.' : 'Sayt yopiq turganda xabar kelishi uchun Telegram yoki telefon xabarini yoqing. Ikkalasi bo‘lsa ishonchliroq.'}</span>
      </div>
      <ul>
        {row(sound && ready, 'Sayt ochiq turganda', sound && ready ? 'Baland ovoz tayyor' : sound ? 'Ovoz ochilishi uchun ekranga bir marta bosing' : 'Ovoz o‘chirilgan', sound ? <button type="button" className="btn btn-outline btn-sm" onClick={() => playTune(courier ? 'ready' : 'order', true)}>Eshitish</button> : <button type="button" className="btn btn-outline btn-sm" onClick={() => setSound(true)}>Yoqish</button>)}
        {row(st.tg > 0, 'Telegram: eng baland va ishonchli', st.tg > 0 ? tf('{0} ta telefon ulangan', st.tg) : tg ? 'Bosing, Telegramda Start ni bosing' : 'Bot hozir javob bermayapti', tg && <a className="btn btn-telegram btn-sm" href={tg} target="_blank" rel="noopener noreferrer">Ulash</a>)}
        {row(st.push > 0, 'Telefon xabari', st.push > 0 ? tf('{0} ta qurilma ulangan', st.push) : iosWeb ? 'iPhone’da avval ilovani o‘rnating' : perm === 'unsupported' ? 'Bu brauzerda ishlamaydi, Telegramni ulang' : 'Telefon ekraniga chiqadi',
          iosWeb ? <InstallButton className="btn btn-outline btn-sm" label="O‘rnatish" staff /> : perm !== 'unsupported' && <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={push}>Yoqish</button>)}
        {kind !== 'installed' && !iosWeb && row(false, 'Telefonga ilova', 'Belgisidan bir bosishda ochiladi', <InstallButton className="btn btn-outline btn-sm" label="O‘rnatish" staff />)}
      </ul>
      {reach && <div className="al-act">
        <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={test}>Sinab ko‘rish</button>
        <button type="button" className="btn btn-outline btn-sm" onClick={() => setHelp(true)}>Ovozni balandlatish</button>
      </div>}
      {help && createPortal(
      <Modal open={help} onClose={() => setHelp(false)}>
        <div className="col g-3">
          <ModalHead title="Ovozni balandlatish" sub="Bir marta sozlaysiz" onClose={() => setHelp(false)} />
          <strong>Telegram (iPhone va Android)</strong>
          <ol className="ios-steps">
            <li>{tj('YETKAZ botiga {0} deb yozing — bot qo‘ng‘iroq ovozini yuboradi.', <strong>/ovoz</strong>)}</li>
            <li>{tj('Ovoz ustiga bosib turing → {0} (Сохранить для уведомлений).', <strong>Save for Notifications</strong>)}</li>
            <li>{tj('Bot nomini bosing → {0} → {1} → {2} → {3}.', <strong>Mute</strong>, <strong>Customize</strong>, <strong>Sound</strong>, <strong>YETKAZ qo‘ng‘iroq</strong>)}</li>
          </ol>
          <strong>Android: telefon xabari</strong>
          <ol className="ios-steps">
            <li>{tj('YETKAZ xabari kelganda uni bosib turing → {0}.', <strong>Sozlamalar</strong>)}</li>
            <li>{tj('{0} → uzun va baland ohangni tanlang.', <strong>Ovoz</strong>)}</li>
          </ol>
          <div className="notice">Telefon ovozini oxirigacha ko‘taring. “Ovozsiz” va “Bezovta qilmang” rejimida xabar jim keladi.</div>
          <button type="button" className="btn btn-primary" onClick={() => setHelp(false)}>Tushundim</button>
        </div>
      </Modal>, document.body)}
    </section>
  );
}

/** Admin paneli: sotuvchining bironta telefoni ulanmagan bo'lsa — zakazni hech kim eshitmaydi */
export function StoreAlertWarn() {
  const [s, setS] = useState<{ seller: number; courier: number } | null>(null);
  useEffect(() => { supabase.rpc('store_alerts').then(({ data, error }) => { if (!error) setS(data as { seller: number; courier: number }); }); }, []);
  if (!s || (s.seller && s.courier)) return null;
  return (
    <div className="notice red">{!s.seller ? <>{tj('{0} Sayt yopiq bo‘lsa, yangi zakazni hech kim eshitmaydi. Sotuvchi panelida “Telegram: Ulash”ni bosing.', <strong>Sotuvchining telefoni ulanmagan.</strong>)}</>
      : <>{tj('{0} Kuryer panelida “Telegram: Ulash”ni bosing, aks holda tayyor zakaz kechikadi.', <strong>Kuryerning telefoni ulanmagan.</strong>)}</>}</div>
  );
}

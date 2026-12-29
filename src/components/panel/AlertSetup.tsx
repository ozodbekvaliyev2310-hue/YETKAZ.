'use client';

import { tf, tj } from '@/lib/i18n';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { useApp } from '@/lib/app';
import { errText, supabase } from '@/lib/supabase';
import { notifyState, pushOn, type NotifyState } from '@/lib/notify';
import { onSound, playTune, soundReady } from '@/lib/sound';
import { doorPath } from '@/lib/panels';
import { telegramLinkUrl } from '@/lib/telegram';
import { InstallButton, useInstall } from '../Install';
import { TIcon } from '../Icons';
import { TelegramReminders } from './TelegramReminders';
import { Modal, ModalHead } from '../ui';

interface State { push: number; tg: number }

const TRIED = 'yetkaz_ovoz_sinaldi';
const tried = () => { try { return !!localStorage.getItem(TRIED); } catch { return false; } };

/** Bitta qadam: bajarilsa belgi, bajarilmasa raqami va tugmasi */
function Step({ n, ok, title, text, action }: { n: number; ok: boolean; title: string; text: string; action?: React.ReactNode }) {
  return (
    <li className={ok ? 'ok' : ''}>
      <span className="al-ic">{ok ? <TIcon name="circle-check" size={24} sw={2} /> : <b className="al-n">{n}</b>}</span>
      <div><strong>{title}</strong><span>{text}</span></div>
      {!ok && action}
    </li>
  );
}

/**
 * Sotuvchi va kuryer: zakaz kelganda telefon jiringlaydimi? 3 qadam: ilova, ruxsat, sinov (egasi tanlagan B ko'rinish). Yonida Telegram va ochiq turgandagi ovoz.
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
  const [done, setDone] = useState(false); // sinab ko'rgan
  useEffect(() => { setDone(tried()); }, []);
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
  // Bir martalik kod eskirmasin: panel kun bo'yi ochiq tursa ham tugma ishlaydi
  useEffect(() => {
    if (linked) return;
    const f = () => { if (!document.hidden) telegramLinkUrl().then(setTg).catch(() => undefined); };
    f(); const t = setInterval(f, 10 * 60000); document.addEventListener('visibilitychange', f);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', f); };
  }, [linked]);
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
    if (!error) { try { localStorage.setItem(TRIED, '1'); } catch { /* */ } setDone(true); }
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
  const mine = perm === 'granted' && st.push > 0; // aynan shu telefon ulangan
  const all = kind === 'installed' && mine && done;
  return (
    <section className={'card al-box' + (reach ? '' : ' warn')}>
      <div className="al-head">
        <strong>{reach ? 'Zakaz ovozi' : 'Zakaz sizga kelmaydi: telefon ulanmagan'}</strong>
        <span>{reach ? 'Zakaz qabul qilinmaguncha har 3 daqiqada qayta xabar keladi.' : !tg ? 'Sayt yopiq turganda ham xabar kelishi uchun pastdagi qadamlarni bajaring.' : courier ? 'Tugmani bosing, Telegramda Start ni bosing. Sayt yopiq, telefon qulflangan bo‘lsa ham har zakaz xabari keladi.' : 'Tugmani bosing, Telegramda Start ni bosing. Sayt yopiq, telefon qulflangan bo‘lsa ham har yangi zakaz keladi, qabul qilinmasa 3 daqiqada takrorlanadi.'}</span>
      </div>
      {!reach && tg && <a className="btn btn-telegram al-big" href={tg} target="_blank" rel="noopener noreferrer"><TIcon name="brand-telegram" size={22} sw={1.9} />Telegramni ulash</a>}
      {!all && (
        <div className="al-app">
          <strong>Ilovani o‘rnating: yopiq bo‘lsa ham ovoz keladi</strong>
          <ol>
            <Step n={1} ok={kind === 'installed'} title="Ilovani o‘rnating" text={kind === 'installed' ? 'O‘rnatilgan' : 'Bepul. App Store yoki Play Market kerak emas'} action={<InstallButton className="btn btn-outline btn-sm" label="O‘rnatish" staff />} />
            <Step n={2} ok={mine} title="Xabarga ruxsat bering" text={mine ? 'Yoqilgan' : iosWeb ? 'iPhone’da o‘rnatgach, YETKAZ belgisidan kirib yoqasiz' : perm === 'unsupported' ? 'Bu brauzerda ishlamaydi, Telegramni ulang' : perm === 'denied' ? 'Telefon sozlamalarida YETKAZ xabarlariga ruxsat bering' : '“Yoqish”, keyin “Ruxsat berish”ni bosing'}
              action={!iosWeb && perm !== 'unsupported' && <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={push}>Yoqish</button>} />
            <Step n={3} ok={done && reach} title="Ovozni sinab ko‘ring" text={done && reach ? 'Sinab ko‘rilgan' : reach ? 'Bosing va telefonni qulflang: 3 marta jiringlaydi' : 'Avval 2-qadamni bajaring yoki Telegramni ulang'}
              action={reach && <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={test}>Sinash</button>} />
          </ol>
        </div>
      )}
      <ul>
        {row(sound && ready, 'Sayt ochiq turganda', sound && ready ? 'Baland ovoz tayyor' : sound ? 'Ovoz ochilishi uchun ekranga bir marta bosing' : 'Ovoz o‘chirilgan', sound ? <button type="button" className="btn btn-outline btn-sm" onClick={() => playTune(courier ? 'ready' : 'order', true)}>Eshitish</button> : <button type="button" className="btn btn-outline btn-sm" onClick={() => setSound(true)}>Yoqish</button>)}
        {reach && row(st.tg > 0, 'Telegram: eng baland va ishonchli', st.tg > 0 ? tf('{0} ta telefon ulangan', st.tg) : tg ? 'Bosing, Telegramda Start ni bosing' : 'Bot hozir javob bermayapti', tg && <a className="btn btn-telegram btn-sm" href={tg} target="_blank" rel="noopener noreferrer">Ulash</a>)}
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

/**
 * PRO panel (do'kon egasi): zakaz ovozi Sotuvchi paneli ochilgan telefonga keladi — shuni aytadi va ulanganini ko'rsatadi.
 * Sotuvchi va kuryer ulangach o'zi yo'qoladi.
 */
export function OwnerAlerts({ slug }: { slug: string }) {
  const kind = useInstall();
  const [s, setS] = useState<{ seller: number; courier: number } | null>(null);
  useEffect(() => {
    const f = () => { if (!document.hidden) supabase.rpc('store_alerts').then(({ data, error }) => { if (!error) setS(data as { seller: number; courier: number }); }); };
    f(); document.addEventListener('visibilitychange', f);
    return () => document.removeEventListener('visibilitychange', f);
  }, []);
  if (!s || (s.seller && s.courier)) return null;
  return (
    <section className={'card al-box' + (s.seller ? '' : ' warn')}>
      <div className="al-head">
        <strong>Ilovani o‘rnating: yopiq bo‘lsa ham ovoz keladi</strong>
        <span>Yangi zakaz ovozi Sotuvchi paneli ochilgan telefonga boradi. Zakaz qabul qilinmaguncha qayta-qayta jiringlaydi.</span>
      </div>
      <div className="al-app"><ol>
        <Step n={1} ok={kind === 'installed'} title="Ilovani o‘rnating" text={kind === 'installed' ? 'Bu telefonda o‘rnatilgan' : 'Zakaz oladigan telefonga. Bepul, App Store yoki Play Market kerak emas'} action={<InstallButton className="btn btn-outline btn-sm" label="O‘rnatish" staff />} />
        <Step n={2} ok={s.seller > 0} title="Sotuvchi ovozini yoqing" text={s.seller ? tf('{0} ta telefon ulangan', s.seller) : 'Sotuvchi panelida “Yoqish”ni bosing'} action={<Link className="btn btn-outline btn-sm" href={doorPath(slug, 'sotuvchi')}>Ochish</Link>} />
        <Step n={3} ok={s.courier > 0} title="Kuryer ovozini yoqing" text={s.courier ? tf('{0} ta telefon ulangan', s.courier) : 'Kuryer o‘z telefonida shu ishni qiladi'} action={<Link className="btn btn-outline btn-sm" href={doorPath(slug, 'kuryer')}>Ochish</Link>} />
      </ol></div>
    </section>
  );
}

/** Ariza yuborilgan, javob kutilyapti: do'kon egasi ovoz qanday kelishini oldindan bilsin (egasi tanlagan, 29-dekabr) */
export function WaitInstall() {
  const kind = useInstall();
  const has = kind === 'installed';
  return (
    <section className="card al-box">
      <div className="al-app"><strong>Ilovani o‘rnating: yopiq bo‘lsa ham ovoz keladi</strong><ol>
        <Step n={1} ok={has} title="Ilovani o‘rnating" text={has ? 'Bu telefonda o‘rnatilgan' : 'Zakaz oladigan telefonga. Bepul, App Store yoki Play Market kerak emas'} action={<InstallButton className="btn btn-outline btn-sm" label="O‘rnatish" staff />} />
        <Step n={2} ok={false} title="Tasdiqlangach ovozni yoqing" text="Ilovadan Sotuvchi paneliga kirib “Yoqish”ni bosasiz. Shundan keyin har yangi zakazda telefon jiringlaydi" />
      </ol></div>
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

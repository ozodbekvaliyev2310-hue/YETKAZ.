'use client';

import { tj } from '@/lib/i18n';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useApp } from '@/lib/app';
import { copyText } from '@/lib/copy';
import { siteUrl } from '@/lib/format';
import { inTg } from '@/lib/tg'; // Telegram ichida o'rnatish taklif qilinmaydi
import { Modal, ModalHead } from './ui';

/**
 * YETKAZGO'ni telefonga ilova qilib o'rnatish. Har kimga faqat o'z telefonining yo'li ko'rinadi:
 * - Android (Chrome, Samsung, Edge): 1 bosish, telefonning o'zi "O'rnatish" oynasini chiqaradi.
 * - Telegram, Instagram, Google ilovasi ichida o'rnatib bo'lmaydi: tugma sahifani Chrome yoki Safari'da ochadi (?ornat=1), oyna o'sha yerda o'zi chiqadi.
 * - iPhone Safari/Chrome: Apple saytga o'zi o'rnatishga ruxsat bermaydi, 3 ta bosish rasmi bilan ko'rsatiladi.
 */
interface PromptEvent extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }
type W = Window & { __ykInstall?: PromptEvent | null };

export type InstallKind = 'installed' | 'prompt' | 'ios' | 'ios-inapp' | 'android' | 'android-inapp' | 'desktop';
export function installKind(): InstallKind {
  if (typeof window === 'undefined') return 'desktop';
  const ua = navigator.userAgent, nav = navigator as Navigator & { standalone?: boolean };
  if (inTg() || window.matchMedia?.('(display-mode: standalone)').matches || nav.standalone === true || 'Capacitor' in window) return 'installed';
  if ((window as W).__ykInstall) return 'prompt';
  const ios = /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  // "Bosh ekranga qo'shish" faqat to'liq brauzerlarda bor. Google ilovasi (GSA) o'zini Safari deb tanishtiradi, lekin unda bu yo'q
  if (ios) return !/Safari\//.test(ua) || !/Version\/|CriOS|FxiOS|EdgiOS/.test(ua) || /GSA\/|YaBrowser|YaApp|Instagram|FBAN|FBAV|Telegram|Line\/|TikTok|musical_ly/i.test(ua) ? 'ios-inapp' : 'ios';
  if (/Android/.test(ua)) return /; wv\)|GSA\/|Instagram|FBAN|FBAV|Telegram|TikTok|musical_ly|Firefox|YaBrowser|MiuiBrowser/i.test(ua) ? 'android-inapp' : 'android';
  return 'desktop';
}
const subscribe = (f: () => void) => { window.addEventListener('yk-install', f); return () => window.removeEventListener('yk-install', f); };
export const useInstall = (): InstallKind => useSyncExternalStore(subscribe, installKind, () => 'installed' as InstallKind); // serverda yashirin

const OPEN = 'yk-install-open';
const ASK = 'ornat';
const host = () => siteUrl().replace(/^https?:\/\//, '');
/** Sahifani haqiqiy brauzerda ochadi: iPhone → Safari, Android → Chrome */
const outLink = (ios: boolean) => ios ? 'x-safari-https://' + host() + '/?' + ASK + '=1' : 'intent://' + host() + '/?' + ASK + '=1#Intent;scheme=https;package=com.android.chrome;end';

const ShareIcon = () => <svg width="24" height="26" viewBox="0 0 17 19" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8.5 12V1.5M5 4.5l3.5-3.5L12 4.5M5 7.5H2v10h13v-10h-3" /></svg>;
const PlusIcon = () => <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="4.5" /><path d="M12 8v8M8 12h8" /></svg>;
const OkIcon = () => <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>;
const Dots = () => <b aria-hidden="true">⋮</b>;

function Rows({ rows }: { rows: [React.ReactNode, React.ReactNode, React.ReactNode][] }) {
  return <ol className="ios-steps ins">{rows.map(([icon, title, sub], i) => <li key={i}><i>{icon}</i><div><strong>{title}</strong><span>{sub}</span></div></li>)}</ol>;
}
function Steps({ ios }: { ios: boolean }) {
  return ios ? <Rows rows={[
    [<ShareIcon key="s" />, '“Ulashish”ni bosing', 'Shu belgi brauzerning pastida yoki tepasida. Ko‘rinmasa, avval ··· ni bosing'],
    [<PlusIcon key="p" />, '“Bosh ekranga qo‘shish”ni bosing', 'Ro‘yxatni pastga suring. Ruscha: На экран «Домой»'],
    [<OkIcon key="o" />, '“Qo‘shish”ni bosing', 'Tepada, o‘ngda. YETKAZGO belgisi ekranda paydo bo‘ladi'],
  ]} /> : <Rows rows={[
    [<Dots key="d" />, '“Uch nuqta”ni bosing', 'Chrome’ning tepasida, o‘ngda'],
    [<PlusIcon key="p" />, '“Ilovani o‘rnatish”ni bosing', 'Yoki “Bosh ekranga qo‘shish”. Ruscha: Установить приложение'],
    [<OkIcon key="o" />, '“O‘rnatish”ni bosing', 'YETKAZGO belgisi ekranda paydo bo‘ladi'],
  ]} />;
}

/** Ilova ichidagi oynadan chiqish: bitta tugma. Ochilmasa havolani nusxalash */
function OpenOut({ ios }: { ios: boolean }) {
  const { toast } = useApp();
  const copy = async () => { if (await copyText(siteUrl() + '/?' + ASK + '=1')) toast('Havola nusxalandi'); else toast('Nusxalab bo‘lmadi', 'error'); };
  return (
    <>
      <p className="hint">{ios ? 'Bu oynada o‘rnatib bo‘lmaydi. Tugmani bosing: YETKAZGO Safari’da ochiladi va qolganini ko‘rsatadi.' : 'Bu oynada o‘rnatib bo‘lmaydi. Tugmani bosing: YETKAZGO Chrome’da ochiladi va o‘rnatiladi.'}</p>
      <a className="btn btn-primary btn-lg" href={outLink(ios)}>{ios ? 'Safari’da ochish' : 'Chrome’da ochish'}</a>
      <button type="button" className="btn btn-outline" onClick={copy}>Havolani nusxalash</button>
      <p className="hint">{ios ? 'Safari ochilmasa: havolani nusxalab, Safari’ga o‘zingiz qo‘ying.' : 'Chrome ochilmasa: havolani nusxalab, Chrome’ga o‘zingiz qo‘ying.'}</p>
    </>
  );
}

/** Kompyuterda: qaysi telefon uchun kerakligini tanlaydi */
function Both() {
  const [ios, setIos] = useState(false);
  return (
    <>
      <div className="tab-row" role="group" aria-label="Telefoningiz">
        {[false, true].map((k) => <button key={String(k)} type="button" className={ios === k ? 'active' : ''} aria-pressed={ios === k} onClick={() => setIos(k)}>{k ? 'iPhone' : 'Android'}</button>)}
      </div>
      <p className="hint">{ios ? tj('Avval iPhone’da {0} ni Safari orqali oching.', <strong>{host()}</strong>) : tj('Avval Android telefonda {0} ni Chrome orqali oching.', <strong>{host()}</strong>)}</p>
      <Steps ios={ios} />
    </>
  );
}

/** Telefonning o'z "O'rnatish" oynasi. false — oyna yo'q yoki ochilmadi */
async function askPhone(done: () => void): Promise<boolean> {
  const e = (window as W).__ykInstall;
  if (!e) return false;
  try {
    await e.prompt();
    const { outcome } = await e.userChoice;
    if (outcome === 'accepted') done();
    return true;
  } catch { return false; } finally {
    (window as W).__ykInstall = null; // Chrome bitta hodisani bir marta ishlatadi
    window.dispatchEvent(new Event('yk-install'));
  }
}

let asked = false; // til almashsa sahifa qayta chiziladi: ?ornat=1 bilan kelgani shu yerda eslab qolinadi
/** Butun sayt uchun bitta oyna. Safari yoki Chrome'ga ?ornat=1 bilan o'tkazilgan odamga o'zi ochiladi */
export function InstallHost() {
  const kind = useInstall();
  const { toast } = useApp();
  const [open, setOpen] = useState<null | { staff: boolean }>(null);
  useEffect(() => {
    const f = (e: Event) => setOpen({ staff: !!(e as CustomEvent<boolean>).detail });
    window.addEventListener(OPEN, f);
    const u = new URL(window.location.href);
    if (u.searchParams.has(ASK)) {
      u.searchParams.delete(ASK);
      window.history.replaceState(window.history.state, '', u.pathname + u.search + u.hash);
      asked = true;
    }
    if (asked && installKind() !== 'installed') setOpen({ staff: false });
    return () => window.removeEventListener(OPEN, f);
  }, []);
  if (!open || kind === 'installed') return null;
  const close = () => { asked = false; setOpen(null); };
  const now = async () => { if (await askPhone(() => toast('YETKAZGO o‘rnatilmoqda — belgisi telefon ekranida chiqadi'))) close(); };
  return createPortal(
    <Modal open onClose={close}>
      <div className="col g-3">
        <ModalHead title="YETKAZGO ilovasini o‘rnatish" sub="Bepul. App Store yoki Play Market kerak emas" onClose={close} />
        {kind === 'prompt' ? <button type="button" className="btn btn-primary btn-lg" onClick={now}>O‘rnatish</button>
          : kind === 'ios-inapp' ? <OpenOut ios /> : kind === 'android-inapp' ? <OpenOut ios={false} />
            : kind === 'desktop' ? <Both /> : <Steps ios={kind === 'ios'} />}
        {open.staff && <div className="notice">O‘rnatgach telefon ekranidagi YETKAZGO belgisidan kiring. Birinchi marta panel parolini yana yozasiz, keyin eslab qoladi.</div>}
        {(kind === 'ios' || kind === 'android' || kind === 'desktop') && <button type="button" className="btn btn-primary" onClick={close}>Tushundim</button>}
      </div>
    </Modal>, document.body);
}

/** Bosilganda darhol o'rnatadi; telefon bunga ruxsat bermasa, eng qisqa yo'lni ko'rsatadi. staff — panel hisobi haqida eslatma */
export function InstallButton({ className = 'btn btn-primary', label = 'Ilovani o‘rnatish', staff = false }: { className?: string; label?: string; staff?: boolean }) {
  const kind = useInstall();
  const { toast } = useApp();
  if (kind === 'installed') return null;
  const click = async () => { if (!(await askPhone(() => toast('YETKAZGO o‘rnatilmoqda — belgisi telefon ekranida chiqadi')))) window.dispatchEvent(new CustomEvent(OPEN, { detail: staff })); };
  return <button type="button" className={className} onClick={click}>{label}</button>;
}

/** Bosh sahifadagi karta: o'rnatilgan bo'lsa ko'rinmaydi */
export function InstallCard() {
  const kind = useInstall();
  const [on, setOn] = useState(false);
  useEffect(() => { setOn(true); }, []);
  if (!on || kind === 'installed') return null;
  return (
    <section className="card partner">
      <div><strong>YETKAZGO telefoningizda</strong><span>Android va iPhone’ga ilova qilib o‘rnating: bir bosishda ochiladi, joy deyarli olmaydi.</span></div>
      <InstallButton />
    </section>
  );
}

'use client';

import { tj } from '@/lib/i18n';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useApp } from '@/lib/app';
import { Modal, ModalHead } from './ui';

/**
 * YETKAZ'ni telefonga ilova qilib o'rnatish.
 * Android (Chrome, Samsung, Edge): tugma bosilsa telefonning o'zi "O'rnatish" oynasini chiqaradi.
 * iPhone: Apple saytga buni ruxsat bermaydi — 3 ta bosish ko'rsatiladi.
 */
interface PromptEvent extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }
type W = Window & { __ykInstall?: PromptEvent | null };

export type InstallKind = 'installed' | 'prompt' | 'ios' | 'ios-inapp' | 'android' | 'desktop';
export function installKind(): InstallKind {
  if (typeof window === 'undefined') return 'desktop';
  const ua = navigator.userAgent, nav = navigator as Navigator & { standalone?: boolean };
  if (window.matchMedia?.('(display-mode: standalone)').matches || nav.standalone === true || 'Capacitor' in window) return 'installed';
  if ((window as W).__ykInstall) return 'prompt';
  const ios = /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  if (ios) return /Instagram|FBAN|FBAV|Telegram|Line\/|TikTok|musical_ly/i.test(ua) || (!/Safari\//.test(ua)) ? 'ios-inapp' : 'ios';
  return /Android/.test(ua) ? 'android' : 'desktop';
}
const subscribe = (f: () => void) => { window.addEventListener('yk-install', f); return () => window.removeEventListener('yk-install', f); };
export const useInstall = (): InstallKind => useSyncExternalStore(subscribe, installKind, () => 'installed' as InstallKind); // serverda yashirin

function Steps({ kind }: { kind: InstallKind }) {
  if (kind === 'ios-inapp') return (
    <ol className="ios-steps">
      <li>{tj('Siz ilova ichidagi oynadasiz. Pastdagi yoki tepadagi {0} belgisini (yoki ··· → {1}) bosing.', <strong>Safari</strong>, <strong>Safari’da ochish</strong>)}</li>
      <li>{tj('Safari’da sahifa ochilgach {0}ni yana bosing.', <strong>Ilovani o‘rnatish</strong>)}</li>
    </ol>
  );
  if (kind === 'ios') return (
    <ol className="ios-steps">
      <li>{tj('{0} belgisini bosing: kvadrat va tepaga strelka {1}. Ko‘rinmasa, avval ··· ni bosing.', <strong>Ulashish</strong>, <svg width="17" height="19" viewBox="0 0 17 19" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ verticalAlign: -3 }}><path d="M8.5 12V1.5M5 4.5l3.5-3.5L12 4.5M5 7.5H2v10h13v-10h-3" /></svg>)}</li>
      <li>{tj('Ro‘yxatni pastga suring va {0}ni tanlang (Add to Home Screen, На экран «Домой»).', <strong>Bosh ekranga qo‘shish</strong>)}</li>
      <li>{tj('Tepadagi {0}ni bosing. YETKAZ belgisi telefon ekranida paydo bo‘ladi.', <strong>Qo‘shish</strong>)}</li>
    </ol>
  );
  return (
    <ol className="ios-steps">
      <li>{tj('Brauzer menyusini oching: tepadagi yoki pastdagi {0}.', <strong>⋮</strong>)}</li>
      <li>{tj('{0} yoki {1}ni bosing.', <strong>Ilovani o‘rnatish</strong>, <strong>Bosh ekranga qo‘shish</strong>)}</li>
      <li>{tj('{0}ni tasdiqlang. YETKAZ belgisi telefon ekranida paydo bo‘ladi.', <strong>O‘rnatish</strong>)}</li>
    </ol>
  );
}

/** Bosilganda o'rnatadi yoki qadamlarni ko'rsatadi. staff — panel hisobi haqida eslatma */
export function InstallButton({ className = 'btn btn-primary', label = 'Ilovani o‘rnatish', staff = false }: { className?: string; label?: string; staff?: boolean }) {
  const kind = useInstall();
  const { toast } = useApp();
  const [help, setHelp] = useState(false);
  if (kind === 'installed') return null;
  const click = async () => {
    const e = (window as W).__ykInstall;
    if (!e) { setHelp(true); return; }
    try {
      await e.prompt();
      const { outcome } = await e.userChoice;
      (window as W).__ykInstall = null; // Chrome bitta hodisani bir marta ishlatadi
      window.dispatchEvent(new Event('yk-install'));
      if (outcome === 'accepted') toast('YETKAZ o‘rnatilmoqda — belgisi telefon ekranida chiqadi');
    } catch { setHelp(true); }
  };
  return (
    <>
      <button type="button" className={className} onClick={click}>{label}</button>
      {help && createPortal(
      <Modal open={help} onClose={() => setHelp(false)}>
        <div className="col g-3">
          <ModalHead title="YETKAZ ilovasini o‘rnatish" sub="App Store yoki Play Market kerak emas" onClose={() => setHelp(false)} />
          <Steps kind={kind} />
          {staff && <div className="notice">O‘rnatgach telefon ekranidagi YETKAZ belgisidan kiring. Birinchi marta panel parolini yana yozasiz, keyin eslab qoladi.</div>}
          <button type="button" className="btn btn-primary" onClick={() => setHelp(false)}>Tushundim</button>
        </div>
      </Modal>, document.body)}
    </>
  );
}

/** Bosh sahifadagi karta: o'rnatilgan bo'lsa ko'rinmaydi */
export function InstallCard() {
  const kind = useInstall();
  const [on, setOn] = useState(false);
  useEffect(() => { setOn(true); }, []);
  if (!on || kind === 'installed') return null;
  return (
    <section className="card partner">
      <div><strong>YETKAZ telefoningizda</strong><span>Ilova qilib o‘rnating: bir bosishda ochiladi, joy deyarli olmaydi.</span></div>
      <InstallButton />
    </section>
  );
}

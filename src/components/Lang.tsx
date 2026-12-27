'use client';

import { usePathname } from 'next/navigation';
import { createPortal } from 'react-dom';
import { Fragment, useCallback, useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import { LANGS, LANG_KEY, activate, fetchDict, getLang, htmlLang, savedLang, stopWaiting, tr, type Lang } from '@/lib/i18n';
import { retake } from '@/lib/resume';
import { TIcon } from './Icons';
import { Modal, ModalHead } from './ui';

const CHANGED = 'yetkaz:til';
const first = typeof window !== 'undefined' && savedLang() !== 'uz' ? fetchDict(savedLang()).catch(() => undefined) : null;
const show = () => document.documentElement.removeAttribute('data-til');
const useBrowserLayout = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/**
 * Birinchi kirishda sayt o'zbekcha. Boshqa til tanlangan bo'lsa, lug'at kelgach sahifa shu tilda qayta chiziladi
 * (shu qisqa payt sahifa ko'rinmaydi: lang-script.ts). Lug'at kelmasa — o'zbekcha ochilaveradi.
 */
export function LangGate({ children }: { children: ReactNode }) {
  const [v, setV] = useState(0);
  const path = usePathname();
  useBrowserLayout(() => {
    let on = true;
    if (first && getLang() === 'uz') first.then((d) => {
      if (!on) return;
      if (d) { activate(savedLang(), d); document.documentElement.lang = htmlLang(savedLang()); setV(1); } else stopWaiting();
      requestAnimationFrame(show);
    }); else show();
    const again = () => setV((x) => x + 1);
    window.addEventListener(CHANGED, again);
    return () => { on = false; window.removeEventListener(CHANGED, again); };
  }, []);
  useEffect(() => {
    if (getLang() === 'uz') return;
    const put = () => { const t = tr(document.title); if (t !== document.title) document.title = t; };
    put();
    const o = new MutationObserver(put); o.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => o.disconnect();
  }, [path, v]);
  return <Fragment key={v}>{children}</Fragment>;
}

export function useSetLang() {
  const [busy, setBusy] = useState<Lang | null>(null);
  const pick = useCallback(async (l: Lang) => {
    if (l === getLang()) return true;
    setBusy(l);
    try {
      const d = await fetchDict(l);
      try { localStorage.setItem(LANG_KEY, l); } catch { /* xotira yopiq: faqat shu safar */ }
      activate(l, d); document.documentElement.lang = htmlLang(l); retake();
      window.dispatchEvent(new Event(CHANGED));
      return true;
    } catch { return false; } finally { setBusy(null); }
  }, []);
  return { busy, pick };
}

/** Tepadagi til tugmasi: UZ / ЎЗ / RU */
export function LangButton() {
  const [open, setOpen] = useState(false);
  const [used, setUsed] = useState(false);
  const [bad, setBad] = useState(false);
  const { busy, pick } = useSetLang();
  const now = LANGS.find((l) => l.id === getLang())!;
  return (
    <>
      <button type="button" className="lang-btn" onClick={() => { setBad(false); setUsed(true); setOpen(true); }} aria-label={'Til / Тил / Язык: ' + now.name}>{now.short}</button>
      {/* tepadagi panel xira fonli: ichidagi oyna o'sha panelga qamalib, tepasi kesilib qoladi — shuning uchun body ga chiqariladi */}
      {used && createPortal(
      <Modal open={open} onClose={() => setOpen(false)}>
        <div className="col g-3">
          <ModalHead title="Tilni tanlang" onClose={() => setOpen(false)} />
          <div className="lang-list" role="radiogroup" aria-label="Til / Тил / Язык">
            {LANGS.map((l) => (
              <button key={l.id} type="button" role="radio" aria-checked={l.id === now.id} lang={htmlLang(l.id)} disabled={!!busy}
                onClick={async () => { if (await pick(l.id)) setOpen(false); else setBad(true); }}>
                <b>{l.short}</b><span data-raw="">{l.name}</span>{busy === l.id ? <span className="spinner" /> : l.id === now.id && <TIcon name="check" size={20} sw={2.4} />}
              </button>
            ))}
          </div>
          {bad && <div className="notice red">Til yuklanmadi. Internetni tekshirib, qayta bosing.</div>}
        </div>
      </Modal>,
        document.body)}
    </>
  );
}

/** Pastki qismdagi uchta til */
export function LangLinks() {
  const { busy, pick } = useSetLang();
  return (
    <div className="lang-links" role="group" aria-label="Til / Тил / Язык">
      {LANGS.map((l) => <button key={l.id} type="button" lang={htmlLang(l.id)} aria-pressed={l.id === getLang()} disabled={!!busy} onClick={() => pick(l.id)}>{l.name}</button>)}
    </div>
  );
}

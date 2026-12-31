'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '@/lib/app';
import { errText } from '@/lib/supabase';
import { agoLabel, normalizePhone } from '@/lib/format';
import { HELP_SEEN, helpFresh, helpGet, helpKey, helpSend, type HelpMsg, type HelpThread } from '@/lib/help';
import { TIcon } from './Icons';
import { PhoneInput } from './PhoneInput';

/** Xabarlar: o'ngda — men, chapda — suhbatdosh. Yangisi kelsa pastga tushadi */
export function HelpBubbles({ msgs, admin = false }: { msgs: HelpMsg[]; admin?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const last = msgs[msgs.length - 1]?.id;
  useEffect(() => { const b = box.current; if (b) b.scrollTop = b.scrollHeight; }, [last]);
  return (
    <div className="hc-list" ref={box} role="log" aria-label="Suhbat">
      {msgs.map((m) => <div key={m.id} className={'hc-m ' + (m.admin === admin ? 'out' : 'in')}><span>{m.body}</span><small>{agoLabel(m.at)}</small></div>)}
    </div>
  );
}

export function HelpInput({ onSend, label }: { onSend: (t: string) => Promise<boolean>; label: string }) {
  const [t, setT] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async () => { const v = t.trim(); if (!v || busy) return; setBusy(true); const ok = await onSend(v); setBusy(false); if (ok) setT(''); };
  return (
    <div className="hc-send">
      <textarea className="input" rows={1} maxLength={1000} value={t} aria-label={label} placeholder={label} onChange={(e) => { setT(e.target.value); e.target.style.height = 'auto'; e.target.style.height = Math.min(140, e.target.scrollHeight + 2) + 'px'; }} />
      <button type="button" className="btn btn-primary" disabled={busy || !t.trim()} onClick={go}>{busy ? 'Ketyapti...' : 'Yuborish'}</button>
    </div>
  );
}

/** Yordam sahifasi tepasida: hamma muammosini yozadi, YETKAZGO shu yerda javob beradi. Suhbatni faqat yozgan odam ko'radi */
export function HelpChat() {
  const { ready, session, profile, guest, toast } = useApp();
  const [th, setTh] = useState<HelpThread | null | undefined>(null);
  const [failed, setFailed] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('+998 ');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const uid = session?.user?.id;
  const sup = profile?.role === 'super_admin';
  useEffect(() => { setName(guest.name); setPhone(guest.phone || '+998 '); }, [guest]);

  const load = useCallback(async () => {
    if (!uid && !helpKey()) { setTh(null); return; }
    const { data, error } = await helpGet();
    if (error) { setFailed(true); return; }
    setFailed(false); setTh((data as HelpThread) || null);
    if (data) window.dispatchEvent(new Event(HELP_SEEN));
  }, [uid]);
  useEffect(() => { if (ready && !sup) { if (uid || helpKey()) setTh((x) => x || undefined); load(); } }, [ready, sup, load, uid]);
  const open = !!th;
  useEffect(() => {
    if (!open) return;
    const f = () => { if (!document.hidden) load(); };
    const t = setInterval(f, 8000); document.addEventListener('visibilitychange', f);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', f); };
  }, [open, load]);

  const send = async (v: string, n = '', p = '') => {
    const { data, error } = await helpSend(v, n, p);
    if (error) { toast(errText(error), 'error'); return false; }
    setTh(data as HelpThread); return true;
  };
  const first = async () => {
    if (!uid && name.trim().length < 2) { toast('Ismingizni kiriting', 'error'); return; }
    const d = phone.replace(/\D/g, '').replace(/^998/, '');
    if (!uid && d && !normalizePhone(phone)) { toast('Raqamni to‘liq yozing: +998 70 888 88 88', 'error'); return; }
    if (text.trim().length < 2) { toast('Muammoni yozing', 'error'); return; }
    setBusy(true); const ok = await send(text, name, (d && normalizePhone(phone)) || ''); setBusy(false);
    if (ok) { setText(''); toast('Yuborildi. Javob shu yerga keladi'); }
  };

  if (sup) return <section className="card hc"><h2>Murojaatlar</h2><p className="hc-sub">Odamlar yozgan muammolarga “7” panelda javob berasiz.</p><Link className="btn btn-primary" href="/admin/?b=help">Murojaatlarni ochish</Link></section>;
  return (
    <section className="card hc" id="yozish">
      <div><h2>YETKAZGO’ga yozing</h2><p className="hc-sub">{th ? (th.closed ? 'Muammo hal bo‘ldi. Yana savol bo‘lsa, yozavering.' : th.wait ? 'Xabaringiz yetib bordi. Javob shu yerga keladi.' : 'YETKAZGO javob berdi.') : 'Muammo yoki taklifingizni yozing. Javobni shu yerda o‘qiysiz, suhbatni faqat siz ko‘rasiz.'}</p></div>
      {failed && !th && <button type="button" className="btn btn-outline" onClick={load}>Suhbat ochilmadi. Qayta urinish</button>}
      {th && <><HelpBubbles msgs={th.msgs} /><HelpInput label="Xabar yozing" onSend={send} /></>}
      {th === null && <div className="col g-3">
        {!uid && <>
          <div><label className="field-label" htmlFor="hc-name">Ismingiz</label><input id="hc-name" className="input" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" /></div>
          <div><label className="field-label" htmlFor="hc-phone">Telefon (shart emas)</label><PhoneInput id="hc-phone" value={phone} onChange={setPhone} /></div>
        </>}
        <div><label className="field-label" htmlFor="hc-text">Muammo nimada?</label><textarea id="hc-text" className="input" rows={4} maxLength={1000} style={{ fontSize: 16 }} value={text} onChange={(e) => setText(e.target.value)} placeholder="Masalan: buyurtma bersam xato chiqyapti" /></div>
        <button type="button" className="btn btn-primary" style={{ minHeight: 52 }} disabled={busy} onClick={first}>{busy ? 'Yuborilmoqda...' : 'Yuborish'}</button>
      </div>}
    </section>
  );
}

/** Javob kelganda saytning istalgan sahifasida chiqadi. Faqat yozgan odamda so'raladi */
export function HelpNotice() {
  const { ready, session, profile } = useApp();
  const path = usePathname();
  const router = useRouter();
  const [text, setText] = useState('');
  const uid = session?.user?.id;
  const sup = profile?.role === 'super_admin';
  const here = path.startsWith('/yordam');
  useEffect(() => {
    if (!ready || sup || (uid && !profile)) return;
    const f = () => { if (!document.hidden) helpFresh().then(({ data, error }) => { if (!error) setText((data as string | null) || ''); }); };
    const has = () => !!helpKey();
    if (uid || has()) f();
    const t = setInterval(() => { if (has()) f(); }, 60000);
    const seen = () => setText('');
    window.addEventListener(HELP_SEEN, seen);
    return () => { clearInterval(t); window.removeEventListener(HELP_SEEN, seen); };
  }, [ready, sup, uid, profile]);
  if (!text || here) return null;
  const go = () => { setText(''); router.push('/yordam/'); };
  return (
    <div className="bell" role="alert">
      <span className="bell-ic"><TIcon name="message-circle" size={22} sw={2} /></span>
      <button type="button" className="bell-t" onClick={go}><strong>YETKAZGO javob berdi</strong><span>{text}</span></button>
      <button type="button" className="btn btn-primary btn-sm" onClick={go}>Ochish</button>
      <button type="button" className="bell-x" aria-label="Yopish" onClick={() => setText('')}><TIcon name="x" size={18} sw={2.2} /></button>
    </div>
  );
}

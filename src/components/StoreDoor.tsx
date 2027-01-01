'use client';

import { tf, tj } from '@/lib/i18n';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { armSound } from '@/lib/sound';
import { useApp } from '@/lib/app';
import { errText, supabase } from '@/lib/supabase';
import { normalizePhone, phoneEmail, prettyPhone } from '@/lib/format';
import { isWrong, signInPass } from '@/lib/sign-in';
import { PANELS, isPanel, lastPanel, panelHere, panelInfo, type PanelKey } from '@/lib/panels';
import { TIcon } from './Icons';
import { Modal, ModalHead } from './ui';
import { PhoneInput } from './PhoneInput';
import { PasswordInput } from './Password';
import { panelPath } from './panel/PanelShell';

/**
 * Har do'kon sahifasidagi "Do'kon paneli" eshigi: kim ekani tanlanadi, keyin o'z telefoni va paroli yoziladi (081).
 * Telefonda boshqa hisob (masalan admin) ochiq bo'lsa ham kirsa bo'ladi. Havolada ?panel=kuryer bo'lsa — o'sha panel darhol so'raladi.
 */
export function StoreDoor({ store, mini }: { mini?: boolean; store: { id: string; slug: string; name: string; phone?: string; owner_id?: string } }) {
  const { profile, refreshProfile, toast } = useApp();
  const router = useRouter();
  const path = usePathname();
  const want = useSearchParams().get('panel');
  const here = panelHere(profile, store);
  const at = here;
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState<PanelKey | null>(null);
  const [phone, setPhone] = useState('+998 ');
  const [pass, setPass] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [going, setGoing] = useState(''); // qaysi panelga o'tilyapti: ochilguncha oyna turadi

  const show = (k: PanelKey | null) => { setPick(k); setPass(''); setErr(''); setPhone(k === 'pro' && store.phone ? prettyPhone(store.phone) : '+998 '); setOpen(true); router.prefetch(k === 'kuryer' ? '/courier/' : '/seller/'); };
  useEffect(() => { if (open) armSound(); }, [open]); // kirish bosilishi bilan buyurtma ovozi tayyor turadi
  useEffect(() => { if (want) show(isPanel(want) ? want : null); }, [want, store.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!going || path !== '/store/') return;
    const t = setTimeout(() => window.location.assign(going), 5000);
    return () => clearTimeout(t);
  }, [going, path]);

  const go = (to: string) => { setGoing(to); router.push(to); };
  const choose = (k: PanelKey) => { if (k === at) { lastPanel.set({ slug: store.slug, name: store.name, panel: here || k }); go(k === 'kuryer' ? '/courier/' : '/seller/'); } else show(k); };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr('');
    if (!pick) return;
    if (!normalizePhone(phone)) { setErr('Raqamni to‘liq yozing: +998 70 888 88 88'); return; }
    if (!pass) { setErr('Parolni yozing'); return; }
    setBusy(true);
    const email = phoneEmail(phone);
    const { data, error, note } = await signInPass(email, pass);
    if (error || !data.session) {
      setBusy(false);
      setErr(note ? note : !isWrong(error) ? errText(error) : pick === 'pro' ? 'Raqam yoki parol noto‘g‘ri' : 'Raqam yoki parol noto‘g‘ri. Parolni do‘kon egasi “Jamoa”da beradi.');
      return;
    }
    const { data: p, error: pe } = await supabase.from('profiles').select('role,store_id').eq('id', data.session.user.id).maybeSingle();
    await refreshProfile();
    const me = p as { role: Parameters<typeof panelPath>[0]; store_id: string | null } | null;
    // Parol to'g'ri, faqat internet uzildi: o'sha panel ochiladi, “bu raqam bu do‘konniki emas” deb adashtirmaydi
    if (pe) { go('/panel/'); return; }
    if (me?.store_id === store.id || store.owner_id === data.session.user.id) lastPanel.set({ slug: store.slug, name: store.name, panel: me?.role === 'courier' ? 'kuryer' : me?.role === 'manager' ? 'sotuvchi' : 'pro' });
    else toast(tf('Bu raqam «{0}»niki emas — o‘z panelingiz ochildi', store.name), 'info');
    go(panelPath(me?.role));
  };

  const info = pick ? panelInfo(pick) : null;
  return (
    <>
      {mini ? (
        <button type="button" className="door-mini" onClick={() => show(null)}>{tj('{0}Panel', <TIcon name="lock" size={15} sw={2.2} />)}</button>
      ) : (
      <button type="button" className="card door" onClick={() => show(null)}>
        <span className="door-ic"><TIcon name="building-store" size={21} sw={1.9} /></span>
        <span className="door-txt"><strong>Do‘kon paneli</strong><span>Egasi, sotuvchi va kuryer</span></span>
        <TIcon name="chevron-right" size={20} sw={2.2} />
      </button>
      )}
      {open && createPortal(
      <Modal open={open} onClose={() => { if (!going) setOpen(false); }}>
        {!info ? (
          <div className="col g-3">
            <ModalHead title={store.name} sub="Qaysi panelga kirasiz?" onClose={() => setOpen(false)} />
            <div className="door-list">
              {PANELS.map((p) => (
                <button key={p.key} type="button" className={'door-row' + (at === p.key ? ' on' : '')} disabled={!!going} onClick={() => choose(p.key)}>
                  <span className="door-ic"><TIcon name={p.icon} size={20} sw={1.9} /></span>
                  <span className="door-txt"><strong>{p.title}</strong><span>{at === p.key ? 'Siz shu paneldasiz — ochish' : p.text}</span></span>
                  <TIcon name={at === p.key ? 'arrow-right' : 'lock'} size={18} sw={2} />
                </button>
              ))}
            </div>
          </div>
        ) : (
          <form className="col g-3" onSubmit={submit} noValidate>
            <ModalHead title={tf('{0} paneli', info.title)} sub={store.name} onClose={() => setOpen(false)} />
            {profile?.role === 'super_admin' && <div className="notice">{tj('Hozir sayt admini bo‘lib turibsiz. Kirsangiz, shu telefonda {0} paneli ochiladi. Qaytish: pastdagi 7.', info.title)}</div>}
            {<div><label className="field-label" htmlFor="dr-phone">{pick === 'pro' ? 'Egasining raqami' : 'O‘z telefon raqamingiz'}</label><PhoneInput id="dr-phone" login value={phone} onChange={(v) => { setPhone(v); setErr(''); }} /></div>}
            <PasswordInput id="dr-pass" label="Parol" value={pass} onChange={(v) => { setPass(v); setErr(''); }} />
            <div className="op-err" aria-live="polite">{err}</div>
            <button type="submit" className="btn btn-primary btn-lg" disabled={busy || !!going}>{going ? 'Panel ochilmoqda...' : busy ? 'Tekshirilmoqda...' : 'Panelni ochish'}</button>
            <div className="door-foot">
              <button type="button" className="auth-link" disabled={busy || !!going} onClick={() => setPick(null)}>Boshqa panel</button>
              {pick === 'pro' ? <Link className="auth-link" href="/yordam/#kafe">Parolni unutdim</Link> : <span className="hint">Parolni unutsangiz, do‘kon egasi “Jamoa”da yangisini beradi.</span>}
            </div>
          </form>
        )}
      </Modal>, document.body)}
    </>
  );
}

'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useApp } from '@/lib/app';
import { errText, supabase } from '@/lib/supabase';
import { normalizePhone, phoneEmail, prettyPhone, supportTgLink } from '@/lib/format';
import type { Store } from '@/lib/types';
import { TIcon } from './Icons';
import { Modal, ModalHead } from './ui';
import { PhoneInput } from './PhoneInput';
import { PasswordInput } from './Password';
import { panelPath } from './panel/PanelShell';

/**
 * Har do'kon sahifasidagi "Do'kon paneli" eshigi. Egasi yoki xodimi kirgan bo'lsa — panel darhol ochiladi,
 * bo'lmasa raqam va parol so'raladi. Telefonda boshqa hisob (masalan admin) ochiq bo'lsa ham kirsa bo'ladi.
 */
export function StoreDoor({ store, mine }: { store: Store; mine: boolean }) {
  const { profile, refreshProfile, toast } = useApp();
  const router = useRouter();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState('+998 ');
  const [pass, setPass] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [going, setGoing] = useState(''); // qaysi panelga o'tilyapti: ochilguncha oyna turadi

  useEffect(() => { if (open) { setPhone(prettyPhone(store.phone)); setPass(''); setErr(''); router.prefetch('/seller/'); } }, [open, store.phone, router]);
  useEffect(() => {
    if (!going || path !== '/store/') return;
    const t = setTimeout(() => window.location.assign(going), 5000);
    return () => clearTimeout(t);
  }, [going, path]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr('');
    if (!normalizePhone(phone)) { setErr('Raqamni to‘liq yozing: +998 70 888 88 88'); return; }
    if (!pass) { setErr('Parolni yozing'); return; }
    setBusy(true);
    const { data, error } = await supabase.auth.signInWithPassword({ email: phoneEmail(phone), password: pass });
    if (error || !data.session) { setBusy(false); setErr(errText(error)); return; }
    const { data: p } = await supabase.from('profiles').select('role,store_id').eq('id', data.session.user.id).maybeSingle();
    await refreshProfile();
    const me = p as { role: Parameters<typeof panelPath>[0]; store_id: string | null } | null;
    const here = store.owner_id === data.session.user.id || me?.store_id === store.id;
    if (!here) toast('Bu raqam «' + store.name + '»niki emas — o‘z panelingiz ochildi', 'info');
    const to = panelPath(me?.role);
    setGoing(to); router.push(to);
  };

  const inner = (
    <>
      <span className="door-ic"><TIcon name="building-store" size={21} sw={1.9} /></span>
      <span className="door-txt"><strong>Do‘kon paneli</strong><span>{mine ? 'Buyurtmalar, menyu, jamoa va hisobot' : 'Shu do‘kon egasi va xodimlari uchun'}</span></span>
      <TIcon name="chevron-right" size={20} sw={2.2} />
    </>
  );
  if (mine) return <Link href="/seller/" className="card door">{inner}</Link>;
  return (
    <>
      <button type="button" className="card door" onClick={() => setOpen(true)}>{inner}</button>
      <Modal open={open} onClose={() => { if (!going) setOpen(false); }}>
        <form className="col g-3" onSubmit={submit} noValidate>
          <ModalHead title={store.name} sub="Do‘kon paneliga kirish" onClose={() => setOpen(false)} />
          {profile?.role === 'super_admin' && <div className="notice">Hozir admin bo‘lib turibsiz. Kirsangiz, shu telefonda do‘kon hisobi ochiladi. Adminga qaytish: pastdagi 7.</div>}
          <div><label className="field-label" htmlFor="dr-phone">Telefon raqami</label><PhoneInput id="dr-phone" login value={phone} onChange={(v) => { setPhone(v); setErr(''); }} /></div>
          <PasswordInput id="dr-pass" label="Parol" value={pass} onChange={(v) => { setPass(v); setErr(''); }} />
          <div className="op-err" aria-live="polite">{err}</div>
          <button type="submit" className="btn btn-primary btn-lg" disabled={busy || !!going}>{going ? 'Panel ochilmoqda...' : busy ? 'Tekshirilmoqda...' : 'Panelni ochish'}</button>
          <a className="auth-link" href={supportTgLink('Assalomu alaykum! «' + store.name + '» paneli parolini unutdim.')} target="_blank" rel="noopener noreferrer">Parolni unutdim</a>
        </form>
      </Modal>
    </>
  );
}

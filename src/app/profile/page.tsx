'use client';

import Link from 'next/link';
import { Suspense, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ownerKey } from '@/components/OwnerFlow';
import { InviteBox } from '@/components/Invite';
import { PasswordInput, passwordError } from '@/components/Password';
import { useApp } from '@/lib/app';
import { supabase, errText } from '@/lib/supabase';
import { roleName, loginPhone, normalizePhone, prettyPhone } from '@/lib/format';
import { Loader } from '@/components/ui';
import { DeleteAccount } from '@/components/DeleteAccount';
import { PhoneInput } from '@/components/PhoneInput';
import { AddressFields } from '@/components/AddressFields';
import { IconUser } from '@/components/Icons';
import { usePhotoEditor } from '@/components/PhotoEditor';
import { uploadAvatar } from '@/lib/upload';
import { TelegramReminders } from '@/components/panel/TelegramReminders';

export default function ProfilePage() {
  return <Suspense fallback={<Loader />}><ProfileInner /></Suspense>;
}

function ProfileInner() {
  const params = useSearchParams();
  const taklif = params.get('taklif') || '';
  const { ready, session, profile, refreshProfile, signOut, toast } = useApp();
  const router = useRouter();
  const { edit, editor } = usePhotoEditor();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [pass, setPass] = useState('');
  const [passErr, setPassErr] = useState('');
  const [addr, setAddr] = useState({ regionId: 'fergana', district: '', mfy: '' });
  const [busy, setBusy] = useState(false);

  const leaving = useRef(false); // o'zi chiqyapti: kirish sahifasiga emas, bosh sahifaga o'tadi
  useEffect(() => { if (ready && !session && !leaving.current) router.replace(taklif ? '/login/?taklif=' + taklif : '/login/?next=/profile/'); }, [ready, session, router, taklif]);
  useEffect(() => {
    if (profile) {
      setName(profile.full_name); setPhone(profile.phone);
      setAddr({ regionId: profile.home_region || 'fergana', district: profile.home_district || '', mfy: profile.home_mfy || '' });
    }
  }, [profile]);

  if (!ready || !profile) return <Loader />;

  const login = loginPhone(profile); // kirish raqami o'zgarmaydi

  const save = async () => {
    const ph = login || normalizePhone(phone);
    if (name.trim().length < 2) { toast('Ismni kiriting', 'error'); return; }
    if (!ph) { toast('Raqamni to‘liq yozing: +998 70 888 88 88', 'error'); return; }
    setBusy(true);
    const { error } = await supabase.from('profiles').update({ full_name: name.trim(), phone: ph, home_region: addr.regionId, home_district: addr.district || null, home_mfy: addr.mfy.trim() || null }).eq('id', profile.id);
    setBusy(false);
    if (error) { toast(errText(error), 'error'); return; }
    await refreshProfile();
    toast('Saqlandi');
  };

  const changePass = async () => {
    const pe = passwordError(pass, pass); if (pe) { setPassErr(pe); return; }
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pass });
    setBusy(false);
    if (error) { setPassErr(errText(error)); return; }
    await supabase.rpc('mark_password_set'); ownerKey.clear();
    setPass(''); await refreshProfile(); toast('Parol yangilandi');
  };

  return (
    <div className="card auth-card col g-4">
      <div className="between">
        <h1 style={{ fontSize: 22, fontWeight: 800 }}>Profil</h1>
        <span className="badge badge-green">{roleName(profile)}</span>
      </div>
      {profile.role === 'customer' && taklif && <InviteBox initial={taklif} open />}
      {editor}
      <div className="row g-3">
        <div style={{ width: 72, height: 72, borderRadius: '50%', overflow: 'hidden', flexShrink: 0, background: 'var(--green-soft)', color: 'var(--green-text)', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '2px solid var(--green-border)' }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {profile.avatar_url ? <img src={profile.avatar_url} alt="Profil rasmi" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <IconUser size={32} sw={1.6} />}
        </div>
        <div className="col g-1" style={{ minWidth: 0 }}>
          <span className="truncate" style={{ fontSize: 13, color: 'var(--muted)' }}>{roleName(profile)}</span>
          <label className="btn btn-outline btn-sm" style={{ cursor: 'pointer', width: 'fit-content' }}>
            {profile.avatar_url ? 'Rasmni almashtirish' : 'Rasm qo‘yish'}
            <input type="file" accept="image/*" hidden onChange={async (e) => {
              const el = e.target; const raw = el.files?.[0]; if (!raw) return;
              try { const f = await edit(raw, 1, 'Profil rasmi'); el.value = ''; if (!f) return; toast('Yuklanmoqda...', 'info'); await uploadAvatar(profile.id, f, profile.avatar_url); await refreshProfile(); toast('Rasm saqlandi'); }
              catch (err) { toast(errText(err), 'error'); }
              el.value = '';
            }} />
          </label>
        </div>
      </div>
      <div><label className="field-label">Ism Familiya</label><input aria-label="Ism Familiya" className="input" value={name} onChange={(e) => setName(e.target.value)} /></div>
      {login
        ? <div className="op-login"><span>Kirish raqami</span><strong className="tabular">{prettyPhone(login)}</strong></div>
        : <div><label className="field-label" htmlFor="pf-phone">Telefon</label><PhoneInput id="pf-phone" value={phone} onChange={setPhone} /></div>}
      <AddressFields stacked regionId={addr.regionId} district={addr.district} mfy={addr.mfy} onChange={(v) => setAddr({ regionId: v.regionId, district: v.district, mfy: v.mfy })} />
      <button type="button" className="btn btn-primary" disabled={busy} onClick={save}>Saqlash</button>
      {(profile.role === 'seller' || profile.role === 'super_admin') && <TelegramReminders kind={profile.role === 'seller' ? 'plan' : 'super'} />}
      {profile.role === 'manager' && <TelegramReminders kind={profile.panel === 'admin' ? 'admin' : 'orders'} />}
      {profile.role === 'courier' && <TelegramReminders kind="courier" />}
      {profile.role === 'customer' && <TelegramReminders kind="customer" />}
      {profile.panel ? <p className="hint">Bu panelning parolini do‘kon egasi “Do‘kon” → “Parollar”da almashtiradi.</p> : (
      <div style={{ borderTop: '1px solid var(--line)', paddingTop: 14 }} className="col g-2">
        <PasswordInput id="pf-pass" label="Yangi parol" value={pass} onChange={(v) => { setPass(v); setPassErr(''); }} error={passErr} fresh hint="Kamida 8 belgi: harf va raqam" />
        <button type="button" className="btn btn-outline" disabled={!pass || busy} onClick={changePass}>Parolni almashtirish</button>
      </div>
      )}
      {profile.role === 'customer' && !taklif && <InviteBox />}
      {profile.role === 'super_admin' && (
        <div className="col g-2" style={{ borderTop: '1px solid var(--line)', paddingTop: 14 }}>
          <Link href="/admin/?b=apps" className="btn btn-primary">Do‘kon qo‘shish paneli (7)</Link>
          {profile.store_id && <Link href="/seller/" className="btn btn-soft">O‘z do‘konim paneli</Link>}
          <Link href="/admin/?b=more" className="btn btn-outline">Sayt sozlamalari</Link>
        </div>
      )}
      <div className="grid-2">
        <Link href="/orders/" className="btn btn-soft">Buyurtmalarim</Link>
        <button type="button" className="btn btn-danger-soft" onClick={async () => { leaving.current = true; await signOut(); router.replace('/'); }}>Chiqish</button>
      </div>
      {!profile.panel && <DeleteAccount profile={profile} />}
    </div>
  );
}

'use client';

import { tj } from '@/lib/i18n';
import { useState } from 'react';
import { useApp } from '@/lib/app';
import { supabase, errText } from '@/lib/supabase';
import { loginPhone, prettyPhone } from '@/lib/format';
import type { Profile } from '@/lib/types';
import { TIcon } from '../Icons';
import { NewPassword, passwordError } from '../Password';
import { ownerKey } from '../OwnerFlow';
import { PanelGuide } from './PanelGuide';

/** Parol hali qo'yilmagan. Telegram orqali ochilgan hisobga va adminga (paroli Supabase'da qo'yilgan) kerak emas */
export const needsPassword = (p: Profile) => !p.password_set_at && p.role !== 'super_admin' && p.role !== 'pro_admin' && !/^tg\d+@telegram\.yetkaz\.app$/.test(p.email || '');

/** Ikki holat: yangi tasdiqlangan do‘kon egasi yoki vaqtinchalik parol bilan kirgan odam */
export function OwnerPassword({ storeName }: { storeName?: string }) {
  const { profile, refreshProfile, toast } = useApp();
  const [p1, setP1] = useState('');
  const [p2, setP2] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [fresh] = useState(() => !!ownerKey.get()); // hozirgina tasdiqlangan do‘kon
  if (!profile) return null;
  const phone = loginPhone(profile) || profile.phone;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const pe = passwordError(p1, p2); if (pe) { setErr(pe); return; }
    setErr(''); setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: p1 });
    if (error) { setBusy(false); setErr(errText(error)); return; }
    const { error: e2 } = await supabase.rpc('mark_password_set');
    if (e2) { setBusy(false); setErr(errText(e2)); return; }
    ownerKey.clear();
    await refreshProfile();
    toast('Parol saqlandi — panel ochildi');
  };

  return (
    <div className="ow-gate col g-4">
      <div className="card op-card">
        <div className="op-head">
          <span className="op-ic"><TIcon name="lock" size={20} sw={2} /></span>
          <div className="col g-1" style={{ minWidth: 0 }}>
            <strong>{storeName && fresh ? <>{tj('«{0}» tasdiqlandi', storeName)}</> : 'Yangi parol qo‘ying'}</strong>
            <span>Endi o‘zingiz parol qo‘ying — panel ochiladi. Keyingi safar shu raqam va parol bilan kirasiz.</span>
          </div>
        </div>
        <div className="op-login"><span>Kirish raqami</span><strong className="tabular">{prettyPhone(phone)}</strong></div>
        <form className="col g-3" onSubmit={save} noValidate>
          <input type="text" value={phone} autoComplete="username" readOnly hidden />
          <NewPassword id="op-p" p1={p1} p2={p2} onP1={(v) => { setP1(v); setErr(''); }} onP2={(v) => { setP2(v); setErr(''); }} />
          <div aria-live="polite" className="op-err">{err}</div>
          <button type="submit" className="btn btn-primary btn-lg" disabled={busy}>{busy ? 'Saqlanmoqda...' : 'Parolni saqlash va panelni ochish'}</button>
        </form>
      </div>
      <PanelGuide role={profile.role} keys={profile.role === 'seller' ? ['stats'] : profile.role === 'manager' ? ['orders', 'products', 'inventory'] : undefined} />
    </div>
  );
}

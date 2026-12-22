'use client';

import { useState } from 'react';
import { useApp } from '@/lib/app';
import { supabase, errText } from '@/lib/supabase';
import { TIcon } from '../Icons';
import { NewPassword, passwordError } from '../Password';

/**
 * To'lov qabul qilinib kafe tasdiqlangach: egasi panelga kirish parolini o'zi qo'yadi.
 * Telegram orqali ochilgan hisobda ko'rsatilmaydi (kirish Telegram orqali, parol kerak emas).
 */
export function OwnerPassword({ storeName }: { storeName: string }) {
  const { profile, refreshProfile, toast } = useApp();
  const [p1, setP1] = useState('');
  const [p2, setP2] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  if (!profile || profile.password_set_at || /^tg\d+@telegram\.yetkaz\.app$/.test(profile.email || '')) return null;

  const done = async (msg: string) => {
    const { error } = await supabase.rpc('mark_password_set');
    if (error) { toast(errText(error), 'error'); return; }
    await refreshProfile();
    toast(msg);
  };
  const save = async () => {
    setErr('');
    const pe = passwordError(p1, p2); if (pe) { setErr(pe); return; }
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: p1 });
    if (error) { setBusy(false); setErr(errText(error)); return; }
    await done('Parol saqlandi. Panelga endi shu parol bilan kirasiz');
    setBusy(false);
  };

  return (
    <div className="card op-card">
      <div className="op-head">
        <span className="op-ic"><TIcon name="lock" size={20} sw={2} /></span>
        <div className="col g-1" style={{ minWidth: 0 }}>
          <strong>Panelingiz ochildi — «{storeName}»</strong>
          <span>To‘lov qabul qilindi. Panelga kirish parolini o‘zingiz qo‘ying — uni faqat siz bilasiz.</span>
        </div>
      </div>
      <div className="op-login"><span>Kirish (email)</span><strong>{profile.email}</strong></div>
      <form className="col g-2" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <input type="email" value={profile.email || ''} autoComplete="username" readOnly hidden />
        <NewPassword id="op-p" p1={p1} p2={p2} onP1={(v) => { setP1(v); setErr(''); }} onP2={(v) => { setP2(v); setErr(''); }} />
        <div aria-live="polite" className="op-err">{err}</div>
        <div className="row g-2 wrap">
          <button type="submit" className="btn btn-primary" disabled={busy} style={{ flex: '1 1 180px' }}>{busy ? 'Saqlanmoqda...' : 'Parolni saqlash'}</button>
          <button type="button" className="btn btn-outline" disabled={busy} onClick={() => done('Hozirgi parolingiz qoldi')}>Hozirgi parolim qolsin</button>
        </div>
      </form>
    </div>
  );
}

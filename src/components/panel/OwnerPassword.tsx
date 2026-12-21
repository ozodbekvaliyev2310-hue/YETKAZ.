'use client';

import { useState } from 'react';
import { useApp } from '@/lib/app';
import { supabase, errText } from '@/lib/supabase';
import { TIcon } from '../Icons';

/**
 * To'lov qabul qilinib kafe tasdiqlangach: egasi panelga kirish parolini o'zi qo'yadi.
 * Telegram orqali ochilgan hisobda ko'rsatilmaydi (kirish Telegram orqali, parol kerak emas).
 */
export function OwnerPassword({ storeName }: { storeName: string }) {
  const { profile, refreshProfile, toast } = useApp();
  const [p1, setP1] = useState('');
  const [p2, setP2] = useState('');
  const [show, setShow] = useState(false);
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
    if (p1.length < 8) { setErr('Parol kamida 8 ta belgi bo‘lsin'); return; }
    if (!/[A-Za-z]/.test(p1) || !/\d/.test(p1)) { setErr('Parolda harf ham, raqam ham bo‘lsin'); return; }
    if (p1 !== p2) { setErr('Parollar bir xil emas'); return; }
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
        <div>
          <label className="field-label" htmlFor="op-p1">Yangi parol</label>
          <div className="op-pass">
            <input id="op-p1" className="input" type={show ? 'text' : 'password'} value={p1} onChange={(e) => { setP1(e.target.value); setErr(''); }} autoComplete="new-password" placeholder="Kamida 8 belgi: harf va raqam" />
            <button type="button" className="op-eye" onClick={() => setShow(!show)} aria-label={show ? 'Parolni yashirish' : 'Parolni ko‘rsatish'}>{show ? 'Yashirish' : 'Ko‘rsatish'}</button>
          </div>
        </div>
        <div>
          <label className="field-label" htmlFor="op-p2">Parolni takrorlang</label>
          <input id="op-p2" className="input" type={show ? 'text' : 'password'} value={p2} onChange={(e) => { setP2(e.target.value); setErr(''); }} autoComplete="new-password" />
        </div>
        <div aria-live="polite" className="op-err">{err}</div>
        <div className="row g-2 wrap">
          <button type="submit" className="btn btn-primary" disabled={busy} style={{ flex: '1 1 180px' }}>{busy ? 'Saqlanmoqda...' : 'Parolni saqlash'}</button>
          <button type="button" className="btn btn-outline" disabled={busy} onClick={() => done('Hozirgi parolingiz qoldi')}>Hozirgi parolim qolsin</button>
        </div>
      </form>
    </div>
  );
}

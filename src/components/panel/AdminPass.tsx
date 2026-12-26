'use client';

import { tf } from '@/lib/i18n';
import { useEffect, useState } from 'react';
import { useApp } from '@/lib/app';
import { supabase, errText } from '@/lib/supabase';
import { PasswordInput, passwordError } from '../Password';

/** Profil, do'kon egasi: Admin paroli unutilsa yoki hali qo'yilmagan bo'lsa — yangisini qo'yadi (aks holda do'kon qulflanib qolardi) */
export function AdminPass({ ownerId }: { ownerId: string }) {
  const { toast } = useApp();
  const [store, setStore] = useState<string | null>(null);
  const [pass, setPass] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { supabase.from('stores').select('name').eq('owner_id', ownerId).maybeSingle().then(({ data }) => setStore((data as { name: string } | null)?.name || null)); }, [ownerId]);
  if (!store) return null;
  const save = async () => {
    const pe = passwordError(pass, pass); if (pe) { setErr(pe); return; }
    setBusy(true); setErr('');
    const { error } = await supabase.rpc('set_panel_password', { p_panel: 'admin', p_password: pass });
    setBusy(false);
    if (error) { setErr(errText(error)); return; }
    setPass(''); toast('Admin paroli saqlandi. Uni yozib oling');
  };
  return (
    <div id="admin-paroli" style={{ borderTop: '1px solid var(--line)', paddingTop: 14 }} className="col g-2">
      <PasswordInput id="pf-admin" label={tf('«{0}» Admin paneli uchun yangi parol', store)} value={pass} onChange={(v) => { setPass(v); setErr(''); }} error={err} fresh hint="Kamida 8 belgi: harf va raqam" />
      <p className="hint">Admin parolini unutsa, shu yerda yangilaysiz. Sotuvchi va kuryernikini Admin panelning o‘zi almashtiradi.</p>
      <button type="button" className="btn btn-outline" disabled={!pass || busy} onClick={save}>{busy ? 'Saqlanmoqda...' : 'Admin parolini saqlash'}</button>
    </div>
  );
}

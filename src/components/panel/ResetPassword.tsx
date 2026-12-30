'use client';

import { tf } from '@/lib/i18n';
import { useState } from 'react';
import { useApp } from '@/lib/app';
import { errText, supabase } from '@/lib/supabase';
import { loginPhone, prettyPhone, siteUrl } from '@/lib/format';
import type { Profile } from '@/lib/types';
import { copyText } from '@/lib/copy';
import { Modal, ModalHead } from '../ui';

/** Parolni unutgan odamga vaqtinchalik parol. Kirgach o'ziga yangi parol qo'yadi */
export function ResetPassword({ p }: { p: Pick<Profile, 'id' | 'full_name' | 'phone' | 'email'> }) {
  const { ask, toast } = useApp();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const phone = prettyPhone(loginPhone(p) || p.phone);
  const run = async () => {
    if (!(await ask(tf('{0} ({1}) uchun vaqtinchalik parol berilsinmi? Eski paroli ishlamay qoladi. Avval qo‘ng‘iroq qilib, o‘zi ekanini tekshiring.', p.full_name, phone), 'Parol berish'))) return;
    setBusy(true);
    const { data, error } = await supabase.rpc('reset_user_password', { p_user: p.id });
    setBusy(false);
    if (error) toast(errText(error), 'error'); else setCode(String(data));
  };
  const copy = async () => {
    const t = `YETKAZGO: vaqtinchalik parolingiz ${code}\nRaqam: ${phone}\nKiring va o‘zingiz yangi parol qo‘ying: ${siteUrl()}/login/`;
    if (await copyText(t)) toast('Nusxalandi — o‘ziga yuboring'); else toast('Nusxalab bo‘lmadi, parolni qo‘lda yuboring', 'info');
  };
  return (
    <>
      <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={run}>{busy ? 'Kuting...' : 'Parolni tiklash'}</button>
      <Modal open={!!code} onClose={() => setCode('')}>
        <div className="col g-3">
          <ModalHead title="Vaqtinchalik parol" sub={p.full_name + ' • ' + phone} onClose={() => setCode('')} />
          <b className="tm-code rp-code">{code}</b>
          <p style={{ fontSize: 13, color: 'var(--muted)' }}>Faqat shu odamning o‘ziga yuboring. U kirgach o‘ziga yangi parol qo‘yadi. Oyna yopilsa, parol qayta ko‘rinmaydi.</p>
          <button type="button" className="btn btn-primary" onClick={copy}>Xabarni nusxalash</button>
        </div>
      </Modal>
    </>
  );
}

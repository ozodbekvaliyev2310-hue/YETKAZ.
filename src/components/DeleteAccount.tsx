'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useApp } from '@/lib/app';
import { errText, supabase } from '@/lib/supabase';
import { removeImages } from '@/lib/upload';
import type { Profile } from '@/lib/types';
import { ownerKey } from './OwnerFlow';
import { PasswordInput } from './Password';
import { Modal, ModalHead } from './ui';

/** Profil pastida: o'z hisobini butunlay o'chirish (parol bilan tasdiqlanadi) */
export function DeleteAccount({ profile }: { profile: Profile }) {
  const { session, signOut, toast } = useApp();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pass, setPass] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  if (profile.role === 'super_admin' || profile.role === 'pro_admin') return null;
  const hasPass = !!profile.password_set_at;
  const close = () => { setOpen(false); setPass(''); setErr(''); };

  const run = async (e: React.FormEvent) => {
    e.preventDefault(); setErr('');
    if (hasPass) {
      if (!pass) { setErr('Parolingizni yozing'); return; }
      setBusy(true);
      const { error } = await supabase.auth.signInWithPassword({ email: session?.user.email || '', password: pass });
      if (error) { setBusy(false); setErr(/invalid login/i.test(error.message || '') ? 'Parol noto‘g‘ri' : errText(error)); return; }
    }
    setBusy(true);
    const { error: no } = await supabase.rpc('delete_my_account', { p_check: true });
    if (no) { setBusy(false); setErr(errText(no)); return; }
    // Rasmlar avval o'chiriladi: hisob o'chgach ularga ruxsat qolmaydi
    const imgs: (string | null)[] = [profile.avatar_url || null];
    if (profile.role === 'seller' || profile.role === 'customer') {
      const { data: s } = await supabase.from('stores').select('id,logo_url,banner_url,storefront_url').eq('owner_id', profile.id).maybeSingle();
      if (s) {
        const st = s as { id: string; logo_url: string | null; banner_url: string | null; storefront_url: string | null };
        const { data: ps } = await supabase.from('products').select('image_url,extra_images').eq('store_id', st.id);
        imgs.push(st.logo_url, st.banner_url, st.storefront_url, ...((ps as { image_url: string | null; extra_images: string[] | null }[]) || []).flatMap((p) => [p.image_url, ...(p.extra_images || [])]));
      }
    }
    await removeImages(imgs);
    const { error } = await supabase.rpc('delete_my_account', { p_check: false });
    if (error) { setBusy(false); setErr(errText(error)); return; }
    ownerKey.clear();
    await signOut();
    toast('Hisobingiz o‘chirildi');
    router.replace('/');
  };

  return (
    <>
      <button type="button" className="auth-link del-acc" onClick={() => setOpen(true)}>Hisobni o‘chirish</button>
      <Modal open={open} onClose={close}>
        <form className="col g-4" onSubmit={run}>
          <ModalHead title="Hisobni o‘chirish" sub="Buni qaytarib bo‘lmaydi" onClose={close} />
          <ul className="del-list">
            <li>Ism, telefon va kirish ma’lumotingiz o‘chadi.</li>
            {profile.role === 'seller' && <li>Do‘kon mijozlarga ko‘rinmaydi, jamoangiz ajratiladi. To‘langan tarif qaytmaydi.</li>}
            <li>Yakunlangan buyurtmalar hisob-kitob uchun qoladi, sizga bog‘lanmaydi.</li>
          </ul>
          {hasPass && <PasswordInput id="del-pass" label="Parolingiz" value={pass} onChange={(v) => { setPass(v); setErr(''); }} />}
          {err && <div className="notice red" role="alert">{err}</div>}
          <div className="grid-2">
            <button type="button" className="btn btn-outline" onClick={close}>Qolaman</button>
            <button type="submit" className="btn btn-danger-soft" disabled={busy}>{busy ? 'O‘chirilmoqda...' : 'Butunlay o‘chirish'}</button>
          </div>
        </form>
      </Modal>
    </>
  );
}

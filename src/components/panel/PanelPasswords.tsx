'use client';

import { tf } from '@/lib/i18n';
import { useCallback, useEffect, useState } from 'react';
import { useApp } from '@/lib/app';
import { supabase, errText } from '@/lib/supabase';
import { siteUrl } from '@/lib/format';
import { PANELS, doorPath, type PanelKey } from '@/lib/panels';
import type { Store } from '@/lib/types';
import { TIcon } from '../Icons';
import { PasswordInput, passwordError } from '../Password';
import { copyText } from '@/lib/copy';
import { ErrorBox, Loader } from '../ui';

type Key = Exclude<PanelKey, 'pro'>;

/** Panel parollari (Admin paneli): o'ziniki, sotuvchi va kuryerniki. PRO paroli bu yerda yo'q. Eski parol bilan ochiq turgan panel chiqib ketadi */
export function PanelPasswords({ store, onChange }: { store: Store; onChange?: () => void }) {
  const { toast, signOut } = useApp();
  const [set, setSet] = useState<string[] | null>(null);
  const [edit, setEdit] = useState<Key | null>(null);
  const [pass, setPass] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [bad, setBad] = useState(''); // ro'yxat yuklanmadi: “Qo‘yilmagan” deb ko'rsatilmaydi
  const load = useCallback(async () => {
    const { data, error } = await supabase.from('profiles').select('panel').eq('store_id', store.id).not('panel', 'is', null);
    if (error) { setBad(errText(error)); return; }
    setBad('');
    setSet(((data as { panel: string }[]) || []).map((p) => p.panel));
  }, [store.id]);
  useEffect(() => { load(); }, [load]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const pe = passwordError(pass, pass); if (pe) { setErr(pe); return; }
    setBusy(true); setErr('');
    const { error } = await supabase.rpc('set_panel_password', { p_panel: edit, p_password: pass });
    setBusy(false);
    if (error) { setErr(errText(error)); return; }
    if (edit === 'admin') {
      // baza hamma eski kirishni yopadi: shu telefon ham yangi parol bilan qayta kiradi
      toast('Admin paroli almashdi. Yangi parol bilan qayta kiring');
      try { await signOut(); } catch { /* kirish bazada allaqachon yopilgan */ }
      window.location.assign(doorPath(store.slug, 'admin'));
      return;
    }
    toast(set?.includes(edit as string) ? 'Parol almashdi. O‘sha telefonda Telegram va xabarni qayta ulang' : 'Parol saqlandi. Uni o‘zingizga yozib oling'); setEdit(null); setPass(''); load(); onChange?.();
  };
  const share = async (k: Key, title: string) => {
    const text = tf('«{0}» — {1} paneli: {2}{3}', store.name, title, siteUrl(), doorPath(store.slug, k));
    if (navigator.share) { try { await navigator.share({ text }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; } }
    if (await copyText(text)) toast('Havola nusxalandi. Parolni alohida ayting'); else toast(text, 'info');
  };

  if (!set) return bad ? <ErrorBox text={bad} onRetry={load} /> : <Loader kind="list" />;
  const rows = PANELS.filter((p) => p.key !== 'pro') as { key: Key; title: string; text: string; icon: string }[];
  return (
    <div className="col g-3">
      <div className="col g-1">
        <h2 style={{ fontSize: 20, fontWeight: 800 }}>Parollar</h2>
        <p className="hint">Har panelning o‘z paroli bor. Parol almashtirilsa, eski telefon darhol yopiladi va unga buyurtma xabari bormaydi. Yangi parol bilan kirib, Telegram va telefon xabarini qayta ulang.</p>
      </div>
      {rows.map((p) => {
        const has = set.includes(p.key);
        return (
          <div key={p.key} className="card pw-row">
            <div className="pw-top">
              <span className="door-ic"><TIcon name={p.icon} size={20} sw={1.9} /></span>
              <span className="door-txt"><strong>{p.title}</strong><span>{p.text}</span></span>
              <span className={'badge ' + (has ? 'badge-green' : 'badge-amber')}>{has ? 'Qo‘yilgan' : 'Qo‘yilmagan'}</span>
            </div>
            {edit === p.key ? (
              <form className="col g-2" onSubmit={save} noValidate>
                {p.key === 'admin' && <div className="notice">Bu — siz turgan panel. Saqlasangiz, undan chiqasiz va yangi parol bilan qayta kirasiz. Avval yozib oling.</div>}
                <PasswordInput id={'pw-' + p.key} label={tf('{0} uchun yangi parol', p.title)} value={pass} onChange={(v) => { setPass(v); setErr(''); }} error={err} fresh hint="Kamida 8 belgi: harf va raqam" />
                <div className="grid-2"><button type="button" className="btn btn-outline" onClick={() => setEdit(null)}>Bekor</button><button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saqlanmoqda...' : 'Saqlash'}</button></div>
              </form>
            ) : (
              <div className="pw-acts">
                <button type="button" className={'btn ' + (has ? 'btn-outline' : 'btn-primary')} onClick={() => { setEdit(p.key); setPass(''); setErr(''); }}>{has ? 'Parolni almashtirish' : 'Parol qo‘yish'}</button>
                {has && p.key === 'admin' && <button type="button" className="btn btn-soft" onClick={() => share(p.key, p.title)}>Havolasini yuborish</button>}
                {has && p.key !== 'admin' && <a className="btn btn-telegram" href={'https://t.me/share/url?url=' + encodeURIComponent(siteUrl() + doorPath(store.slug, p.key)) + '&text=' + encodeURIComponent(tf('«{0}»: {1} paneli. Havolani oching va parolni yozing.', store.name, p.title))} target="_blank" rel="noopener noreferrer"><TIcon name="brand-telegram" size={17} />Ishchiga yuborish</a>}
                {has && p.key !== 'admin' && <p className="hint" style={{ width: '100%' }}>Faqat havola ketadi. Parolni ishchiga o‘zingiz ayting.</p>}
              </div>
            )}
          </div>
        );
      })}
      <p className="hint">PRO parolini faqat do‘kon egasi o‘z profilida almashtiradi.</p>
    </div>
  );
}

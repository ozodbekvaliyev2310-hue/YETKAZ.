'use client';

import { tj } from '@/lib/i18n';
import { useEffect, useState } from 'react';
import { useApp } from '@/lib/app';
import { copyText } from '@/lib/copy';
import { supabase } from '@/lib/supabase';
import type { Store } from '@/lib/types';
import { TIcon } from '../Icons';

/** Do'kon do'kon olib kelsa (064): yangisi oylikni to'lagach ikkalasiga 7 kun */
export function InviteShop({ store }: { store: Pick<Store, 'slug' | 'name'> }) {
  const { toast } = useApp();
  const [n, setN] = useState<{ wait: number; paid: number } | null>(null);
  useEffect(() => { supabase.rpc('my_referrals').then(({ data, error }) => { if (!error) setN(data as { wait: number; paid: number }); }); }, []);
  if (!n) return null;
  const link = window.location.origin + '/pricing/?dost=' + store.slug;
  const copy = async () => { toast((await copyText(link)) ? 'Havola nusxalandi' : 'Nusxa olinmadi. Havolani bosib turib nusxalang', 'info'); };
  const share = async () => { if (navigator.share) { try { await navigator.share({ title: 'YETKAZ', url: link }); } catch { /* yopdi */ } return; } copy(); };
  return (
    <section className="card link-card">
      <strong>Do‘kon olib keling: ikkalangizga 7 kun bepul</strong>
      <p className="hint">Tanish do‘koningizga havolani yuboring. U shu havoladan do‘kon ochib, oylikni to‘lagach, ikkalangizning tarifingizga 7 kun qo‘shiladi.</p>
      <a className="link-url" href={link} target="_blank" rel="noopener noreferrer" data-raw="">{link.replace(/^https?:\/\//, '')}</a>
      <div className="grid-2">
        <button type="button" className="btn btn-primary btn-sm" onClick={share}>Ulashish</button>
        <button type="button" className="btn btn-outline btn-sm" onClick={copy}><TIcon name="copy" size={16} sw={2} />Havoladan nusxa</button>
      </div>
      {n.wait + n.paid > 0 && <p className="hint">{tj('Ochgan do‘konlar: {0}. To‘lagani: {1}', <strong>{n.wait + n.paid}</strong>, <strong>{n.paid}</strong>)}</p>}
    </section>
  );
}

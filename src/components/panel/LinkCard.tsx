'use client';

import { copyText } from '@/lib/copy';
import { useApp } from '@/lib/app';
import type { Store } from '@/lib/types';
import { storeLink } from '../Catalog';
import { TIcon } from '../Icons';

/** Do'konning qisqa havolasi: Instagram bio, Telegram kanal, vizitka uchun (057) */
export function LinkCard({ store }: { store: Pick<Store, 'slug' | 'name'> }) {
  const { toast } = useApp();
  const link = storeLink(store.slug);
  const copy = async () => { toast((await copyText(link)) ? 'Havola nusxalandi' : 'Nusxa olinmadi. Havolani bosib turib nusxalang', 'info'); };
  const share = async () => {
    if (navigator.share) { try { await navigator.share({ title: store.name, url: link }); } catch { /* yopdi */ } return; }
    copy();
  };
  return (
    <section className="card link-card">
      <strong>Do‘koningiz havolasi</strong>
      <a className="link-url" href={link} target="_blank" rel="noopener noreferrer" data-raw="">{link.replace(/^https?:\/\//, '')}</a>
      <div className="grid-2">
        <button type="button" className="btn btn-primary btn-sm" onClick={copy}><TIcon name="copy" size={16} sw={2} />Havoladan nusxa</button>
        <button type="button" className="btn btn-outline btn-sm" onClick={share}>Ulashish</button>
      </div>
      <p className="hint">Instagram: Profilni tahrirlash → Havolalar → shu havolani qo‘ying. Bosgan odam to‘g‘ri do‘koningizga kiradi.</p>
    </section>
  );
}

'use client';

import { useEffect, useRef, useState } from 'react';
import { tf, tj } from '@/lib/i18n';
import { useApp } from '@/lib/app';
import { errText, supabase } from '@/lib/supabase';
import { fmt, salePrice } from '@/lib/format';
import { guessSection } from '@/lib/art';
import { groupOf, pickGroups } from '@/lib/groups';
import { clearDraft, takeDraft, writeDraft } from '@/lib/resume';
import { alreadySaved, uuid } from '@/lib/sure';
import { removeImages, uploadToImages } from '@/lib/upload';
import type { StockMode, Store } from '@/lib/types';
import { Modal, ModalHead } from '../ui';
import { TIcon } from '../Icons';
import { BIG_PRICE, askPrice } from '@/lib/options';
import { MoneyInput } from '../MoneyInput';
import { PhotoSlots } from '../PhotoSlots';
import { ProductCard } from '../Catalog';
import { StockPick } from '../StockPick';
import { PrepPick } from '../PrepPick';
import { PREP_ERR, readPrep } from '@/lib/prep';

const STEPS = ['Rasmi', 'Nomi', 'Qaysi joyga', 'Narxi', 'Soni va tayyor bo‘lishi'];

export const addKey = (store: string) => 'joylash_' + store;
/** Mahsulot joylash (067): har safar bitta savol. Orqaga qaytilsa yozgani joyida, chala mahsulot saqlanmaydi */
export function AddProduct({ store, base, shop, onClose, onSaved }: { store: Store; base: string[]; shop: boolean; onClose: () => void; onSaved: () => void }) {
  const { toast, ask } = useApp();
  const fresh = () => ({ id: uuid(), photos: [] as string[], name: '', info: '', cat: '', price: null as number | null, mode: 'CHEKSIZ' as StockMode, stock: '', prep: null as string | null, other: false });
  const dk = addKey(store.id);
  const [back] = useState(() => takeDraft<{ f: ReturnType<typeof fresh>; n: number; files: string[] }>(dk)); // sahifa yangilanib ketsa ham davom etadi
  const [f, setF] = useState(back?.f || fresh());
  const [n, setN] = useState(back?.n || 0);
  const [done, setDone] = useState('');
  const [busy, setBusy] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [err, setErr] = useState('');
  const files = useRef<string[]>(back?.files || []), turn = useRef(0), saving = useRef(false);
  useEffect(() => { const t = turn, l = files; return () => { t.current++; if (!saving.current) removeImages(l.current); l.current = []; clearDraft(dk); }; }, [dk]);
  useEffect(() => { if (!done && (f.name || f.photos.length)) writeDraft(dk, { f, n, files: files.current }); else clearDraft(dk); }, [f, n, done, dk]);
  const upload = async (file: File) => {
    const my = turn.current, u = await uploadToImages(store.id, file, 'product');
    if (my !== turn.current) { removeImages([u]); return null; }
    files.current.push(u); return u;
  };
  const guess = guessSection(f.name, base), cat = f.cat || guess, here = groupOf(cat), food = here.key === 'Taomlar', ready = ['Suvlar', 'Oziq-ovqat', 'Boshqalar'].includes(here.key);
  const prep = f.prep ?? (ready ? '0' : ''); // suv va boshqa buyumlar: "Tayyor turadi" tanlangan turadi, sotuvchi o'zgartira oladi
  const go = (k: number) => { setErr(''); setN(k); };
  const next = async () => {
    if (n === 0 && photoBusy) return;
    if (n === 1 && f.name.trim().length < 2) { setErr('Nomini yozing'); return; }
    if (n === 3 && !(f.price && f.price > 0)) { setErr('Narxini yozing'); return; }
    if (n === 3 && f.price! > BIG_PRICE && !(await ask(tf('Narxi {0}. To‘g‘rimi?', fmt(f.price!)), 'Ha, to‘g‘ri'))) return;
    const odd = n === 3 ? askPrice([{ name: f.name.trim(), price: f.price! }]) : '';
    if (odd && !(await ask(odd, 'Ha, to‘g‘ri'))) return;
    if (n < 4) go(n + 1); else save();
  };
  const save = async () => {
    const stock = Math.round(Number(f.stock));
    if (f.mode !== 'CHEKSIZ' && !(stock >= 1)) { setErr('Nechta borligini yozing yoki “Cheksiz”ni tanlang'); return; }
    const time = readPrep(prep, !!f.other);
    if (!time.ok || (f.other && time.value === null)) { setErr(PREP_ERR); return; }
    if (saving.current) return;
    saving.current = true; setBusy(true);
    const { error } = await supabase.from('products').insert({
      id: f.id, store_id: store.id, name: f.name.trim(), category: cat, unit: shop || !food ? '1 dona' : '1 porsiya', description: (f.info || '').trim(), price: f.price, old_price: null, popular: false, is_active: true,
      image_url: f.photos[0] || null, extra_images: f.photos.slice(1), prep_minutes: time.value, variants: [], extras: [],
      ...(f.mode === 'KUNLIK' ? { stock_mode: f.mode, daily_stock: stock } : f.mode === 'CHEKSIZ' ? { stock_mode: f.mode } : { stock_mode: f.mode, stock }),
    });
    const ok = !error || (await alreadySaved([f.id], error));
    saving.current = false; setBusy(false);
    if (!ok) { setErr(errText(error)); return; }
    turn.current++; removeImages(files.current.filter((u) => !f.photos.includes(u))); files.current = [];
    setDone(f.name.trim()); onSaved();
  };
  const close = async () => { if (busy) return; if (!done && (f.name || f.photos.length) && !(await ask('Mahsulot hali joylanmadi. Chiqilsinmi?', 'Chiqish'))) return; onClose(); };
  const ten = salePrice(f.price || 0, store.sale_pct || 0);
  return (
    <Modal open onClose={close}>
      {done ? (
        <div className="col g-4 ap-ok"><TIcon name="circle-check" size={64} sw={1.6} /><h3>{tj('{0} joylandi', done)}</h3><p>Do‘koningizda turibdi.</p>
          <button type="button" className="btn btn-primary btn-lg" onClick={() => { setF(fresh()); setDone(''); go(0); }}>Yana mahsulot joylash</button>
          <button type="button" className="btn btn-outline" onClick={onClose}>Tugatish</button></div>
      ) : (
        <form className="col g-4 ap" noValidate onSubmit={(e) => { e.preventDefault(); next(); }}>
          <ModalHead title={STEPS[n]} sub={tf('{0} / {1}', n + 1, STEPS.length)} onClose={close} />
          <div className="ap-bar" aria-hidden="true">{STEPS.map((s, i) => <i key={s} className={i <= n ? 'on' : ''} />)}</div>
          {n === 0 && <PhotoSlots value={f.photos} upload={upload} onBusy={setPhotoBusy} onChange={(fn) => setF((x) => ({ ...x, photos: fn(x.photos) }))} />}
          {n === 1 && <><input id="pf-name" className="input ap-in" autoFocus maxLength={120} value={f.name} placeholder={shop ? 'Masalan: Suv 1 litr' : 'Masalan: Osh'} aria-label="Nomi" onChange={(e) => { setErr(''); setF({ ...f, name: e.target.value }); }} />
            <div><label className="field-label" htmlFor="pf-info">Ma’lumot: nechta, nima bilan keladi (mijozga ko‘rinadi)</label><textarea id="pf-info" className="textarea" rows={3} maxLength={600} value={f.info || ''} placeholder={shop ? 'Masalan: 30 donalik shaxmat, daftari bilan' : 'Masalan: mol go‘shti, 400 g. Yoki: 30 donalik, daftari bilan'} onChange={(e) => setF({ ...f, info: e.target.value })} /></div></>}
          {n === 2 && <div className="ap-cats" role="radiogroup" aria-label="Qaysi joyga">{pickGroups(shop).map((g) => (
            <button key={g.key} type="button" role="radio" aria-checked={here.key === g.key} className={'jt' + (here.key === g.key ? ' on' : '')} onClick={() => { setF({ ...f, cat: groupOf(guess).key === g.key ? guess : g.cats[0] }); go(3); }}><TIcon name={g.icon} size={30} sw={1.7} /><span>{g.key}</span></button>))}</div>}
          {n === 3 && <><MoneyInput id="pf-price" label="Narxi, so‘m" placeholder="Masalan: 12 000" value={f.price} onChange={(price) => { setErr(''); setF((x) => ({ ...x, price })); }} />
            {!!store.sale_pct && !!f.price && <p className="hint">{tj('Chegirma {0}% yoqilgan: mijozga {1} bo‘lib chiqadi.', store.sale_pct, <strong className="tabular">{fmt(ten)}</strong>)}</p>}</>}
          {n === 4 && <><StockPick id="pf-stock" mode={f.mode} value={f.stock} shop={shop} onChange={(mode, stock) => { setErr(''); setF({ ...f, mode, stock }); }} />
            <div><span className="field-label">Qanchada tayyor bo‘ladi?</span><PrepPick id="pf-prep" value={prep} other={!!f.other} onChange={(v, other) => { setErr(''); setF({ ...f, prep: v, other }); }} hint={prep || f.other ? undefined : 'Tanlamasangiz vaqt ko‘rsatilmaydi'} /></div>
            <div className="pf-view"><span className="field-label">Mijozga shunday ko‘rinadi</span><div className="pf-view-b"><ProductCard demo storeName={store.name} layout="B" p={{
              id: 'namuna', store_id: store.id, category: cat, name: f.name.trim(), unit: '', description: (f.info || '').trim(), price: ten, old_price: store.sale_pct ? f.price : null, stock: f.mode === 'CHEKSIZ' ? 9999 : Math.max(1, Number(f.stock) || 1), popular: false, is_active: true, image_url: f.photos[0] || null, extra_images: f.photos.slice(1), prep_minutes: readPrep(prep, !!f.other).value, created_at: '' }} /></div></div></>}
          <div className="op-err" aria-live="polite">{err}</div>
          <div className="grid-2 pf-2 ap-acts">
            <button type="button" className="btn btn-outline" disabled={busy} onClick={() => (n ? go(n - 1) : close())}>{n ? 'Orqaga' : 'Bekor'}</button>
            <button type="submit" className="btn btn-primary" disabled={busy || photoBusy}>{busy ? 'Joylanmoqda...' : photoBusy ? 'Rasm yuklanmoqda...' : n === 4 ? 'Do‘konga joylash' : n === 0 && !f.photos.length ? 'Rasmsiz davom etish' : 'Keyingi'}</button>
          </div>
        </form>
      )}
    </Modal>
  );
}

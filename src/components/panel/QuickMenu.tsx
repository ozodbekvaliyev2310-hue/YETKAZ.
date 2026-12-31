'use client';

import { tf, tj, tr } from '@/lib/i18n';
import { useRef, useState } from 'react';
import { BIG_PRICE, askPrice } from '@/lib/options';
import { alreadySaved, uuid } from '@/lib/sure';
import { useApp } from '@/lib/app';
import { fmt } from '@/lib/format';
import { errText, supabase } from '@/lib/supabase';
import { clearDraft, readDraft, writeDraft } from '@/lib/resume';
import { PREP_CHOICES, PREP_ERR, prepLabel, readPrep } from '@/lib/prep';
import { StockPick } from '../StockPick';
import type { StockMode } from '@/lib/types';
import { MoneyInput } from '../MoneyInput';
import { PrepInput, PrepPick } from '../PrepPick';
import { Modal, ModalHead } from '../ui';

const DISHES: [string, [string, string][]][] = [
  ['Birinchi taomlar', [['Sho‘rva', '1 porsiya'], ['Mastava', '1 porsiya'], ['Lag‘mon', '1 porsiya'], ['Chuchvara', '1 porsiya']]],
  ['Ikkinchi taomlar', [['Osh', '1 porsiya'], ['Manti', '1 porsiya'], ['Qovurma lag‘mon', '1 porsiya'], ['Norin', '1 porsiya'], ['Jiz', '1 porsiya'], ['Dimlama', '1 porsiya']]],
  ['Kaboblar', [['Mol go‘shtli shashlik', '1 six'], ['Qo‘y go‘shtli shashlik', '1 six'], ['Qiyma kabob', '1 six'], ['Tovuq shashlik', '1 six']]],
  ['Fast food', [['Lavash', '1 dona'], ['Burger', '1 dona'], ['Hot-dog', '1 dona'], ['Kartoshka fri', '1 porsiya']]],
  ['Pitsa', [['Margarita', '1 dona'], ['Pepperoni', '1 dona']]],
  ['Salatlar', [['Achichuk', '1 porsiya'], ['Sezar', '1 porsiya'], ['Olivye', '1 porsiya']]],
  ['Non va somsa', [['Tandir non', '1 dona'], ['Go‘shtli somsa', '1 dona']]],
  ['Ichimliklar', [['Ko‘k choy', '1 choynak'], ['Qora choy', '1 choynak'], ['Kompot', '1 litr'], ['Coca-Cola', '0.5 litr'], ['Suv', '0.5 litr']]],
  ['Shirinliklar', [['Medovik', '1 bo‘lak'], ['Chizkeyk', '1 bo‘lak']]],
];

/** Tez menyu: do‘kon egasi faqat o'zida bor taomlar narxini yozadi — hammasi birdan qo'shiladi. have — menyuda bor nomlar */
/** v — tanlangan vaqt, other — "Boshqa" katagi. Qatorda yo'q bo'lsa — umumiy vaqt */
interface Prep { v: string; other: boolean }

export function QuickMenu({ storeId, storePrep, have, onClose, onDone }: { storeId: string; storePrep: number | null; have: string[]; onClose: () => void; onDone: () => void }) {
  const { toast, ask } = useApp();
  const dk = 'menyu_' + storeId;
  const [price, setPrice] = useState<Record<string, number | null>>(() => readDraft(dk) || {});
  const [stock, setStock] = useState('50');
  const [mode, setMode] = useState<StockMode>('KUNLIK');
  const left = Math.round(Number(stock)) || 0;
  const tk = 'menyu_vaqt_' + storeId;
  const [times, setTimes] = useState<{ all: Prep; own: Record<string, Prep> }>(() => readDraft(tk) || { all: { v: '', other: false }, own: {} });
  const keep = (x: { all: Prep; own: Record<string, Prep> }) => { setTimes(x); writeDraft(tk, x); };
  const setOwn = (n: string, t: Prep | null) => { const own = { ...times.own }; if (t) own[n] = t; else delete own[n]; keep({ ...times, own }); };
  const prepFor = (n: string) => { const t = times.own[n] || times.all; return readPrep(t.v, t.other); };
  const [busy, setBusy] = useState(false);
  const ids = useRef<Record<string, string>>({});
  const had = new Set(have.map((x) => x.trim().toLowerCase()));
  const groups = DISHES.map(([c, l]) => [c, l.filter(([n]) => !had.has(n.toLowerCase()))] as const).filter(([, l]) => l.length);
  const rows = groups.flatMap(([category, l]) => l.filter(([n]) => price[n]).map(([name, unit]) => ({ store_id: storeId, category, name, unit, price: price[name] as number, stock_mode: mode, stock: mode === 'CHEKSIZ' ? 1 : left, ...(mode === 'KUNLIK' ? { daily_stock: left } : {}), prep_minutes: prepFor(name).value })));
  const set = (n: string, v: number | null) => setPrice((p) => { const x = { ...p, [n]: v }; writeDraft(dk, x); return x; });
  const save = async () => {
    if (!rows.length) { toast('Kamida bitta mahsulot narxini yozing', 'error'); return; }
    if (mode !== 'CHEKSIZ' && !left) { toast('Har mahsulotdan nechta borligini yozing', 'error'); return; }
    const bad = rows.find((r) => !prepFor(r.name).ok);
    if (bad) { toast(bad.name + ': ' + tr(PREP_ERR).toLowerCase(), 'error'); return; }
    const odd = askPrice(rows) || (rows.some((r) => r.price > BIG_PRICE) ? tf('{0} narxi {1}. To‘g‘rimi?', rows.find((r) => r.price > BIG_PRICE)!.name, fmt(rows.find((r) => r.price > BIG_PRICE)!.price)) : '');
    if (odd && !(await ask(odd, 'Ha, to‘g‘ri'))) return;
    setBusy(true);
    const ready = rows.map((r) => ({ ...r, id: (ids.current[r.name] ??= uuid()) })); // qayta bosilsa ham o'sha raqamlar: ikki marta qo'shilmaydi
    const { error } = await supabase.from('products').insert(ready);
    const saved = !error || (await alreadySaved(ready.map((r) => r.id), error));
    setBusy(false);
    if (error && !saved) { toast(errText(error), 'error'); return; }
    clearDraft(dk); clearDraft(tk);
    toast(tf('{0} ta mahsulot qo‘shildi. Endi rasm qo‘ying', rows.length));
    onDone();
  };
  const common = prepLabel(readPrep(times.all.v, times.all.other).value ?? storePrep);
  return (
    <Modal open onClose={onClose} wide>
      <div className="col g-4">
        <ModalHead title="Tez qo‘shish" sub="O‘zingizda bor mahsulotning narxini yozing. Bo‘sh qolgani qo‘shilmaydi" onClose={onClose} />
        <StockPick id="qm-stock" mode={mode} value={stock} onChange={(m, v) => { setMode(m); setStock(v); }} />
        <div><span className="field-label">Tayyor bo‘lish vaqti: hammasiga (ixtiyoriy)</span>
          <PrepPick id="qm-prep" value={times.all.v} other={times.all.other} onChange={(v, other) => keep({ ...times, all: { v, other } })} hint="Narx yozgan mahsulotingiz ostida uning vaqtini alohida o‘zgartirasiz" /></div>
        {groups.map(([c, l]) => (
          <div key={c} className="qm">
            <strong>{c}</strong>
            {l.map(([n, u]) => (
              <div key={n} className="qm-item"><label className={'qm-row' + (price[n] ? ' on' : '')}><span>{n}<small>{u}</small></span><MoneyInput value={price[n] ?? null} onChange={(v) => set(n, v)} placeholder="Narxi" label={tf('{0} narxi', n)} /></label>
                {price[n] ? (
                  <div className="qm-time">
                    <select className="select" aria-label={tf('{0} tayyor bo‘lish vaqti', n)} value={times.own[n] ? (times.own[n].other ? 'x' : times.own[n].v) : ''}
                      onChange={(e) => setOwn(n, e.target.value === '' ? null : e.target.value === 'x' ? { v: '', other: true } : { v: e.target.value, other: false })}>
                      <option value="">{tj('Umumiy vaqt{0}', common ? ': ' + common : '')}</option>
                      {PREP_CHOICES.map((m) => <option key={m} value={m}>{m ? tf('{0} daqiqa', m) : 'Tayyor turadi'}</option>)}
                      <option value="x">Boshqa</option>
                    </select>
                    {times.own[n]?.other && <PrepInput value={times.own[n].v} onChange={(v) => setOwn(n, { v, other: true })} label={tf('{0} necha daqiqa (1–180)', n)} />}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        ))}
        <div className="qm-bar">
          <span className="hint">{rows.length ? tf('{0} ta mahsulot, {1}dan', rows.length, fmt(Math.min(...rows.map((r) => r.price)))) : 'Hali narx yozilmadi'}</span>
          <button type="button" className="btn btn-primary" disabled={busy || !rows.length} onClick={save}>{busy ? 'Qo‘shilmoqda...' : 'Do‘konga qo‘shish'}</button>
        </div>
      </div>
    </Modal>
  );
}

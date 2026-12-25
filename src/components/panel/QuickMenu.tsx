'use client';

import { useState } from 'react';
import { useApp } from '@/lib/app';
import { fmt } from '@/lib/format';
import { errText, supabase } from '@/lib/supabase';
import { clearDraft, readDraft, writeDraft } from '@/lib/resume';
import { PREP_CHOICES, PREP_ERR, prepLabel, readPrep } from '@/lib/prep';
import { MoneyInput } from '../MoneyInput';
import { PrepInput, PrepPick } from '../PrepPick';
import { Modal, ModalHead } from '../ui';

const DISHES: [string, [string, string][]][] = [
  ['Birinchi taomlar', [['Sho‘rva', '1 portsiya'], ['Mastava', '1 portsiya'], ['Lag‘mon', '1 portsiya'], ['Chuchvara', '1 portsiya']]],
  ['Ikkinchi taomlar', [['Osh', '1 portsiya'], ['Manti', '1 portsiya'], ['Qovurma lag‘mon', '1 portsiya'], ['Norin', '1 portsiya'], ['Jiz', '1 portsiya'], ['Dimlama', '1 portsiya']]],
  ['Kaboblar', [['Mol go‘shtli shashlik', '1 six'], ['Qo‘y go‘shtli shashlik', '1 six'], ['Qiyma kabob', '1 six'], ['Tovuq shashlik', '1 six']]],
  ['Fast food', [['Lavash', '1 dona'], ['Burger', '1 dona'], ['Hot-dog', '1 dona'], ['Kartoshka fri', '1 portsiya']]],
  ['Pitsa', [['Margarita', '1 dona'], ['Pepperoni', '1 dona']]],
  ['Salatlar', [['Achichuk', '1 portsiya'], ['Sezar', '1 portsiya'], ['Olivye', '1 portsiya']]],
  ['Non va somsa', [['Tandir non', '1 dona'], ['Go‘shtli somsa', '1 dona']]],
  ['Ichimliklar', [['Ko‘k choy', '1 choynak'], ['Qora choy', '1 choynak'], ['Kompot', '1 litr'], ['Coca-Cola', '0.5 litr'], ['Suv', '0.5 litr']]],
  ['Shirinliklar', [['Medovik', '1 bo‘lak'], ['Chizkeyk', '1 bo‘lak']]],
];

/** Tez menyu: kafe egasi faqat o'zida bor taomlar narxini yozadi — hammasi birdan qo'shiladi. have — menyuda bor nomlar */
/** v — tanlangan vaqt, other — "Boshqa" katagi. Qatorda yo'q bo'lsa — umumiy vaqt */
interface Prep { v: string; other: boolean }

export function QuickMenu({ storeId, storePrep, have, onClose, onDone }: { storeId: string; storePrep: number | null; have: string[]; onClose: () => void; onDone: () => void }) {
  const { toast } = useApp();
  const dk = 'menyu_' + storeId;
  const [price, setPrice] = useState<Record<string, number | null>>(() => readDraft(dk) || {});
  const [stock, setStock] = useState<number | null>(50);
  const tk = 'menyu_vaqt_' + storeId;
  const [times, setTimes] = useState<{ all: Prep; own: Record<string, Prep> }>(() => readDraft(tk) || { all: { v: '', other: false }, own: {} });
  const keep = (x: { all: Prep; own: Record<string, Prep> }) => { setTimes(x); writeDraft(tk, x); };
  const setOwn = (n: string, t: Prep | null) => { const own = { ...times.own }; if (t) own[n] = t; else delete own[n]; keep({ ...times, own }); };
  const prepFor = (n: string) => { const t = times.own[n] || times.all; return readPrep(t.v, t.other); };
  const [busy, setBusy] = useState(false);
  const had = new Set(have.map((x) => x.trim().toLowerCase()));
  const groups = DISHES.map(([c, l]) => [c, l.filter(([n]) => !had.has(n.toLowerCase()))] as const).filter(([, l]) => l.length);
  const rows = groups.flatMap(([category, l]) => l.filter(([n]) => price[n]).map(([name, unit]) => ({ store_id: storeId, category, name, unit, price: price[name] as number, stock: stock ?? 0, prep_minutes: prepFor(name).value })));
  const set = (n: string, v: number | null) => setPrice((p) => { const x = { ...p, [n]: v }; writeDraft(dk, x); return x; });
  const save = async () => {
    if (!rows.length) { toast('Kamida bitta taom narxini yozing', 'error'); return; }
    if (!stock) { toast('Har taomdan nechta borligini yozing', 'error'); return; }
    const bad = rows.find((r) => !prepFor(r.name).ok);
    if (bad) { toast(bad.name + ': ' + PREP_ERR.toLowerCase(), 'error'); return; }
    setBusy(true);
    const { error } = await supabase.from('products').insert(rows);
    setBusy(false);
    if (error) { toast(errText(error), 'error'); return; }
    clearDraft(dk); clearDraft(tk);
    toast(rows.length + ' ta taom qo‘shildi. Endi rasm qo‘ying');
    onDone();
  };
  const common = prepLabel(readPrep(times.all.v, times.all.other).value ?? storePrep);
  return (
    <Modal open onClose={onClose} wide>
      <div className="col g-4">
        <ModalHead title="Tez menyu" sub="O‘zingizda bor taomning narxini yozing. Bo‘sh qolgani qo‘shilmaydi" onClose={onClose} />
        <div><label className="field-label" htmlFor="qm-stock">Bugun har biridan nechta bor</label><MoneyInput id="qm-stock" value={stock} onChange={setStock} label="Har biridan nechta" /></div>
        <div><span className="field-label">Tayyor bo‘lish vaqti: hammasiga (ixtiyoriy)</span>
          <PrepPick id="qm-prep" value={times.all.v} other={times.all.other} onChange={(v, other) => keep({ ...times, all: { v, other } })} hint="Narx yozgan taomingiz ostida uning vaqtini alohida o‘zgartirasiz" /></div>
        {groups.map(([c, l]) => (
          <div key={c} className="qm">
            <strong>{c}</strong>
            {l.map(([n, u]) => (
              <div key={n} className="qm-item"><label className={'qm-row' + (price[n] ? ' on' : '')}><span>{n}<small>{u}</small></span><MoneyInput value={price[n] ?? null} onChange={(v) => set(n, v)} placeholder="Narxi" label={n + ' narxi'} /></label>
                {price[n] ? (
                  <div className="qm-time">
                    <select className="select" aria-label={n + ' tayyor bo‘lish vaqti'} value={times.own[n] ? (times.own[n].other ? 'x' : times.own[n].v) : ''}
                      onChange={(e) => setOwn(n, e.target.value === '' ? null : e.target.value === 'x' ? { v: '', other: true } : { v: e.target.value, other: false })}>
                      <option value="">Umumiy vaqt{common ? ': ' + common : ''}</option>
                      {PREP_CHOICES.map((m) => <option key={m} value={m}>{m ? m + ' daqiqa' : 'Tayyor turadi'}</option>)}
                      <option value="x">Boshqa</option>
                    </select>
                    {times.own[n]?.other && <PrepInput value={times.own[n].v} onChange={(v) => setOwn(n, { v, other: true })} label={n + ' necha daqiqa (1–180)'} />}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        ))}
        <div className="qm-bar">
          <span className="hint">{rows.length ? rows.length + ' ta taom, ' + fmt(Math.min(...rows.map((r) => r.price))) + 'dan' : 'Hali narx yozilmadi'}</span>
          <button type="button" className="btn btn-primary" disabled={busy || !rows.length} onClick={save}>{busy ? 'Qo‘shilmoqda...' : 'Menyuga qo‘shish'}</button>
        </div>
      </div>
    </Modal>
  );
}

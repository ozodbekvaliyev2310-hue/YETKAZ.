'use client';

import { useState } from 'react';
import { useApp } from '@/lib/app';
import { fmt } from '@/lib/format';
import { errText, supabase } from '@/lib/supabase';
import { clearDraft, readDraft, writeDraft } from '@/lib/resume';
import { MoneyInput } from '../StoreForm';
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
export function QuickMenu({ storeId, have, onClose, onDone }: { storeId: string; have: string[]; onClose: () => void; onDone: () => void }) {
  const { toast } = useApp();
  const dk = 'menyu_' + storeId;
  const [price, setPrice] = useState<Record<string, number | null>>(() => readDraft(dk) || {});
  const [stock, setStock] = useState<number | null>(50);
  const [busy, setBusy] = useState(false);
  const had = new Set(have.map((x) => x.trim().toLowerCase()));
  const groups = DISHES.map(([c, l]) => [c, l.filter(([n]) => !had.has(n.toLowerCase()))] as const).filter(([, l]) => l.length);
  const rows = groups.flatMap(([category, l]) => l.filter(([n]) => price[n]).map(([name, unit]) => ({ store_id: storeId, category, name, unit, price: price[name] as number, stock: stock ?? 0 })));
  const set = (n: string, v: number | null) => setPrice((p) => { const x = { ...p, [n]: v }; writeDraft(dk, x); return x; });
  const save = async () => {
    if (!rows.length) { toast('Kamida bitta taom narxini yozing', 'error'); return; }
    if (!stock) { toast('Har taomdan nechta borligini yozing', 'error'); return; }
    setBusy(true);
    const { error } = await supabase.from('products').insert(rows);
    setBusy(false);
    if (error) { toast(errText(error), 'error'); return; }
    clearDraft(dk);
    toast(rows.length + ' ta taom qo‘shildi. Endi rasm qo‘ying');
    onDone();
  };
  return (
    <Modal open onClose={onClose} wide>
      <div className="col g-4">
        <ModalHead title="Tez menyu" sub="O‘zingizda bor taomning narxini yozing. Bo‘sh qolgani qo‘shilmaydi" onClose={onClose} />
        <div><label className="field-label" htmlFor="qm-stock">Bugun har biridan nechta bor</label><MoneyInput id="qm-stock" value={stock} onChange={setStock} label="Har biridan nechta" /></div>
        {groups.map(([c, l]) => (
          <div key={c} className="qm">
            <strong>{c}</strong>
            {l.map(([n, u]) => (
              <label key={n} className={'qm-row' + (price[n] ? ' on' : '')}><span>{n}<small>{u}</small></span><MoneyInput value={price[n] ?? null} onChange={(v) => set(n, v)} placeholder="Narxi" label={n + ' narxi'} /></label>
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

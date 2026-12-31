'use client';

import { tj } from '@/lib/i18n';
import { useEffect, useState } from 'react';
import { fmt } from '@/lib/format';
import { pickOf, type Picked } from '@/lib/options';
import type { Product } from '@/lib/types';
import { TIcon } from './Icons';
import { Stepper } from './ui';

/** Mijoz tanlovi: bitta porsiya (albatta), qo'shimchalar (xohlagancha), nechta */
export function OptionPick({ p, left, onAdd }: { p: Product; left: number; onAdd: (v: Picked, qty: number) => void }) {
  const [v, setV] = useState<Picked>({ variant: null, extras: [] });
  const [qty, setQty] = useState(1);
  const n = Math.max(1, Math.min(qty, left));
  useEffect(() => { setV({ variant: null, extras: [] }); setQty(1); }, [p.id]);
  const cur = pickOf(p, v);
  const flip = (name: string) => setV((x) => ({ ...x, extras: x.extras.includes(name) ? x.extras.filter((e) => e !== name) : [...x.extras, name] }));
  return (
    <div className="col g-3">
      {!!p.variants?.length && (
        <div role="radiogroup" aria-label="Porsiya">
          <span className="opt-h">Porsiyani tanlang</span>
          {p.variants.map((o) => (
            <button key={o.name} type="button" role="radio" aria-checked={v.variant === o.name} className={'dp-row' + (v.variant === o.name ? ' on' : '')} onClick={() => setV({ ...v, variant: o.name })}>
              <span className="dp-dot">{v.variant === o.name && <TIcon name="check" size={13} sw={3} />}</span><span className="dp-name">{o.name}</span><strong className="tabular">{fmt(o.price)}</strong>
            </button>
          ))}
        </div>
      )}
      {!!p.extras?.length && (
        <div role="group" aria-label="Qo‘shimchalar">
          <span className="opt-h">{tj('Qo‘shimchalar {0}', <small>ixtiyoriy</small>)}</span>
          {p.extras.map((o) => { const on = v.extras.includes(o.name); return (
            <button key={o.name} type="button" role="checkbox" aria-checked={on} className={'dp-row' + (on ? ' on' : '')} onClick={() => flip(o.name)}>
              <span className="dp-dot sq">{on && <TIcon name="check" size={13} sw={3} />}</span><span className="dp-name">{o.name}</span><strong className="tabular">{o.price ? '+' + fmt(o.price) : 'Bepul'}</strong>
            </button>); })}
        </div>
      )}
      <div className="opt-foot">
        <Stepper qty={n} onMinus={() => setQty(Math.max(1, n - 1))} onPlus={() => setQty(Math.min(left, n + 1))} />
        <button type="button" className="btn btn-primary" disabled={!cur || left <= 0} onClick={() => { if (cur) onAdd({ variant: v.variant, extras: cur.extras }, n); }}>
          {left <= 0 ? 'Boshqa qolmagan' : !cur ? 'Porsiyani tanlang' : <><span>Savatga</span><b className="tabular nowrap">{fmt(cur.price * n)}</b></>}
        </button>
      </div>
    </div>
  );
}

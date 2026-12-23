'use client';

import { useApp } from '@/lib/app';
import { fmt } from '@/lib/format';
import type { DeliveryArea } from '@/lib/types';

/** Qayerlarga yetkaziladi va har birining narxi — aniq ro'yxat. mine — mijozning tumani (ajratib ko'rsatiladi) */
export function DeliveryList({ fee, freeFrom, areas, mine }: { fee: number | null; freeFrom: number | null; areas: DeliveryArea[]; mine?: number | null }) {
  const { regions, districts } = useApp();
  const by = new Map(districts.map((d) => [d.id, d]));
  const groups = regions.map((r) => ({ r, list: areas.filter((a) => by.get(a.district_id)?.region_id === r.id) })).filter((g) => g.list.length);
  const price = (f: number | null) => (f === null ? 'narx yozilmagan' : f ? fmt(f) : 'Bepul');
  return (
    <div className="dl-sum">
      {groups.map(({ r, list }) => (
        <div key={r.id}>
          <span className="dl-sum-reg">{r.name}</span>
          {list.map((a) => {
            const f = a.fee ?? fee;
            return (
              <div key={a.district_id} className={'dl-sum-row' + (mine === a.district_id ? ' mine' : '')}>
                <span>{by.get(a.district_id)?.name}{a.mfys?.length ? <small>{a.mfys.map((m) => m.name + (m.fee !== null && m.fee !== f ? ' — ' + price(m.fee) : '')).join(', ')}</small> : null}</span>
                <strong className={'tabular' + (f === null ? ' miss' : '')}>{price(f)}</strong>
              </div>
            );
          })}
        </div>
      ))}
      {freeFrom ? <span className="dl-sum-free">{fmt(freeFrom)} va undan ko‘p buyurtmada yetkazish bepul</span> : null}
    </div>
  );
}

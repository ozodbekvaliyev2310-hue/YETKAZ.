import { tj } from '@/lib/i18n';
import { fmt } from '@/lib/format';
import { productArt } from '@/lib/art';
import type { OrderItem } from '@/lib/types';
import { Img } from './ui';

/** Buyurtmadagi mahsulotlar: rasmi, nomi, nechta va narxi — hamma panelda bir xil */
export function OrderItems({ items, compact, prices = true }: { items: OrderItem[] | undefined; compact?: boolean; prices?: boolean }) {
  if (!items?.length) return null;
  return (
    <ul className={'oi' + (compact ? ' oi-sm' : '')}>
      {items.map((it) => (
        <li key={it.id}>
          <Img small src={it.image_url} alt={it.name} fallback={productArt(it.base_name || it.name, '')} className="oi-img" />
          <div className="oi-t"><strong>{it.name}</strong>{prices && <span className="tabular">{it.qty} × {fmt(it.price)}</span>}</div>
          {prices ? <strong className="oi-sum tabular">{fmt(it.price * it.qty)}</strong> : <span className="oi-qty tabular">{tj('{0} ta', it.qty)}</span>}
        </li>
      ))}
    </ul>
  );
}

/** Ro'yxat qatorida: 4 tagacha kichik rasm */
export function OrderThumbs({ items }: { items: OrderItem[] | undefined }) {
  if (!items?.length) return null;
  return (
    <span className="oi-th">
      {items.slice(0, 4).map((it) => <Img key={it.id} small src={it.image_url} alt="" fallback={productArt(it.base_name || it.name, '')} />)}
      {items.length > 4 && <i className="tabular">+{items.length - 4}</i>}
    </span>
  );
}

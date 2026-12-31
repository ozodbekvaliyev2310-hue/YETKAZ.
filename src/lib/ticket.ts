import { tf, tr } from '@/lib/i18n';
import { orderNo, PAY_LABEL, PAY_STATUS_LABEL, dateTimeLabel, fmt, prettyPhone } from './format';
import type { Order } from './types';

const PAPER_KEY = 'yetkaz_ticket_mm_v1';
export type Paper = 58 | 80;
export function getPaper(): Paper {
  try { return window.localStorage.getItem(PAPER_KEY) === '58' ? 58 : 80; } catch { return 80; }
}
export function setPaper(mm: Paper) { try { window.localStorage.setItem(PAPER_KEY, String(mm)); } catch { /* */ } }

function el(tag: string, cls: string, text?: string): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = tr(text); // matn sifatida — mijoz yozgan narsa kod bo'lib ishlamaydi
  return e;
}

let cleanup: (() => void) | null = null;

/** Oshxona cheki: 58 yoki 80 mm chek printer (oddiy printerda ham chiqadi) */
export function printTicket(o: Order, mm: Paper = getPaper()) {
  cleanup?.();
  const root = el('div', 'ticket');
  root.style.width = (mm === 58 ? 48 : 72) + 'mm';
  root.append(
    el('div', 'tk-store', o.store_name),
    el('div', 'tk-id', orderNo(o.id)),
    ...(o.pickup ? [el('div', 'tk-b tk-c', 'OLIB KETISH')] : []),
    el('div', 'tk-c', dateTimeLabel(o.created_at)),
    el('hr', ''),
  );
  (o.order_items || []).forEach((i) => {
    const r = el('div', 'tk-item');
    r.append(el('strong', '', i.qty + ' ×'), el('span', '', i.name));
    root.append(r);
  });
  if (o.comment) root.append(el('hr', ''), el('div', 'tk-note', tf('Izoh: {0}', o.comment)));
  root.append(el('hr', ''));
  const row = (a: string, b: string, big = false) => { const r = el('div', 'tk-row' + (big ? ' big' : '')); r.append(el('span', '', a), el('span', '', b)); root.append(r); };
  row('Mahsulotlar', fmt(o.subtotal));
  if (o.discount > 0) row(o.bonus_pct ? tf('Bonus {0}%', o.bonus_pct) : 'Chegirma', '-' + fmt(o.discount));
  if (!o.pickup) row('Yetkazish', o.delivery_fee ? fmt(o.delivery_fee) : 'Bepul');
  if (o.service_fee > 0) row('Xizmat haqi', fmt(o.service_fee));
  row('JAMI', fmt(o.total), true);
  root.append(
    el('div', 'tk-c', tr(PAY_LABEL[o.payment_method]) + ' • ' + tr(PAY_STATUS_LABEL[o.payment_status])),
    el('hr', ''),
    el('div', 'tk-b', o.customer_name + ', ' + prettyPhone(o.customer_phone)),
    el('div', '', o.pickup ? 'Mijoz o‘zi olib ketadi' : [o.district, o.mfy, o.address].filter(Boolean).join(', ') + (o.landmark ? ' (' + o.landmark + ')' : '')),
    el('div', 'tk-c tk-foot', 'YETKAZGO'),
  );
  const page = document.createElement('style');
  page.textContent = '@page{size:' + mm + 'mm auto;margin:3mm}';
  document.head.append(page);
  document.body.append(root);
  document.body.classList.add('print-ticket');
  const drop = () => {
    root.remove(); page.remove(); window.removeEventListener('afterprint', done);
    if (cleanup === drop) { cleanup = null; document.body.classList.remove('print-ticket'); }
  };
  // ba'zi telefonlarda "afterprint" chop oynasi ochilishi bilan keladi — chek yo'qolib qolmasligi uchun biroz kutamiz
  const done = () => { setTimeout(drop, 1500); };
  cleanup = drop;
  window.addEventListener('afterprint', done);
  window.print();
}

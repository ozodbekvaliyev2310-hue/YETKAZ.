// =====================================================================
// YETKAZGO — Payme Merchant API (JSON-RPC) uchun Supabase Edge Function
// Deploy:  supabase functions deploy payme --no-verify-jwt
// Secret:  supabase secrets set PAYME_KEY=<kassa kaliti>
// Payme kabinetida endpoint: https://<project>.supabase.co/functions/v1/payme
// Hisob maydoni (account) nomi: order_id
// =====================================================================
import { createClient } from 'npm:@supabase/supabase-js@2';

const PAYME_KEY = Deno.env.get('PAYME_KEY') ?? '';
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});

const TIMEOUT_MS = 43_200_000; // 12 soat

type Json = Record<string, unknown>;

const msg = (uz: string, ru: string, en: string) => ({ uz, ru, en });
const E = {
  auth: { code: -32504, message: msg('Avtorizatsiya xatosi', 'Ошибка авторизации', 'Authorization error') },
  method: { code: -32601, message: msg('Metod topilmadi', 'Метод не найден', 'Method not found') },
  parse: { code: -32700, message: msg('JSON xato', 'Ошибка парсинга', 'Parse error') },
  amount: { code: -31001, message: msg('Summa noto‘g‘ri', 'Неверная сумма', 'Incorrect amount') },
  notFound: { code: -31050, message: msg('Buyurtma topilmadi', 'Заказ не найден', 'Order not found'), data: 'order_id' },
  orderState: { code: -31051, message: msg('Buyurtmani to‘lab bo‘lmaydi', 'Заказ нельзя оплатить', 'Order cannot be paid'), data: 'order_id' },
  busy: { code: -31052, message: msg('Buyurtma boshqa tranzaksiyada', 'Заказ ожидает другую оплату', 'Order is busy'), data: 'order_id' },
  txNotFound: { code: -31003, message: msg('Tranzaksiya topilmadi', 'Транзакция не найдена', 'Transaction not found') },
  cantPerform: { code: -31008, message: msg('Amalni bajarib bo‘lmaydi', 'Невозможно выполнить операцию', 'Unable to perform') },
  cantCancel: { code: -31007, message: msg('Bekor qilib bo‘lmaydi', 'Невозможно отменить', 'Unable to cancel') },
};

class RpcError extends Error {
  constructor(public err: { code: number; message: unknown; data?: string }) { super(String(err.code)); }
}

function reply(id: unknown, body: Json) {
  return new Response(JSON.stringify({ jsonrpc: '2.0', id, ...body }), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function checkAuth(req: Request): boolean {
  const h = req.headers.get('Authorization') ?? '';
  if (!h.startsWith('Basic ') || !PAYME_KEY) return false;
  try {
    const [login, key] = atob(h.slice(6)).split(':');
    return login === 'Paycom' && key === PAYME_KEY;
  } catch { return false; }
}

interface OrderRow { id: number; total: number; status: string; payment_method: string; payment_status: string }
interface PayRow {
  id: number; provider_txn_id: string; order_id: number; amount_tiyin: number; state: number; reason: number | null;
  create_time: number; perform_time: number; cancel_time: number;
}

async function getOrder(account: Json | undefined): Promise<OrderRow> {
  const raw = account?.order_id;
  const id = Number(raw);
  if (!raw || !Number.isInteger(id)) throw new RpcError(E.notFound);
  const { data } = await db.from('orders').select('id,total,status,payment_method,payment_status').eq('id', id).maybeSingle();
  if (!data) throw new RpcError(E.notFound);
  return data as OrderRow;
}

function validateOrder(o: OrderRow, amount: number) {
  if (o.payment_method !== 'PAYME' || o.status !== 'AWAITING_PAYMENT' || o.payment_status !== 'PENDING') throw new RpcError(E.orderState);
  if (Math.round(o.total * 100) !== Math.round(amount)) throw new RpcError(E.amount);
}

async function getTx(id: unknown): Promise<PayRow> {
  const { data } = await db.from('payments').select('*').eq('provider', 'PAYME').eq('provider_txn_id', String(id)).maybeSingle();
  if (!data) throw new RpcError(E.txNotFound);
  return data as PayRow;
}

async function cancelTx(tx: PayRow, reason: number, wasPaid: boolean): Promise<PayRow> {
  const cancel_time = Date.now();
  const state = wasPaid ? -2 : -1;
  await db.from('payments').update({ state, reason, cancel_time }).eq('id', tx.id);
  await db.rpc('payment_mark_cancelled', { p_order: tx.order_id, p_was_paid: wasPaid });
  return { ...tx, state, reason, cancel_time };
}

const methods: Record<string, (p: Json) => Promise<Json>> = {
  async CheckPerformTransaction(p) {
    const o = await getOrder(p.account as Json);
    validateOrder(o, Number(p.amount));
    return { allow: true };
  },

  async CreateTransaction(p) {
    const existing = await db.from('payments').select('*').eq('provider', 'PAYME').eq('provider_txn_id', String(p.id)).maybeSingle();
    if (existing.data) {
      const tx = existing.data as PayRow;
      if (tx.state !== 1) throw new RpcError(E.cantPerform);
      if (Date.now() - tx.create_time > TIMEOUT_MS) { await cancelTx(tx, 4, false); throw new RpcError(E.cantPerform); }
      return { create_time: tx.create_time, transaction: String(tx.id), state: tx.state };
    }
    const o = await getOrder(p.account as Json);
    validateOrder(o, Number(p.amount));
    const other = await db.from('payments').select('id').eq('provider', 'PAYME').eq('order_id', o.id).eq('state', 1).limit(1);
    if (other.data && other.data.length) throw new RpcError(E.busy);
    const create_time = Number(p.time) || Date.now();
    const { data, error } = await db.from('payments').insert({
      provider: 'PAYME', provider_txn_id: String(p.id), order_id: o.id, amount_tiyin: Number(p.amount), state: 1, create_time,
    }).select('*').single();
    if (error || !data) throw new RpcError(E.cantPerform);
    return { create_time, transaction: String((data as PayRow).id), state: 1 };
  },

  async PerformTransaction(p) {
    const tx = await getTx(p.id);
    if (tx.state === 2) return { transaction: String(tx.id), perform_time: tx.perform_time, state: 2 };
    if (tx.state !== 1) throw new RpcError(E.cantPerform);
    if (Date.now() - tx.create_time > TIMEOUT_MS) { await cancelTx(tx, 4, false); throw new RpcError(E.cantPerform); }
    const perform_time = Date.now();
    await db.from('payments').update({ state: 2, perform_time }).eq('id', tx.id);
    const { error } = await db.rpc('payment_mark_paid', { p_order: tx.order_id });
    if (error) throw new RpcError(E.cantPerform);
    return { transaction: String(tx.id), perform_time, state: 2 };
  },

  async CancelTransaction(p) {
    const tx = await getTx(p.id);
    if (tx.state === -1 || tx.state === -2) return { transaction: String(tx.id), cancel_time: tx.cancel_time, state: tx.state };
    if (tx.state === 2) {
      const { data: o } = await db.from('orders').select('status').eq('id', tx.order_id).single();
      if (o && (o.status === 'YETKAZILDI' || o.status === 'ON_THE_WAY')) throw new RpcError(E.cantCancel);
    }
    const c = await cancelTx(tx, Number(p.reason) || 0, tx.state === 2);
    return { transaction: String(c.id), cancel_time: c.cancel_time, state: c.state };
  },

  async CheckTransaction(p) {
    const tx = await getTx(p.id);
    return {
      create_time: tx.create_time, perform_time: tx.perform_time, cancel_time: tx.cancel_time,
      transaction: String(tx.id), state: tx.state, reason: tx.reason,
    };
  },

  async GetStatement(p) {
    const { data } = await db.from('payments').select('*').eq('provider', 'PAYME')
      .gte('create_time', Number(p.from)).lte('create_time', Number(p.to)).order('create_time');
    return {
      transactions: ((data as PayRow[]) || []).map((t) => ({
        id: t.provider_txn_id, time: t.create_time, amount: t.amount_tiyin, account: { order_id: String(t.order_id) },
        create_time: t.create_time, perform_time: t.perform_time, cancel_time: t.cancel_time,
        transaction: String(t.id), state: t.state, reason: t.reason,
      })),
    };
  },
};

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  let body: { id?: unknown; method?: string; params?: Json };
  try { body = await req.json(); } catch { return reply(null, { error: E.parse }); }
  const id = body.id ?? null;
  if (!checkAuth(req)) return reply(id, { error: E.auth });
  const fn = body.method ? methods[body.method] : undefined;
  if (!fn) return reply(id, { error: E.method });
  try {
    return reply(id, { result: await fn(body.params ?? {}) });
  } catch (e) {
    if (e instanceof RpcError) return reply(id, { error: e.err });
    console.error(e);
    return reply(id, { error: { code: -32400, message: msg('Ichki xato', 'Внутренняя ошибка', 'Internal error') } });
  }
});

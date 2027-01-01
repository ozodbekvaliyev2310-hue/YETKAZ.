// =====================================================================
// YETKAZGO — Click SHOP API (Prepare / Complete) uchun Supabase Edge Function
// Deploy:  supabase functions deploy click --no-verify-jwt
// Secret:  supabase secrets set CLICK_SECRET_KEY=<secret> CLICK_SERVICE_ID=<service_id>
// Click kabinetida Prepare URL ham, Complete URL ham:
//   https://<project>.supabase.co/functions/v1/click
// =====================================================================
import { createClient } from 'npm:@supabase/supabase-js@2';
import { createHash } from 'node:crypto';

const SECRET = Deno.env.get('CLICK_SECRET_KEY') ?? '';
const SERVICE_ID = Deno.env.get('CLICK_SERVICE_ID') ?? '';
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});

function md5(s: string): string {
  return createHash('md5').update(s, 'utf8').digest('hex');
}

function out(body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
}

interface PayRow { id: number; provider_txn_id: string; order_id: number; state: number }

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });

  let f: URLSearchParams;
  try {
    const ct = req.headers.get('content-type') ?? '';
    if (ct.includes('application/json')) {
      const j = await req.json();
      f = new URLSearchParams(Object.entries(j).map(([k, v]) => [k, String(v)]));
    } else {
      f = new URLSearchParams(await req.text());
    }
  } catch {
    return out({ error: -8, error_note: 'Error in request from click' });
  }

  const click_trans_id = f.get('click_trans_id') ?? '';
  const service_id = f.get('service_id') ?? '';
  const merchant_trans_id = f.get('merchant_trans_id') ?? '';
  const merchant_prepare_id = f.get('merchant_prepare_id') ?? '';
  const amount = f.get('amount') ?? '';
  const action = f.get('action') ?? '';
  const errorParam = Number(f.get('error') ?? '0');
  const sign_time = f.get('sign_time') ?? '';
  const sign_string = (f.get('sign_string') ?? '').toLowerCase();

  const base = { click_trans_id, merchant_trans_id };

  if (!click_trans_id || !service_id || !merchant_trans_id || !amount || (action !== '0' && action !== '1') || !sign_time) {
    return out({ ...base, error: -8, error_note: 'Error in request from click' });
  }
  if (!SECRET || (SERVICE_ID && service_id !== SERVICE_ID)) {
    return out({ ...base, error: -1, error_note: 'SIGN CHECK FAILED!' });
  }

  const expected = action === '0'
    ? md5(click_trans_id + service_id + SECRET + merchant_trans_id + amount + action + sign_time)
    : md5(click_trans_id + service_id + SECRET + merchant_trans_id + merchant_prepare_id + amount + action + sign_time);
  if (expected !== sign_string) return out({ ...base, error: -1, error_note: 'SIGN CHECK FAILED!' });

  const orderId = Number(merchant_trans_id);
  if (!Number.isInteger(orderId)) return out({ ...base, error: -5, error_note: 'Order does not exist' });
  const { data: order } = await db.from('orders').select('id,total,status,payment_method,payment_status').eq('id', orderId).maybeSingle();
  if (!order) return out({ ...base, error: -5, error_note: 'Order does not exist' });
  if (order.payment_status === 'KARTA_KELDI') return out({ ...base, error: -4, error_note: 'Already paid' });
  if (order.status === 'BEKOR' || order.status === 'RAD_ETILDI') return out({ ...base, error: -9, error_note: 'Transaction cancelled' });
  if (order.payment_method !== 'CLICK') return out({ ...base, error: -5, error_note: 'Order does not exist' });
  if (Math.abs(Number(amount) - Number(order.total)) > 0.009) return out({ ...base, error: -2, error_note: 'Incorrect parameter amount' });

  // -------- PREPARE --------
  if (action === '0') {
    const { data: ex } = await db.from('payments').select('*').eq('provider', 'CLICK').eq('provider_txn_id', click_trans_id).maybeSingle();
    let payId: number;
    if (ex) payId = (ex as PayRow).id;
    else {
      const { data, error } = await db.from('payments').insert({
        provider: 'CLICK', provider_txn_id: click_trans_id, order_id: orderId,
        amount_tiyin: Math.round(Number(amount) * 100), state: 1, create_time: Date.now(),
      }).select('id').single();
      if (error || !data) return out({ ...base, error: -7, error_note: 'Failed to update user' });
      payId = (data as { id: number }).id;
    }
    return out({ ...base, merchant_prepare_id: payId, error: 0, error_note: 'Success' });
  }

  // -------- COMPLETE --------
  const { data: pay } = await db.from('payments').select('*').eq('provider', 'CLICK')
    .eq('id', Number(merchant_prepare_id)).eq('provider_txn_id', click_trans_id).maybeSingle();
  if (!pay) return out({ ...base, error: -6, error_note: 'Transaction does not exist' });
  const p = pay as PayRow;
  if (p.state === 2) return out({ ...base, merchant_confirm_id: p.id, error: -4, error_note: 'Already paid' });
  if (p.state < 0) return out({ ...base, error: -9, error_note: 'Transaction cancelled' });

  if (errorParam < 0) {
    await db.from('payments').update({ state: -1, cancel_time: Date.now(), reason: errorParam }).eq('id', p.id);
    await db.rpc('payment_mark_cancelled', { p_order: orderId, p_was_paid: false });
    return out({ ...base, error: -9, error_note: 'Transaction cancelled' });
  }

  await db.from('payments').update({ state: 2, perform_time: Date.now() }).eq('id', p.id);
  const { error: e2 } = await db.rpc('payment_mark_paid', { p_order: orderId });
  if (e2) return out({ ...base, error: -7, error_note: 'Failed to update user' });
  return out({ ...base, merchant_confirm_id: p.id, error: 0, error_note: 'Success' });
});

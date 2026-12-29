-- 059: yetkazishga mas'ul alohida raqam; do'kon 5 daqiqada qabul qilmasa mijozga shu raqam boradi

alter table public.stores add column if not exists delivery_phone text;
alter table public.stores drop constraint if exists stores_delivery_phone_chk;
alter table public.stores add constraint stores_delivery_phone_chk check (delivery_phone is null or delivery_phone ~ '^\+998[0-9]{9}$');
grant select (delivery_phone) on public.stores to anon, authenticated;
grant update (delivery_phone) on public.stores to authenticated;
alter table public.order_rings add column if not exists slow_at timestamptz;

-- Hisob o'chirilganda bu raqam ham tozalanadi
CREATE OR REPLACE FUNCTION public.store_phone_check()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  -- hisob o'chirilganda do'kon yopiladi va raqami tozalanadi (016)
  if new.phone is distinct from old.phone and new.phone !~ '^\+998[0-9]{9}$' and not (new.phone = '' and new.status = 'BLOCKED') then
    raise exception 'Do''kon telefonini to''liq yozing: +998XXXXXXXXX' using errcode = 'P0001';
  end if;
  if new.phone = '' then new.delivery_phone := null; end if;
  return new;
end $function$;

-- Kuzatish sahifasidagi qo'ng'iroq tugmasi: mas'ul raqam, yozilmagan bo'lsa do'kon raqami
CREATE OR REPLACE FUNCTION public.track_order(p_token uuid)
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare o orders%rowtype; r json;
begin
  select * into o from orders where tracking_token = p_token;
  if not found then return null; end if;
  select json_build_object(
    'order', (select to_jsonb(x) - 'customer_id' - 'courier_id' - 'call_checked_by' - 'call_checked_name' - 'call_checked_at' - 'nag' - 'stuck_nag' from orders x where x.id = o.id),
    'items', (select coalesce(json_agg(i order by i.id), '[]'::json) from order_items i where i.order_id = o.id),
    'events', (select coalesce(json_agg(e order by e.id), '[]'::json) from order_events e where e.order_id = o.id),
    -- do''kon kartasi faqat shu buyurtma egasiga va faqat do''kon qabul qilgandan keyin: rad etilsa pul o'tib qolmasin (038)
    'payout', case when o.payment_method = 'TRANSFER' and o.status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY', 'YETKAZILDI')
           and not (o.status = 'YETKAZILDI' and (o.payment_status <> 'PENDING' or o.status_at < now() - interval '7 days'))
      then (select json_build_object('card_number', p.card_number, 'card_holder', p.card_holder)
            from store_payout p where p.store_id = o.store_id) end,
    'courier', case when o.courier_id is not null and o.status in ('TAYYOR','ON_THE_WAY')
      then (select json_build_object('lat', c.lat, 'lng', c.lng, 'updated_at', c.updated_at)
            from courier_locations c where c.courier_id = o.courier_id) end,
    'store_phone', (select coalesce(nullif(s.delivery_phone, ''), nullif(s.phone, '')) from stores s where s.id = o.store_id)
  ) into r;
  return r;
end $function$;

CREATE OR REPLACE FUNCTION public.nag_orders()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r record; n int := 0;
begin
  -- 059: 5 daqiqa javob yo'q — mijozga do'konning mas'ul raqami bir marta yuboriladi
  for r in update order_rings g set slow_at = now() from orders o
            where o.id = g.order_id and g.kind = 'new' and g.slow_at is null and o.status = 'YANGI'
              and coalesce(o.status_at, o.created_at) < now() - interval '5 minutes' returning o.id loop
    perform notify_call(jsonb_build_object('event', 'slow', 'order_id', r.id));
  end loop;
  for r in select id, status, nag, payment_status from orders
            where (status = 'YANGI' and nag = 0 and updated_at < now() - interval '10 minutes')
               or (status = 'YANGI' and nag >= 1 and updated_at < now() - interval '20 minutes')
               or (status = 'TAYYOR' and not pickup and courier_id is null and nag < 10 and updated_at < now() - interval '5 minutes')
            order by id limit 100 for update skip locked loop
    if r.status = 'YANGI' and r.nag = 0 then
      perform notify_call(jsonb_build_object('event', 'late', 'order_id', r.id, 'status', r.status));
      update orders set nag = 1 where id = r.id;
    elsif r.status = 'YANGI' then
      -- 30 daqiqa javob yo'q: yopiladi, mijozga xabar boradi, taom zaxiraga qaytadi
      update orders set status = 'RAD_ETILDI', reject_reason = 'Do''kon 30 daqiqa ichida javob bermadi',
             payment_status = case when payment_status = 'PAID' then 'REFUND_NEEDED'::payment_status else payment_status end where id = r.id;
      perform restock_order(r.id);
      insert into order_events(order_id, status, note) values (r.id, 'RAD_ETILDI', 'Do''kon 30 daqiqa ichida javob bermadi');
      perform log_audit('YETKAZ', '#' || r.id || ': 30 daqiqa javobsiz qoldi — yopildi');
    else
      perform notify_call(jsonb_build_object('event', 'nocourier', 'order_id', r.id, 'status', r.status));
      update orders set nag = 10 where id = r.id;
    end if;
    n := n + 1;
  end loop;
  return n;
end $function$;

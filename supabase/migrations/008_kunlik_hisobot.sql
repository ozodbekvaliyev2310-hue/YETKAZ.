-- =====================================================================
-- 008 — Kafe egasiga kunlik hisobot (Telegram)
-- Har kech (Supabase Cron, README 16-bo'lim) Edge Function "daily-report" chaqiriladi:
--   bugun nechta buyurtma yetkazildi / bekor bo'ldi, savdo (taomlar, chegirmadan keyin),
--   o'rtacha chek, kechagiga nisbatan, eng ko'p sotilgan taom.
-- Faqat kafe egasi va sotuvchilariga (menejerlarga emas — savdo summasi maxfiy).
-- Bugun buyurtma bo'lmagan kafega xabar yuborilmaydi. Bir kunga bitta xabar.
-- Egasi "Kafe sozlamalari"da o'chirib qo'yishi mumkin (stores.daily_report).
-- Qayta ishga tushirish xavfsiz.
-- =====================================================================

alter table stores add column if not exists daily_report boolean not null default true;
alter table stores add column if not exists report_sent_on date;

-- Egasi o'zi yoqib/o'chira oladi (qolgan ustunlar ro'yxati 001 dagidek)
grant update (name, category, description, region_id, district, mfy, address, landmark, phone, lat, lng, schedule, delivery_fee,
              free_from, delivery_areas, min_order, is_open, banner_url, logo_url, storefront_url, prep_minutes, daily_report)
  on stores to authenticated;

create or replace function daily_report_payload(p_day date)
returns table(store_id uuid, store_name text, delivered int, cancelled int, in_progress int,
              sales bigint, prev_sales bigint, top_name text, top_qty int, chats bigint[])
language sql security definer set search_path = public stable as $$
  with st as (
    select s.id, s.name,
           array(select distinct pr.telegram_id from profiles pr
                  where pr.telegram_id is not null
                    and (pr.id = s.owner_id or (pr.store_id = s.id and pr.role = 'seller'))) as chats
      from stores s
     where s.status = 'APPROVED' and s.daily_report
       and s.plan_paid_until > now()
       and s.report_sent_on is distinct from p_day
  ),
  o as (
    select o.id, o.store_id, o.status, (o.subtotal - o.discount)::bigint as net,
           (o.created_at at time zone 'Asia/Tashkent')::date as day
      from orders o join st on st.id = o.store_id
     where o.status <> 'AWAITING_PAYMENT'
       and o.created_at >= (p_day - 1)::timestamp at time zone 'Asia/Tashkent'
       and o.created_at <  (p_day + 1)::timestamp at time zone 'Asia/Tashkent'
  )
  select st.id, st.name,
         count(*) filter (where o.day = p_day and o.status = 'YETKAZILDI')::int,
         count(*) filter (where o.day = p_day and o.status in ('BEKOR', 'RAD_ETILDI'))::int,
         count(*) filter (where o.day = p_day and o.status not in ('YETKAZILDI', 'BEKOR', 'RAD_ETILDI'))::int,
         coalesce(sum(o.net) filter (where o.day = p_day and o.status = 'YETKAZILDI'), 0)::bigint,
         coalesce(sum(o.net) filter (where o.day = p_day - 1 and o.status = 'YETKAZILDI'), 0)::bigint,
         t.name, t.qty,
         st.chats
    from st
    join o on o.store_id = st.id
    left join lateral (
      select i.name, sum(i.qty)::int as qty
        from order_items i join orders x on x.id = i.order_id
       where x.store_id = st.id and x.status = 'YETKAZILDI'
         and (x.created_at at time zone 'Asia/Tashkent')::date = p_day
       group by i.name order by 2 desc, 1 limit 1
    ) t on true
   where cardinality(st.chats) > 0
   group by st.id, st.name, st.chats, t.name, t.qty
  having count(*) filter (where o.day = p_day) > 0
   order by st.name
   limit 2000
$$;

create or replace function mark_daily_report(p_store uuid, p_day date) returns void
language sql security definer set search_path = public as $$
  update stores set report_sent_on = p_day where id = p_store;
$$;

revoke all on function daily_report_payload(date), mark_daily_report(uuid, date) from public, anon, authenticated;
grant execute on function daily_report_payload(date), mark_daily_report(uuid, date) to service_role;

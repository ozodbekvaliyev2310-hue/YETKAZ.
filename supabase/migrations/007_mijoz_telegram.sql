-- =====================================================================
-- 007 — Mijozga buyurtma holati Telegramda
-- Telegramni ulagan mijozga (Profil → "Telegramni ulash" yoki Telegram orqali kirgan) xabar boradi:
--   TASDIQLANDI  — kafe qabul qildi, tayyorlanmoqda
--   ON_THE_WAY   — kuryer yo'lda (naqd bo'lsa summa)
--   YETKAZILDI   — yetkazildi, baholash havolasi
--   RAD_ETILDI   — kafe qabul qila olmadi
--   BEKOR        — faqat kafe/admin bekor qilsa (mijozning o'zi bekor qilsa xabar yo'q)
-- Edge Function "notify" (event: 'customer') yuboradi. Qayta ishga tushirish xavfsiz.
-- =====================================================================

create or replace function notify_order_event() returns trigger
language plpgsql security definer set search_path = public as $$
declare c notify_config%rowtype; v_event text; v_uid uuid := auth.uid();
begin
  if new.status = 'YANGI' and (tg_op = 'INSERT' or old.status is distinct from 'YANGI') then
    v_event := 'new';
  elsif new.status = 'TAYYOR' and new.courier_id is null and (tg_op = 'INSERT' or old.status is distinct from 'TAYYOR') then
    v_event := 'ready';
  elsif tg_op = 'UPDATE' and old.status is distinct from new.status
        and new.status in ('TASDIQLANDI', 'ON_THE_WAY', 'YETKAZILDI', 'RAD_ETILDI', 'BEKOR')
        and not (new.status = 'BEKOR' and (v_uid is null or v_uid = new.customer_id or old.status = 'AWAITING_PAYMENT'))
        and exists (select 1 from profiles p where p.id = new.customer_id and p.telegram_id is not null) then
    v_event := 'customer';
  else
    return new;
  end if;
  select * into c from notify_config where id = 1;
  if found and to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is not null then
    begin
      execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 5000)'
        using c.url, jsonb_build_object('event', v_event, 'order_id', new.id, 'status', new.status),
              jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', c.secret);
    exception when others then null;   -- xabar ketmasa ham buyurtma davom etadi
    end;
  end if;
  return new;
end $$;

-- Qaytadigan ustunlar o'zgardi (token, kuryer) — shuning uchun avval o'chiriladi
drop function if exists order_notify_payload(bigint, text);
create function order_notify_payload(p_order bigint, p_event text)
returns table(id bigint, status order_status, courier_id uuid, store_name text, district text, mfy text, address text,
              total int, payment_method payment_method, payment_status payment_status, items text, chats bigint[],
              token uuid, courier_name text, courier_phone text)
language sql security definer set search_path = public stable as $$
  select o.id, o.status, o.courier_id, o.store_name, o.district, o.mfy, o.address, o.total, o.payment_method, o.payment_status,
         (select string_agg(i.name || ' × ' || i.qty, ', ' order by i.id) from order_items i where i.order_id = o.id),
         case when p_event = 'ready' then
           array(select distinct p.telegram_id from profiles p
                  where p.role = 'courier' and p.region_id = o.region_id and p.telegram_id is not null)
         when p_event = 'customer' then
           array(select p.telegram_id from profiles p where p.id = o.customer_id and p.telegram_id is not null)
         else
           array(select distinct p.telegram_id from profiles p join stores s on s.id = o.store_id
                  where p.telegram_id is not null
                    and (p.id = s.owner_id or (p.store_id = s.id and p.role in ('seller', 'manager'))))
         end,
         o.tracking_token,
         o.courier_name,
         (select p.phone from profiles p where p.id = o.courier_id)
    from orders o where o.id = p_order
$$;
revoke all on function order_notify_payload(bigint, text) from public, anon, authenticated;
grant execute on function order_notify_payload(bigint, text) to service_role;

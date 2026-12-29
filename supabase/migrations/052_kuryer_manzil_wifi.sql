-- =====================================================================
-- 052: do'kon tarifi zakaz yo'lda turganda tugasa ham kuryer do'kon manzili va telefonini ko'radi;
--      bitta Wi-Fi'dan hamma do'konga jami qabul qilinmagan zakaz chegarasi 25 → 60.
-- Qayta ishga tushirilsa ham xavfsiz.
-- =====================================================================

-- Kuryerning o'z do'koni va hozir qo'lida zakazi bor do'konlar
create or replace function public.my_courier_work_stores()
returns uuid[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct x.id), '{}') from (
    select me.store_id as id from profiles me where me.id = live_uid() and me.role = 'courier' and me.store_id is not null
    union
    select o.store_id from orders o join profiles me on me.id = o.courier_id
     where o.courier_id = live_uid() and me.role = 'courier' and o.status in ('TAYYOR', 'ON_THE_WAY')) x
$$;
revoke all on function public.my_courier_work_stores() from public;
grant execute on function public.my_courier_work_stores() to anon, authenticated;

drop policy if exists stores_read on public.stores;
create policy stores_read on public.stores for select using (
  (status = 'APPROVED' and plan_paid_until >= now())
  or owner_id = (select auth.uid())
  or (select is_admin())
  or id = (select auth_store_id())
  or id = any ((select my_courier_work_stores())::uuid[])
);

-- Universitet yoki bozor Wi-Fi'sida bir nechta do'kon bo'lsa 25 ta kamlik qilardi
create or replace function public.order_flood_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v text := request_ip();
begin
  if v is not null then
    perform pg_advisory_xact_lock(hashtextextended('ip:' || v, 0));
    -- bitta do'konda 20 ta, hamma do'konda 60 ta (052 gacha 25) hali qabul qilinmagan zakaz; qabul qilingani haqiqiy hisoblanadi
    if (select count(*) from order_ips i join orders o on o.id = i.order_id where i.ip = v and i.created_at > now() - interval '1 hour' and o.status = 'YANGI' and o.store_id = new.store_id) >= 20
       or (select count(*) from order_ips i join orders o on o.id = i.order_id where i.ip = v and i.created_at > now() - interval '1 hour' and o.status in ('YANGI', 'AWAITING_PAYMENT')) >= 60
       or (select count(*) from order_ips i where i.ip = v and i.created_at > now() - interval '1 hour') >= 300 then
      raise exception 'Bu internetdan juda ko''p buyurtma berildi. Birozdan keyin urinib ko''ring yoki do''konga qo''ng''iroq qiling' using errcode = 'P0001';
    end if;
    insert into order_ips(order_id, ip) values (new.id, v) on conflict do nothing;
  end if;
  return null;
end $$;

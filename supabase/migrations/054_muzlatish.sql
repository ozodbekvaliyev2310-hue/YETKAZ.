-- =====================================================================
-- 054: muzlatish. Tarifi tugagan yoki admin to'xtatgan do'konning 4 ta paneli ham yopiladi (baza darajasida).
-- Ma'lumotlar o'chmaydi. To'lov tasdiqlansa (admin_paid_months) o'zi ochiladi.
-- Yo'ldagi zakaz qolib ketmasin: oxirgi 24 soatdagi tugallanmagan zakaz bor paytda panel ishlab turadi, yangi zakaz tushmaydi.
-- Qayta ishga tushirilsa ham xavfsiz.
-- =====================================================================
create or replace function public.store_frozen(p_store uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select (s.status = 'BLOCKED' or (s.status = 'APPROVED' and coalesce(s.plan_paid_until, '-infinity') < now()))
      and not exists (select 1 from orders o where o.store_id = s.id and o.created_at > now() - interval '24 hours'
                         and o.status in ('YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY'))
    from stores s where s.id = p_store), false)
$$;
revoke all on function public.store_frozen(uuid) from public, anon;
grant execute on function public.store_frozen(uuid) to authenticated, service_role;

create or replace function public.is_store_staff(p_store uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles p where p.id = live_uid() and p.store_id = p_store and p.role = 'manager') and not store_frozen(p_store)
$$;

create or replace function public.is_store_seller(p_store uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles p where p.id = live_uid() and p.store_id = p_store and p.role = 'manager' and p.panel is distinct from 'admin') and not store_frozen(p_store)
$$;

create or replace function public.my_store_ids() returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(p.store_id), '{}') from profiles p where p.id = live_uid() and p.store_id is not null and p.role = 'manager' and not store_frozen(p.store_id)
$$;

create or replace function public.my_boss_store() returns uuid
language sql stable security definer set search_path = public as $$
  select store_id from profiles where id = live_uid() and role = 'manager' and panel = 'admin' and not store_frozen(store_id)
$$;

create or replace function public.my_courier_store_ids() returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(s.id), '{}') from profiles me join stores s
      on s.id = me.store_id or (me.store_id is null and s.region_id = me.region_id and store_needs_platform_courier(s.id))
   where me.id = live_uid() and me.role = 'courier' and not store_frozen(s.id)
$$;

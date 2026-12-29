-- =====================================================================
-- 055: PRO panel — "YETKAZ sizga nima berdi": shu oyda tugagan zakaz, taomlar puli va yangi mijozlar. Faqat do'kon egasi.
-- Qayta ishga tushirilsa ham xavfsiz.
-- =====================================================================
create or replace function public.store_month() returns json
language plpgsql stable security definer set search_path = public as $$
declare v_store uuid; v_from timestamptz := date_trunc('month', now() at time zone 'Asia/Tashkent') at time zone 'Asia/Tashkent'; r json;
begin
  select id into v_store from stores where owner_id = auth.uid();
  if v_store is null then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  select json_build_object('orders', count(*), 'revenue', coalesce(sum(o.subtotal - o.discount), 0)::bigint,
      'customers', count(distinct o.customer_phone) filter (where not exists (
        select 1 from orders x where x.store_id = v_store and x.status = 'YETKAZILDI' and x.customer_phone = o.customer_phone and x.created_at < v_from)))
    into r from orders o where o.store_id = v_store and o.status = 'YETKAZILDI' and o.created_at >= v_from;
  return r;
end $$;
revoke all on function public.store_month() from public, anon;
grant execute on function public.store_month() to authenticated;

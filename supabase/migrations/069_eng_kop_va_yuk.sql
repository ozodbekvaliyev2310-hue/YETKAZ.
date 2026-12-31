-- 069 (31-dekabr): "Eng ko'p olinadi" haqiqiy savdodan, kuryer paneli ko'p zakazda ham yengil
alter table public.stores add column if not exists top_product uuid;

-- Zakaz yetkazilganda: haqiqiy vaqt (067) va oxirgi 30 kunda eng ko'p zakazga tushgan mahsulot. 3 ta zakazdan kam bo'lsa ko'rsatilmaydi
create or replace function public.store_real_time() returns trigger language plpgsql security definer set search_path = public as $$
declare v int; n int; v_top uuid;
begin
  select count(*), round(percentile_cont(0.5) within group (order by m)) into n, v from (
    select extract(epoch from (case when o.id = new.id then now() else o.status_at end) - o.created_at) / 60 as m from orders o
     where o.store_id = new.store_id and o.status = 'YETKAZILDI' and not o.pickup and not o.auto_closed and o.created_at > now() - interval '60 days'
       and (case when o.id = new.id then now() else o.status_at end) - o.created_at between interval '2 minutes' and interval '3 hours'
     order by o.created_at desc limit 20) x;
  select i.product_id into v_top from (select id from orders where store_id = new.store_id and status = 'YETKAZILDI' and created_at > now() - interval '30 days' order by created_at desc limit 500) o
    join order_items i on i.order_id = o.id join products p on p.id = i.product_id and p.is_active
   group by i.product_id having count(distinct o.id) >= 3 order by count(distinct o.id) desc, sum(i.qty) desc, i.product_id limit 1;
  update stores set real_minutes = case when n >= 3 then greatest(5, v) end, top_product = v_top
   where id = new.store_id and (real_minutes is distinct from (case when n >= 3 then greatest(5, v) end) or top_product is distinct from v_top);
  return null;
end $$;
revoke all on function public.store_real_time() from public, anon, authenticated;

-- Do'konlar ro'yxati har zakaz uchun qayta hisoblanmaydi: bir marta olinadi
create or replace function public.courier_need_calls() returns bigint[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(o.id), '{}') from orders o
   where o.status = 'YANGI' and not o.pickup and o.courier_id is null and o.store_id = any ((select my_courier_store_ids())::uuid[]) and order_needs_call(o)
$$;
revoke all on function public.courier_need_calls() from public, anon;
grant execute on function public.courier_need_calls() to authenticated;

create index if not exists sound_checks_user_idx on public.sound_checks(user_id);

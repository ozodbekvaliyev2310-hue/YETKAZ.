-- 072 (31-dekabr): mijoz do'konga tushgan zakazni bekor qila olmaydi; bosh sahifa kartasida mahsulot yo'q; kuryer ulanmagan bo'lsa egasi darrov biladi
CREATE OR REPLACE FUNCTION public.cancel_order_core(p_order_id bigint, p_who text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare o orders%rowtype;
begin
  select * into o from orders where id = p_order_id for update;
  if not found then raise exception 'Buyurtma topilmadi' using errcode = 'P0001'; end if;
  if o.status in ('BEKOR','RAD_ETILDI') then raise exception 'Buyurtma allaqachon bekor qilingan' using errcode = 'P0001'; end if;
  -- 072 (egasi so'rovi): do'konga tushgan zakazni mijoz bekor qila olmaydi. Faqat to'lanmay, do'konga bormagan zakaz yopiladi
  if o.status <> 'AWAITING_PAYMENT' then
    raise exception 'Berilgan buyurtma bekor qilinmaydi. Do''konga qo''ng''iroq qiling' using errcode = 'P0001';
  end if;
  update orders set status = 'BEKOR',
         payment_status = case when payment_status = 'PAID' then 'REFUND_NEEDED'::payment_status else payment_status end
   where id = p_order_id;
  perform restock_order(p_order_id);
  insert into order_events(order_id, status, note) values (p_order_id, 'BEKOR', 'Mijoz bekor qildi');
  perform log_audit(p_who, 'Buyurtma #' || p_order_id || ' bekor qilindi');
end $function$;
CREATE OR REPLACE FUNCTION public.home_stores(p_region text, p_district text, p_mfy text DEFAULT ''::text, p_category text DEFAULT NULL::text, p_q text DEFAULT NULL::text, p_sort text DEFAULT 'near'::text, p_ids jsonb DEFAULT NULL::jsonb, p_offset integer DEFAULT 0, p_limit integer DEFAULT 10)
 RETURNS json
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  with d as (select (select id from districts where region_id = p_region and name = p_district limit 1) as id),
  v as materialized (
    select s.id, s.category, s.name, s.rating_sum, s.rating_count,
           store_open_at(s.schedule, s.is_open) as o,
           store_fee_at(s.delivery_fee, s.delivery_areas, d.id, p_mfy) as f
      from stores s cross join d
     where s.status = 'APPROVED' and s.plan_paid_until >= now()
  ),
  l as materialized (
    select v.*, case when rating_count > 0 then rating_sum::numeric / rating_count else 0 end as r
      from v
     where (p_category is null or category = p_category)
       and (p_ids is null or id::text in (select jsonb_array_elements_text(p_ids)))
       and (p_sort is distinct from 'open' or o)
       and (coalesce(trim(p_q), '') = '' or (search_key(p_q) <> '' and (position(search_key(p_q) in search_key(name)) > 0 or position(search_key(p_q) in search_key(category)) > 0)))
  ),
  pg as (
    select id, row_number() over (order by
             (case when f is not null then 2 else 0 end + case when o then 1 else 0 end) desc,
             case when p_sort = 'rating' then r end desc nulls last,
             case when p_sort = 'popular' then rating_count end desc nulls last,
             coalesce(f, 1000000000), r desc, id) as n
      from l
     order by n offset greatest(coalesce(p_offset, 0), 0) limit least(greatest(coalesce(p_limit, 10), 1), 30)
  )
  select json_build_object(
    'items', (select coalesce(json_agg(to_jsonb(s) order by pg.n), '[]'::json) from pg join stores s on s.id = pg.id),
    'total', (select count(*) from l),
    'open',  (select count(*) from l where o),
    'cats',  (select coalesce(json_agg(g), '[]'::json) from (select category as c, count(*)::int as total, count(*) filter (where o)::int as open from v group by category) g)
  )
$function$;
/* Yangi zakaz do'kon kuryeriga yetadimi: Telegrami yoki telefon xabari yoqilgan kuryer bormi */
create or replace function public.order_courier_reached(p_order bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select o.pickup or exists (select 1 from profiles p where p.role = 'courier' and p.store_id = o.store_id
           and (exists (select 1 from tg_links l where l.user_id = p.id) or exists (select 1 from push_devices d where d.user_id = p.id)))
         or store_needs_platform_courier(o.store_id)
    from orders o where o.id = p_order
$$;
revoke all on function public.order_courier_reached(bigint) from public, anon, authenticated; grant execute on function public.order_courier_reached(bigint) to service_role;

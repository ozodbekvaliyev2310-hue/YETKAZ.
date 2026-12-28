-- YETKAZ 045: jonli saytda chiqishi mumkin bo'lgan muammolar

-- 1) Qidiruv: "lag'mon", "lag’mon", "lagmon" ham "Lag‘mon"ni topadi. Klaviaturalar tutuqni har xil belgi bilan yozadi
create or replace function search_key(p text) returns text language sql immutable parallel safe as $$
  select trim(translate(lower(coalesce(p, '')), '‘’ʻʼ`''´', ''))
$$;
-- katta menyuda (120 dan ko'p taom) qidiruv shu ustun bo'yicha: ?name_key=ilike.*lagmon*
create or replace function name_key(p products) returns text language sql stable as $$ select search_key(p.name) $$;
revoke all on function search_key(text), name_key(products) from public;
grant execute on function search_key(text), name_key(products) to anon, authenticated, service_role;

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

CREATE OR REPLACE FUNCTION public.home_products(p_region text, p_district text, p_mfy text DEFAULT ''::text, p_category text DEFAULT NULL::text, p_q text DEFAULT NULL::text, p_limit integer DEFAULT 10)
 RETURNS json
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  with d as (select (select id from districts where region_id = p_region and name = p_district limit 1) as id),
  q as (select search_key(p_q) as t),
  st as materialized (
    select s.id, s.name, s.slug, store_open_at(s.schedule, s.is_open) as o, store_fee_at(s.delivery_fee, s.delivery_areas, d.id, p_mfy) is not null as f
      from stores s cross join d
     where s.status = 'APPROVED' and s.plan_paid_until >= now() and (p_category is null or s.category = p_category)
  ),
  best as (
    select p.id, (st.f and st.o) as ok, case when q.t = '' then (p.old_price - p.price)::numeric / p.old_price end as sale, p.popular
      from products p join st on st.id = p.store_id cross join q
     where p.is_active and not p.sold_out and p.stock > 0
       and ((q.t = '' and p.old_price is not null and p.old_price > p.price and st.o and st.f) or (q.t <> '' and position(q.t in search_key(p.name)) > 0))
     order by 2 desc, 3 desc nulls last, 4 desc, 1
     limit least(greatest(coalesce(p_limit, 10), 1), 20)
  )
  select coalesce(json_agg(to_jsonb(p) || jsonb_build_object('store_name', st.name, 'store_slug', st.slug)
           order by b.ok desc, b.sale desc nulls last, b.popular desc, b.id), '[]'::json)
    from best b join products p on p.id = b.id join st on st.id = p.store_id
$function$;

-- 2) Zaxiraga +10 / -1: tayyor son yozilmaydi, bazadagi songa qo'shiladi. Ro'yxat ochiq turganda sotilgani qaytib qolmaydi
create or replace function stock_add(p_product uuid, p_delta int) returns int
language plpgsql set search_path = public as $$
declare n int;
begin
  if p_delta is null or p_delta = 0 or p_delta not between -1000 and 1000 then raise exception 'Noto''g''ri miqdor' using errcode = 'P0001'; end if;
  update products set stock = greatest(0, stock + p_delta), sold_out = case when stock <= 0 and p_delta > 0 then false else sold_out end
   where id = p_product returning stock into n;
  if not found then raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001'; end if;
  return n;
end $$;
revoke all on function stock_add(uuid, int) from public, anon;
grant execute on function stock_add(uuid, int) to authenticated;

-- 3) Ikki telefonda bir vaqtda bosilsa "ruxsat yo'q" demaydi
CREATE OR REPLACE FUNCTION public.set_order_status(p_order_id bigint, p_status order_status, p_reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  o orders%rowtype;
  v_role user_role := auth_role();
  v_ok boolean := false;
  v_label text;
  v_mine boolean;
begin
  select * into o from orders where id = p_order_id for update;
  if not found then raise exception 'Buyurtma topilmadi' using errcode = 'P0001'; end if;
  -- 045: ikkinchi telefon yoki ikki marta bosish: holat allaqachon shu — xato emas
  v_mine := coalesce(is_store_seller(o.store_id), false) or (v_role = 'courier' and o.courier_id is not null and o.courier_id = auth.uid());
  if v_mine and o.status = p_status then return; end if;

  if is_store_seller(o.store_id) then
    v_ok := (o.status = 'YANGI' and p_status = 'TASDIQLANDI')
         or (o.status = 'TASDIQLANDI' and p_status = 'TAYYORLANMOQDA')
         or (o.status = 'TAYYORLANMOQDA' and p_status = 'TAYYOR')
         or (o.status in ('YANGI','TASDIQLANDI','TAYYORLANMOQDA') and p_status = 'RAD_ETILDI')
         or (o.pickup and o.status = 'TAYYOR' and p_status in ('YETKAZILDI', 'RAD_ETILDI'))
         -- kuryer yo'q yoki javob bermayapti: do'kon o'zi yetkazadi va o'zi yakunlaydi
         or (not o.pickup and o.status = 'TAYYOR' and o.courier_id is null and p_status = 'ON_THE_WAY')
         or (not o.pickup and o.status = 'ON_THE_WAY' and p_status in ('YETKAZILDI', 'RAD_ETILDI'));
    v_label := 'Do''kon';
  end if;

  if not v_ok and v_role = 'courier' and o.courier_id = auth.uid() then
    v_ok := (o.status = 'TAYYOR' and p_status = 'ON_THE_WAY')
         or (o.status = 'ON_THE_WAY' and p_status in ('YETKAZILDI', 'RAD_ETILDI'));
    v_label := 'Kuryer';
  end if;

  if not v_ok and v_role = 'super_admin' then
    v_ok := o.status not in ('YETKAZILDI','BEKOR','RAD_ETILDI') and p_status = 'BEKOR';
    v_label := 'Super Admin';
  end if;

  if not v_ok and v_mine then
    raise exception 'Buyurtma holati allaqachon o''zgargan. Yangilangan holatini ko''ring' using errcode = 'P0001';
  end if;
  if not v_ok then
    raise exception 'Bu amalga ruxsat yo''q (% → %)', o.status, p_status using errcode = 'P0001';
  end if;

  if o.pickup and o.status = 'TAYYOR' and p_status = 'RAD_ETILDI' then p_reason := coalesce(nullif(trim(coalesce(p_reason, '')), ''), 'Mijoz buyurtmani olib ketmadi'); end if;
  if o.status = 'ON_THE_WAY' and p_status = 'RAD_ETILDI' then p_reason := coalesce(nullif(trim(coalesce(p_reason, '')), ''), 'Mijoz buyurtmani olmadi'); end if;
  if p_status = 'RAD_ETILDI' and char_length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Rad etish sababini yozing' using errcode = 'P0001';
  end if;

  update orders set status = p_status,
         courier_name = case when p_status = 'ON_THE_WAY' and o.courier_id is null then o.store_name else courier_name end,
         courier_phone = case when p_status = 'ON_THE_WAY' and o.courier_id is null then (select phone from stores where id = o.store_id) else courier_phone end,
         reject_reason = case when p_status = 'RAD_ETILDI' then trim(p_reason) else reject_reason end,
         payment_status = case
           when p_status = 'YETKAZILDI' and payment_method in ('CASH', 'TRANSFER') then 'PAID'::payment_status
           when p_status in ('RAD_ETILDI','BEKOR') and payment_status = 'PAID' then 'REFUND_NEEDED'::payment_status
           else payment_status end
   where id = p_order_id;

  if p_status in ('RAD_ETILDI','BEKOR') and not (o.status = 'ON_THE_WAY' and p_status = 'RAD_ETILDI') and not (o.pickup and o.status = 'TAYYOR' and p_status = 'RAD_ETILDI') then perform restock_order(p_order_id); end if;

  insert into order_events(order_id, status, note) values (p_order_id, p_status, nullif(trim(coalesce(p_reason, '')), ''));
  perform log_audit(v_label, '#' || p_order_id || ': ' || o.status || ' → ' || case when o.pickup and p_status = 'YETKAZILDI' then 'Olib ketildi' when o.pickup and o.status = 'TAYYOR' and p_status = 'RAD_ETILDI' then 'Mijoz kelmadi' else p_status::text end);
end $function$;

-- 4) Promokod: zakaz bekor bo'lsa ishlatilgan soni qaytadi. Oldin bekor qilingan zakazlar ham limitni yeb qo'yardi.
-- Tranzaksiya oxirida ishlaydi: qulflash tartibi zakaz berishniki bilan bir xil (avval taom, keyin promokod)
create or replace function orders_promo_back() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_was boolean := old.status in ('BEKOR', 'RAD_ETILDI'); v_now boolean := new.status in ('BEKOR', 'RAD_ETILDI');
begin
  if v_now and not v_was then update promos set used_count = greatest(0, used_count - 1) where store_id = new.store_id and code = new.promo_code;
  elsif v_was and not v_now then update promos set used_count = used_count + 1 where store_id = new.store_id and code = new.promo_code; end if;
  return null;
end $$;
revoke all on function orders_promo_back() from public, anon, authenticated;
drop trigger if exists orders_promo_back_trg on orders;
create constraint trigger orders_promo_back_trg after update on orders deferrable initially deferred
  for each row when (new.promo_code is not null and old.status is distinct from new.status) execute function orders_promo_back();

-- 5) Tozalash: jurnal va eski ulanishlar cheksiz o'smaydi (bepul bazada joy cheklangan). Zakazlar va hisob-kitobga tegilmaydi
create or replace function clean_old_logs() returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from order_ips where created_at < now() - interval '2 days';
  delete from client_errors where last_at < now() - interval '30 days';
  delete from tg_rings where created_at < now() - interval '1 day';
  delete from inventory_logs where created_at < now() - interval '60 days';
  delete from audit_logs where created_at < now() - interval '1 year';
  delete from alert_tests where at < now() - interval '7 days';
  delete from find_attempts where at < now() - interval '1 day';
  delete from push_orders p using orders o where o.id = p.order_id and o.status in ('YETKAZILDI', 'BEKOR', 'RAD_ETILDI') and o.status_at < now() - interval '7 days';
  delete from order_chats c using orders o where o.id = c.order_id and o.status in ('YETKAZILDI', 'BEKOR', 'RAD_ETILDI') and o.status_at < now() - interval '7 days';
  delete from push_devices d where d.user_id is null and d.updated_at < now() - interval '60 days' and not exists (select 1 from push_orders p where p.endpoint = d.endpoint);
  if to_regclass('cron.job_run_details') is not null then
    execute 'delete from cron.job_run_details where start_time < now() - interval ''2 days''';
  end if;
end $$;
revoke all on function clean_old_logs() from public, anon, authenticated;

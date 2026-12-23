-- =====================================================================
-- 017: Tezlik. 016 dan keyin ishga tushiring
--   app_boot     — sayt ochilishida 4 ta so'rov o'rniga bitta
--   store_page   — kafe, bo'limlar va menyu bitta so'rovda
--   home_products — ochiq/yopiq va narx har taom uchun emas, har kafe uchun bir marta hisoblanadi
-- =====================================================================
create or replace function app_boot() returns json
language sql stable security invoker set search_path = public as $$
  select json_build_object(
    'settings',  (select to_jsonb(s) from settings s where id = 1),
    'regions',   (select coalesce(json_agg(r order by r.sort), '[]'::json) from regions r),
    'districts', (select coalesce(json_agg(d order by d.id), '[]'::json) from districts d),
    'plans',     (select coalesce(json_agg(p order by p.sort), '[]'::json) from plans p))
$$;
revoke all on function app_boot() from public;
grant execute on function app_boot() to anon, authenticated;

-- RLS amal qiladi: faol bo'lmagan kafe begonaga ko'rinmaydi (store = null)
create or replace function store_page(p_slug text, p_limit int default 120) returns json
language sql stable security invoker set search_path = public as $$
  with s as materialized (select * from stores where slug = p_slug limit 1),
  p as materialized (select x.* from products x where x.store_id = (select id from s) and x.is_active)
  select json_build_object(
    'store', (select to_jsonb(s) from s),
    'total', (select count(*) from p),
    'cats',  (select coalesce(json_object_agg(category, n), '{}'::json) from (select category, count(*)::int as n from p group by category) g),
    'products', (select coalesce(json_agg(to_jsonb(y) order by y.popular desc, y.name, y.id), '[]'::json)
                   from (select * from p order by popular desc, name, id limit least(greatest(coalesce(p_limit, 120), 1), 200)) y))
$$;
revoke all on function store_page(text, int) from public;
grant execute on function store_page(text, int) to anon, authenticated;

create or replace function home_products(
  p_region text, p_district text, p_mfy text default '', p_category text default null, p_q text default null, p_limit int default 10
) returns json language sql stable security invoker set search_path = public as $$
  with d as (select (select id from districts where region_id = p_region and name = p_district limit 1) as id),
  q as (select lower(trim(coalesce(p_q, ''))) as t),
  st as materialized (
    select s.id, s.name, s.slug, store_open_at(s.schedule, s.is_open) as o, store_fee_at(s.delivery_fee, s.delivery_areas, d.id, p_mfy) is not null as f
      from stores s cross join d
     where s.status = 'APPROVED' and s.plan_paid_until >= now() and (p_category is null or s.category = p_category)
  ),
  best as (
    select p.id, (st.f and st.o) as ok, case when q.t = '' then (p.old_price - p.price)::numeric / p.old_price end as sale, p.popular
      from products p join st on st.id = p.store_id cross join q
     where p.is_active and not p.sold_out and p.stock > 0
       and ((q.t = '' and p.old_price is not null and p.old_price > p.price and st.o and st.f) or (q.t <> '' and position(q.t in lower(p.name)) > 0))
     order by 2 desc, 3 desc nulls last, 4 desc, 1
     limit least(greatest(coalesce(p_limit, 10), 1), 20)
  )
  select coalesce(json_agg(to_jsonb(p) || jsonb_build_object('store_name', st.name, 'store_slug', st.slug)
           order by b.ok desc, b.sale desc nulls last, b.popular desc, b.id), '[]'::json)
    from best b join products p on p.id = b.id join st on st.id = p.store_id
$$;

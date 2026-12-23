-- =====================================================================
-- 020: Ishonchlilik. 019 dan keyin ishga tushiring (qayta ishga tushirsa ham zarar qilmaydi)
--   1) Bir vaqtda ko'p buyurtma: taomlar har doim bir xil tartibda qulflanadi — so'rovlar bir-birini to'sib qo'ymaydi
--   2) Internet uzilib javob yo'qolsa: o'sha kalit bilan qayta yuborilsa, ikkinchi buyurtma ochilmaydi — birinchisi qaytadi
-- =====================================================================
create or replace function place_order_once(
  p_key uuid, p_store_id uuid, p_items jsonb, p_lat double precision, p_lng double precision,
  p_region text, p_district text, p_mfy text,
  p_address text, p_landmark text, p_comment text, p_name text, p_phone text,
  p_payment payment_method, p_promo text
) returns json
language plpgsql security definer set search_path = public as $$
declare r json; v_id bigint;
begin
  if p_key is null then raise exception 'Buyurtma kaliti yo''q' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('key:' || p_key::text, 0));
  select id into v_id from orders where tracking_token = p_key;
  if v_id is not null then return json_build_object('id', v_id, 'token', p_key); end if;

  if jsonb_typeof(p_items) = 'array' then
    if jsonb_array_length(p_items) > 200 then raise exception 'Savatda juda ko''p taom' using errcode = 'P0001'; end if;
    perform 1 from products
      where id in (select (e->>'product_id')::uuid from jsonb_array_elements(p_items) e) and store_id = p_store_id
      order by id for update;
  end if;
  r := place_order(p_store_id, p_items, p_lat, p_lng, p_region, p_district, p_mfy, p_address, p_landmark, p_comment, p_name, p_phone, p_payment, p_promo);
  v_id := (r->>'id')::bigint;
  update orders set tracking_token = p_key where id = v_id;
  return json_build_object('id', v_id, 'token', p_key);
end $$;
revoke all on function place_order_once(uuid, uuid, jsonb, double precision, double precision, text, text, text, text, text, text, text, text, payment_method, text) from public;
grant execute on function place_order_once(uuid, uuid, jsonb, double precision, double precision, text, text, text, text, text, text, text, text, payment_method, text) to anon, authenticated;

-- Zaxirani qaytarish ham o'sha tartibda
create or replace function restock_order(p_order_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare r record; v_store uuid;
begin
  select store_id into v_store from orders where id = p_order_id;
  perform set_config('yetkaz.skip_stock_log', '1', true);
  for r in select product_id, name, qty from order_items where order_id = p_order_id and product_id is not null order by product_id loop
    update products set stock = stock + r.qty where id = r.product_id;
    insert into inventory_logs(store_id, type, text) values (v_store, 'QAYTIM', r.name || ': +' || r.qty || ' (#' || p_order_id || ')');
  end loop;
  perform set_config('yetkaz.skip_stock_log', '0', true);
end $$;
revoke all on function restock_order(bigint) from public, anon, authenticated;

-- Kafega ketadigan xabarda "yangi raqam" belgisi uchun (faqat server)
create or replace function order_new_phone(p_order bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select o.status = 'YANGI' and order_needs_call(o) from orders o where o.id = p_order), false)
$$;
revoke all on function order_new_phone(bigint) from public, anon, authenticated;
grant execute on function order_new_phone(bigint) to service_role;

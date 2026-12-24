-- =====================================================================
-- 025: Tayyor bo'lish vaqti, 1–3 ta rasm, do'kon ko'rinishi. 024 dan keyin ishga tushiring
--   products.prep_minutes — taomning o'z vaqti: bo'sh = kafening umumiy vaqti, 0 = "Tayyor turadi", 1–180 = daqiqa
--   products.extra_images — 2- va 3-rasm (1-rasm avvalgidek image_url)
--   orders.prep_minutes   — buyurtma berilgan paytdagi vaqt (eng uzoq taom); keyin taom vaqti o'zgarsa ham o'zgarmaydi
--   stores.layout         — 'A' katta rasm, qatorda 1 ta; 'B' qatorda 2 ta; bo'sh = eski ko'rinish. Faqat Super Admin
-- =====================================================================
alter table products add column if not exists prep_minutes int;
alter table products add column if not exists extra_images jsonb not null default '[]'::jsonb;
alter table orders   add column if not exists prep_minutes int;
alter table stores   add column if not exists layout text;

alter table products drop constraint if exists products_prep_chk;
alter table products add constraint products_prep_chk check (prep_minutes is null or prep_minutes between 0 and 180);
alter table products drop constraint if exists products_images_chk;
alter table products add constraint products_images_chk check (
  jsonb_typeof(extra_images) = 'array' and jsonb_array_length(extra_images) <= 2
  and not jsonb_path_exists(extra_images, '$[*] ? (@.type() != "string" || @ == "")'));
alter table stores drop constraint if exists stores_layout_chk;
alter table stores add constraint stores_layout_chk check (layout is null or layout in ('A', 'B'));

-- Xato matni tushunarli bo'lsin va asosiy rasm hech qachon bo'sh qolmasin
create or replace function product_extras() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.prep_minutes is not null and new.prep_minutes not between 0 and 180 then
    raise exception 'Tayyor bo''lish vaqti 1 dan 180 daqiqagacha bo''lsin' using errcode = 'P0001';
  end if;
  new.extra_images := coalesce(new.extra_images, '[]'::jsonb);
  if jsonb_typeof(new.extra_images) <> 'array' then raise exception 'Rasmlar noto''g''ri yuborildi' using errcode = 'P0001'; end if;
  if jsonb_array_length(new.extra_images) > 2 then raise exception 'Bitta taomga ko''pi bilan 3 ta rasm qo''yiladi' using errcode = 'P0001'; end if;
  if coalesce(new.image_url, '') = '' and jsonb_array_length(new.extra_images) > 0 then
    new.image_url := new.extra_images->>0;
    new.extra_images := new.extra_images - 0;
  end if;
  return new;
end $$;
drop trigger if exists products_extras_trg on products;
create trigger products_extras_trg before insert or update of prep_minutes, extra_images, image_url on products
  for each row execute function product_extras();

-- place_order oxirida summani bir marta yozadi — vaqt ham shu payt (taomlar hali qulflangan) saqlanadi
create or replace function order_prep() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  select max(coalesce(p.prep_minutes, s.prep_minutes)) into new.prep_minutes
    from order_items i join products p on p.id = i.product_id join stores s on s.id = new.store_id
   where i.order_id = new.id;
  return new;
end $$;
revoke all on function order_prep() from public;
drop trigger if exists orders_prep_trg on orders;
create trigger orders_prep_trg before update of subtotal on orders
  for each row when (old.subtotal = 0 and old.prep_minutes is null) execute function order_prep();

-- Ko'rinishni faqat Super Admin tanlaydi (kafe egasida bu ustunni o'zgartirish huquqi yo'q)
create or replace function admin_set_store_layout(p_store uuid, p_layout text) returns void
language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  if not is_super_admin() then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  if p_layout is null or p_layout not in ('A', 'B') then raise exception 'Ko''rinishni tanlang' using errcode = 'P0001'; end if;
  update stores set layout = p_layout where id = p_store returning name into v_name;
  if not found then raise exception 'Do''kon topilmadi' using errcode = 'P0001'; end if;
  perform log_audit('Super Admin', v_name || ': ko''rinish ' || case p_layout when 'A' then 'A (qatorda 1 ta)' else 'B (qatorda 2 ta)' end);
end $$;
revoke all on function admin_set_store_layout(uuid, text) from public, anon;
grant execute on function admin_set_store_layout(uuid, text) to authenticated;

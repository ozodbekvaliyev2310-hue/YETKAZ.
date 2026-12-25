-- =====================================================================
-- 030: Buyurtmadagi har bir mahsulotning rasmi ham ko'rinadi (sotuvchi, kuryer, admin, mijoz). 029 dan keyin
-- Rasm buyurtma bilan birga saqlanadi; mahsulot rasmi almashtirilsa (eski fayl o'chadi) — buyurtmada ham yangilanadi
-- =====================================================================
alter table order_items add column if not exists image_url text;

create or replace function order_item_photo() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  select p.image_url into new.image_url from products p where p.id = new.product_id;
  return new;
end $$;
revoke all on function order_item_photo() from public, anon, authenticated;
drop trigger if exists order_items_photo on order_items;
create trigger order_items_photo before insert on order_items for each row execute function order_item_photo();

create or replace function product_photo_changed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update order_items set image_url = new.image_url where product_id = new.id;
  return null;
end $$;
revoke all on function product_photo_changed() from public, anon, authenticated;
drop trigger if exists products_photo_sync on products;
create trigger products_photo_sync after update of image_url on products
  for each row when (old.image_url is distinct from new.image_url) execute function product_photo_changed();

-- Oldingi buyurtmalar ham rasmli bo'lsin
update order_items i set image_url = p.image_url from products p where p.id = i.product_id and i.image_url is distinct from p.image_url;

-- =====================================================================
-- 023: Matn va narx chegaralari. 022 dan keyin ishga tushiring (qayta ishga tushirsa ham zarar qilmaydi)
--   Juda uzun matn bazani to'ldirmasin va sahifani buzmasin. Eski yozuvlarga tegilmaydi
-- =====================================================================
create or replace function text_limits() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_table_name = 'orders' then
    if char_length(new.customer_name) > 80 then raise exception 'Ism 80 belgidan oshmasin' using errcode = 'P0001'; end if;
    if char_length(new.address) > 300 or char_length(coalesce(new.landmark, '')) > 300 or char_length(coalesce(new.mfy, '')) > 120 then raise exception 'Manzil juda uzun: 300 belgidan oshmasin' using errcode = 'P0001'; end if;
    if char_length(coalesce(new.comment, '')) > 500 then raise exception 'Izoh 500 belgidan oshmasin' using errcode = 'P0001'; end if;
  elsif tg_table_name = 'products' then
    if char_length(new.description) > 1000 then raise exception 'Taom tavsifi 1000 belgidan oshmasin' using errcode = 'P0001'; end if;
    if char_length(new.unit) > 40 or char_length(new.category) > 60 then raise exception 'O''lchov yoki bo''lim nomi juda uzun' using errcode = 'P0001'; end if;
    if new.price > 100000000 or coalesce(new.old_price, 0) > 100000000 then raise exception 'Narx 100 000 000 so''mdan oshmasin' using errcode = 'P0001'; end if;
    if new.stock > 1000000 then raise exception 'Zaxira 1 000 000 dan oshmasin' using errcode = 'P0001'; end if;
  elsif tg_table_name = 'stores' then
    if char_length(coalesce(new.description, '')) > 1000 then raise exception 'Kafe tavsifi 1000 belgidan oshmasin' using errcode = 'P0001'; end if;
    if char_length(coalesce(new.address, '')) > 300 or char_length(coalesce(new.landmark, '')) > 300 then raise exception 'Manzil juda uzun: 300 belgidan oshmasin' using errcode = 'P0001'; end if;
  end if;
  return new;
end $$;
drop trigger if exists orders_text_trg on orders;
create trigger orders_text_trg before insert on orders for each row execute function text_limits();
drop trigger if exists products_text_trg on products;
create trigger products_text_trg before insert or update of name, description, unit, category, price, old_price, stock on products for each row execute function text_limits();
drop trigger if exists stores_text_trg on stores;
create trigger stores_text_trg before insert or update of description, address, landmark on stores for each row execute function text_limits();
revoke all on function text_limits() from public, anon, authenticated;

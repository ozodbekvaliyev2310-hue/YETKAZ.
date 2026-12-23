-- =====================================================================
-- 022: Serverga chiqishdan oldingi himoya. 021 dan keyin ishga tushiring (qayta ishga tushirsa ham zarar qilmaydi)
--   1) Telefon + buyurtma raqamini terib-topib, birovning manzilini ko'rib bo'lmaydi: bitta raqamga soatiga 10 ta xato urinish
--   2) Kirmagan odam jadvallarga umuman yoza olmaydi (RLS ustiga ikkinchi qulf)
-- =====================================================================
create table if not exists find_attempts (
  phone text not null,
  at    timestamptz not null default now()
);
create index if not exists find_attempts_idx on find_attempts(phone, at);
alter table find_attempts enable row level security;
revoke all on find_attempts from anon, authenticated;

-- Topilmasa NULL qaytadi (xato ko'tarilsa urinish yozuvi ham bekor bo'lib qolardi)
create or replace function find_order(p_phone text, p_order_id bigint) returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g'); v_token uuid;
begin
  if v_phone ~ '^[0-9]{9}$' then v_phone := '+998' || v_phone; end if;
  if v_phone ~ '^998[0-9]{9}$' then v_phone := '+' || v_phone; end if;
  if v_phone !~ '^\+998[0-9]{9}$' then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended('find:' || v_phone, 0));
  if (select count(*) from find_attempts where phone = v_phone and at > now() - interval '1 hour') >= 10 then
    raise exception 'Ko''p urinish bo''ldi. 1 soatdan keyin qayta urining yoki kafega qo''ng''iroq qiling' using errcode = 'P0001';
  end if;
  select tracking_token into v_token from orders where id = p_order_id and customer_phone = v_phone;
  if v_token is null then
    insert into find_attempts(phone) values (v_phone);
    delete from find_attempts where at < now() - interval '1 day';
  end if;
  return v_token;
end $$;
revoke all on function find_order(text, bigint) from public;
grant execute on function find_order(text, bigint) to anon, authenticated;

revoke insert, update, delete, truncate on all tables in schema public from anon;

create index if not exists order_items_product_idx on order_items(product_id);
create index if not exists payments_order_idx on payments(order_id);

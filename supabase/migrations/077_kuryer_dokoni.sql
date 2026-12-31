-- 077 (1-yanvar): kuryer o'z do'konini ko'radi. 074 dan keyin stores_full() kuryerga bo'sh qaytardi:
-- panel tepasida do'kon nomi yo'q edi va do'kon muzlasa kuryer buni ko'rmasdi.
create or replace function stores_full() returns setof stores language sql stable security definer set search_path to 'public' as $$
  select * from stores where (select is_admin()) or owner_id = (select auth.uid()) or id = (select auth_store_id())
    or id = (select p.store_id from profiles p where p.id = (select live_uid()) and p.role = 'courier')
$$;
-- Dam olayotgan kuryerning qo'lida tugamagan zakaz bo'lsa, bot buni eslatadi
create or replace function chat_open_orders(p_chat bigint) returns int language sql stable security definer set search_path to 'public' as $$
  select count(*)::int from orders o where o.courier_id in (select user_id from tg_links where chat_id = p_chat) and o.status in ('TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY')
$$;
revoke execute on function chat_open_orders(bigint) from public, anon, authenticated;
grant execute on function chat_open_orders(bigint) to service_role;

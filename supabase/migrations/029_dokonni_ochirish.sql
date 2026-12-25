-- =====================================================================
-- 029: Super Admin yopilgan do'konni butunlay o'chiradi — egasining raqami bo'shaydi va yangi do'kon ochsa bo'ladi. 028 dan keyin
-- Buyurtmasi bor do'kon o'chirilmaydi (hisob-kitob tarixi saqlanadi)
-- =====================================================================
create or replace function admin_delete_store(p_store uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s stores%rowtype; o profiles%rowtype;
begin
  if not coalesce(is_super_admin(), false) then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  select * into s from stores where id = p_store for update;
  if not found then raise exception 'Do''kon topilmadi' using errcode = 'P0001'; end if;
  if s.status <> 'BLOCKED' then raise exception 'Avval do''konni yoping' using errcode = 'P0001'; end if;
  if exists (select 1 from orders where store_id = s.id) then
    raise exception 'Bu do''konda buyurtmalar tarixi bor, shuning uchun o''chirilmaydi. U mijozlarga ko''rinmaydi' using errcode = 'P0001';
  end if;
  select * into o from profiles where id = s.owner_id;
  update orders set courier_id = null where courier_id in (select id from profiles where store_id = s.id and panel is not null);
  delete from auth.users where id in (select id from profiles where store_id = s.id and panel is not null);
  update profiles set role = 'customer', region_id = null where store_id = s.id and id <> s.owner_id and role in ('manager', 'courier');
  delete from stores where id = s.id;
  if o.role = 'seller' then
    update orders set customer_id = null where customer_id = o.id;
    delete from auth.users where id = o.id;
  end if;
  perform log_audit('Super Admin', s.name || ' butunlay o''chirildi');
end $$;
revoke all on function admin_delete_store(uuid) from public, anon;
grant execute on function admin_delete_store(uuid) to authenticated;
-- O'chirilgan do'konning rasmlari ombordan ham o'chsin
do $$ begin
  drop policy if exists images_admin_delete on storage.objects;
  create policy images_admin_delete on storage.objects for delete to authenticated using (bucket_id = 'images' and (select public.is_super_admin()));
exception when undefined_table or invalid_schema_name or insufficient_privilege then null; end $$;

-- =====================================================================
-- 014: Email yo'q — telefon raqami va parol bilan kirish. 013 dan keyin ishga tushiring
-- Supabase hisobi ichkarida <raqam>@tel.yetkaz.invalid manzili bilan turadi: ".invalid" hech qachon
-- haqiqiy pochta bo'lmaydi, shuning uchun parolni email orqali birov tiklab ololmaydi.
-- =====================================================================
create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles(id, email, full_name, phone, home_region, home_district, home_mfy, avatar_url, password_set_at)
  values (new.id, new.email,
          left(coalesce(new.raw_user_meta_data->>'full_name', ''), 80),
          -- telefon kirish raqamidan olinadi, odam yozgan qo'shimcha ma'lumotdan emas
          case when new.email ~ '^998[0-9]{9}@tel\.yetkaz\.invalid$' then '+' || split_part(new.email, '@', 1)
               else coalesce(new.raw_user_meta_data->>'phone', '') end,
          (select id from regions where id = new.raw_user_meta_data->>'home_region'),
          nullif(new.raw_user_meta_data->>'home_district', ''),
          nullif(new.raw_user_meta_data->>'home_mfy', ''),
          nullif(new.raw_user_meta_data->>'avatar_url', ''),
          case when new.raw_user_meta_data->>'own_password' = '1' then now() end)
  on conflict (id) do nothing;
  return new;
end $$;
revoke all on function handle_new_user() from public, anon, authenticated;

-- Parolni unutgan odamga vaqtinchalik parol. Kim bera oladi:
--   Super Admin — hammaga (boshqa Super Admindan tashqari); kafe egasi — faqat o'z menejeri va kuryeriga.
-- Eski parol va ochiq kirishlar bekor bo'ladi; odam kirgach o'ziga yangi parol qo'yadi.
create or replace function reset_user_password(p_user uuid) returns text
language plpgsql security definer set search_path = public as $$
declare p profiles%rowtype; v_code text; a constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
begin
  if auth.uid() is null then raise exception 'Avval tizimga kiring' using errcode = 'P0001'; end if;
  select * into p from profiles where id = p_user for update;
  if not found or p.id = auth.uid() or p.role = 'super_admin'
     or not (is_super_admin() or (p.role in ('manager', 'courier') and p.store_id is not null
             and exists (select 1 from stores s where s.id = p.store_id and s.owner_id = auth.uid()))) then
    raise exception 'Bu odamning parolini tiklashga ruxsat yo''q' using errcode = 'P0001';
  end if;
  select string_agg(substr(a, 1 + (('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6))::bit(24)::int % 31), 1), '')
    into v_code from generate_series(1, 10);
  v_code := v_code || (floor(random() * 8) + 2)::int; -- kamida bitta raqam
  update auth.users set encrypted_password = extensions.crypt(v_code, extensions.gen_salt('bf', 10)), updated_at = now() where id = p.id;
  delete from auth.sessions where user_id = p.id;
  update profiles set password_set_at = null where id = p.id;
  perform log_audit('Parol', coalesce(nullif(p.full_name, ''), p.phone) || ' uchun vaqtinchalik parol berildi');
  return v_code;
end $$;
revoke all on function reset_user_password(uuid) from public, anon;
grant execute on function reset_user_password(uuid) to authenticated;

-- =====================================================================
-- 026: Kafe egasi parolni ariza yuborishdan OLDIN qo'yadi; Super Admin o'z do'konini ham boshqaradi. 025 dan keyin
-- =====================================================================

-- Super Admin o'zi do'kon ochsa, roli admin bo'lib qoladi — lekin O'Z do'konining panelidan to'liq foydalanadi (rasm, hisobot)
create or replace function auth_store_id() returns uuid
language sql stable security definer set search_path = public as $$
  select p.store_id from profiles p
   where p.id = auth.uid()
     and (p.role in ('seller', 'manager')
          or (p.role = 'super_admin' and exists (select 1 from stores s where s.id = p.store_id and s.owner_id = p.id)))
$$;

-- Parolsiz hisobdan ariza o'tmaydi (Telegram orqali ochilgan va admin hisoblaridan tashqari)
create or replace function store_needs_password() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and auth.uid() = new.owner_id and exists (
    select 1 from profiles p where p.id = new.owner_id and p.role = 'customer' and p.password_set_at is null
       and coalesce(p.email, '') !~ '^tg[0-9]+@telegram\.yetkaz\.app$') then
    raise exception 'Avval panel uchun parol qo''ying' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function store_needs_password() from public;
drop trigger if exists stores_password_trg on stores;
create trigger stores_password_trg before insert on stores for each row execute function store_needs_password();

-- =====================================================================
-- YETKAZ 040: sotuvchi ham buyurtma qabulini vaqtincha to'xtata oladi
-- Sotuvchi yopsa, ertalab 05:00 da (Toshkent) o'zi ochiladi: unutib qo'yilmaydi. Admin paneli yopganini sotuvchi ocholmaydi.
-- =====================================================================
alter table stores add column if not exists paused_at timestamptz; -- faqat sotuvchi yopgan bo'lsa to'ladi

create or replace function stores_pause() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.is_open is distinct from old.is_open or new.paused_at is distinct from old.paused_at then
    new.paused_at := case when new.is_open then null
                          when current_setting('yetkaz.sotuvchi', true) = '1' then now()
                          when new.is_open is distinct from old.is_open then null
                          else old.paused_at end;
  end if;
  return new;
end $$;
drop trigger if exists stores_pause_trg on stores;
create trigger stores_pause_trg before update on stores for each row execute function stores_pause();

create or replace function seller_set_open(p_open boolean) returns void
language plpgsql security definer set search_path = public as $$
declare s stores%rowtype;
begin
  select st.* into s from stores st join profiles p on p.store_id = st.id where p.id = auth.uid() for update of st;
  if not found or p_open is null or not coalesce(is_store_seller(s.id), false) then raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001'; end if;
  if s.is_open = p_open then return; end if;
  if p_open and s.paused_at is null then raise exception 'Do''konni Admin paneli yopgan. Uni o''sha yerdan ochadi' using errcode = 'P0001'; end if;
  perform set_config('yetkaz.sotuvchi', '1', true);
  update stores set is_open = p_open where id = s.id;
  perform set_config('yetkaz.sotuvchi', '0', true);
  perform log_audit('Do''kon', s.name || ': sotuvchi buyurtma qabulini ' || case when p_open then 'yoqdi' else 'to''xtatdi' end);
end $$;

create or replace function reopen_paused() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update stores set is_open = true where not is_open and paused_at is not null and work_day(paused_at) < work_day();
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function seller_set_open(boolean), reopen_paused() from public, anon, authenticated;
grant execute on function seller_set_open(boolean) to authenticated;

do $$ begin
  if to_regprocedure('cron.schedule(text,text,text)') is not null then
    perform cron.schedule('yetkaz-qabul', '1,11,21 0 * * *', 'select public.reopen_paused()'); -- 05:01, 05:11, 05:21 Toshkent
  end if;
exception when others then raise notice 'cron: %', sqlerrm; end $$;

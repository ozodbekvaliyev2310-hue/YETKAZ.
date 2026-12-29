-- 058: mahsulotlar ko'rinishini (qatorda 1 ta yoki 2 ta) do'kon egasi tanlaydi. Yangi do'kon tasdiqlanganda turiga mosi o'zi qo'yiladi

create or replace function public.store_set_layout(p_layout text) returns void
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_name text;
begin
  -- do'kon egasi (PRO paneli) yoki shu do'konning Admin paneli
  select s.id into v_id from stores s where s.owner_id = live_uid() or s.id = my_boss_store() limit 1;
  if v_id is null then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  if p_layout is null or p_layout not in ('A', 'B') then raise exception 'Ko''rinishni tanlang' using errcode = 'P0001'; end if;
  update stores set layout = p_layout where id = v_id and layout is distinct from p_layout returning name into v_name;
  if found then perform log_audit('Do''kon', v_name || ': ko''rinish ' || case p_layout when 'A' then 'A (qatorda 1 ta)' else 'B (qatorda 2 ta)' end); end if;
end $$;
revoke all on function public.store_set_layout(text) from public, anon;
grant execute on function public.store_set_layout(text) to authenticated;

-- Birinchi marta tasdiqlanganda: "Do'kon" turiga 2 tadan, qolganiga katta rasm (src/lib/prep.ts → suggestLayout)
create or replace function public.store_first_layout() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.status = 'APPROVED' and old.status is distinct from 'APPROVED' and old.approved_at is null and new.layout is null then
    new.layout := case when new.category in ('Do‘kon', 'Do''kon') then 'B' else 'A' end;
  end if;
  return new;
end $$;
revoke all on function public.store_first_layout() from public, anon, authenticated;
drop trigger if exists stores_first_layout_trg on public.stores;
create trigger stores_first_layout_trg before update of status on public.stores for each row execute function public.store_first_layout();

-- =====================================================================
-- 015: Ariza raqami — chiroyli 4 xonali son (7676, 8888, 9898, 8889). 014 dan keyin ishga tushiring
-- =====================================================================
alter table stores add column if not exists app_no int;
create unique index if not exists stores_app_no_idx on stores(app_no);

-- Avval ko'pi bilan 2 xil raqamdan iborat sonlar (576 ta: 7777, 7676, 7766, 7667, 8889...) tasodifiy beriladi;
-- ular tugasa — bo'sh qolgan istalgan 4 xonali son, keyin 5 xonali. Raqam hech qachon takrorlanmaydi
create or replace function next_app_no() returns int
language plpgsql security definer set search_path = public as $$
declare v int;
begin
  perform pg_advisory_xact_lock(76767676); -- bir vaqtda kelgan ikki ariza bir xil raqam olmaydi
  select n into v from generate_series(1000, 9999) n
   where not exists (select 1 from stores s where s.app_no = n)
   order by (select count(distinct c) from regexp_split_to_table(n::text, '') c) > 2, random() limit 1;
  if v is null then
    select n into v from generate_series(10000, 99999) n
     where not exists (select 1 from stores s where s.app_no = n)
     order by (select count(distinct c) from regexp_split_to_table(n::text, '') c), random() limit 1;
  end if;
  return v;
end $$;
revoke all on function next_app_no() from public, anon, authenticated;

create or replace function stores_app_no() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.app_no := next_app_no(); -- raqamni faqat baza beradi
  return new;
end $$;
revoke all on function stores_app_no() from public, anon, authenticated;
drop trigger if exists stores_app_no_trg on stores;
create trigger stores_app_no_trg before insert on stores for each row execute function stores_app_no();

-- Oldingi arizalar ham raqam oladi
do $$ declare r record; begin
  for r in select id from stores where app_no is null order by created_at loop
    update stores set app_no = next_app_no() where id = r.id;
  end loop;
end $$;

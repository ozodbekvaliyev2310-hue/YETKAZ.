-- YETKAZ 042: har do'konning QR manzili yagona va abadiy.
-- Do'kon o'chirilsa ham manzili boshqasiga berilmaydi, chop etilgan QR hech qachon begona do'konga olib bormaydi.
create table if not exists store_slugs (
  slug       text primary key,
  store_id   uuid not null,
  created_at timestamptz not null default now()
);
alter table store_slugs enable row level security;
revoke all on store_slugs from public, anon, authenticated;
insert into store_slugs(slug, store_id) select slug, id from stores on conflict (slug) do nothing;

create or replace function store_slug_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_base text; v_slug text; n int := 1;
begin
  if tg_op = 'UPDATE' then
    if new.slug is distinct from old.slug then
      raise exception 'Do''kon manzili o''zgarmaydi: chop etilgan QR kodlar shunga bog''langan' using errcode = 'P0001';
    end if;
    return new;
  end if;
  -- bir xil nomli ikki do'kon bir vaqtda ochilsa, navbat bilan
  perform pg_advisory_xact_lock(hashtextextended('store_slugs', 0));
  -- zaxiradan tiklash: o'z manzili o'zida qoladi
  if exists (select 1 from store_slugs where slug = new.slug and store_id = new.id) then return new; end if;
  -- 40 belgigacha: manzil qisqa bo'lsa QR katakchalari yirik chiqadi
  v_base := coalesce(nullif(trim(both '-' from left(slugify(coalesce(new.slug, new.name)), 40)), ''), 'kafe');
  v_slug := v_base;
  while exists (select 1 from store_slugs where slug = v_slug) or exists (select 1 from stores where slug = v_slug) loop
    n := n + 1; v_slug := v_base || '-' || n;
  end loop;
  new.slug := v_slug;
  insert into store_slugs(slug, store_id) values (v_slug, new.id);
  return new;
end $$;
drop trigger if exists stores_slug_guard on stores;
create trigger stores_slug_guard before insert or update of slug on stores for each row execute function store_slug_guard();
revoke all on function store_slug_guard() from public, anon, authenticated;

-- ariza funksiyasi nomni o'zi bermaydi: yagona manzilni yuqoridagi qoida tanlaydi
do $yk$
declare v_oid oid; f text; g text;
begin
  select oid into v_oid from pg_proc where proname = 'register_store' and pronamespace = 'public'::regnamespace and prosrc like '%p_card_agreed%';
  if v_oid is null then raise exception '042: register_store topilmadi'; end if;
  f := pg_get_functiondef(v_oid);
  if f like '%-- 042%' then return; end if;
  g := regexp_replace(f, '  while exists \(select 1 from stores where slug = v_slug\) loop.*?end loop;', '  -- 042: yagona manzilni store_slug_guard tanlaydi');
  if g = f then raise exception '042: manzil qatori topilmadi'; end if;
  execute g;
end $yk$;

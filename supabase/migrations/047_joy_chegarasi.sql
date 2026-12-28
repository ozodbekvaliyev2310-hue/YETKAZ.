-- YETKAZ 047: bepul tarif chegarasi yaqinlashsa sayt egasiga Telegram xabari
-- Rasm ombori va baza hajmi har kuni tekshiriladi. 80, 90 va 95 foizda bir martadan xabar, joy bo'shatilmasa haftada bir eslatma.
-- Trafik (egress) hajmini baza ko'ra olmaydi: u Supabase → Usage sahifasida.
create table if not exists platform_limits (
  kind    text primary key check (kind in ('rasm', 'baza')),
  max_mb  int not null check (max_mb between 100 and 10000000),
  told    int not null default 0,
  told_at timestamptz
);
alter table platform_limits enable row level security;
revoke all on platform_limits from anon, authenticated;
insert into platform_limits(kind, max_mb) values ('rasm', 1024), ('baza', 500) on conflict (kind) do nothing;

create or replace function platform_usage() returns table(kind text, max_mb int, used_mb numeric, pct int)
language plpgsql stable security definer set search_path = public as $$
declare v_files bigint := 0;
begin
  if to_regclass('storage.objects') is not null then
    begin
      execute 'select coalesce(sum((metadata->>''size'')::bigint), 0) from storage.objects' into v_files;
    exception when undefined_column then v_files := 0;
    end;
  end if;
  return query
    select l.kind, l.max_mb, round(u.b / 1048576.0, 1), floor(u.b * 100.0 / (l.max_mb * 1048576.0))::int
      from platform_limits l
      cross join lateral (select case l.kind when 'rasm' then v_files else pg_database_size(current_database()) end as b) u
     order by l.kind desc;
end $$;
revoke all on function platform_usage() from public, anon, authenticated;

create or replace function check_platform_limits() returns int
language plpgsql security definer set search_path = public as $$
declare r record; v_level int; v_items jsonb := '[]'; v_told int; v_at timestamptz;
begin
  for r in select * from platform_usage() loop
    v_level := case when r.pct >= 95 then 95 when r.pct >= 90 then 90 when r.pct >= 80 then 80 else 0 end;
    select told, told_at into v_told, v_at from platform_limits l where l.kind = r.kind for update;
    if v_level > v_told or (v_level > 0 and v_at < now() - interval '7 days') then
      v_items := v_items || jsonb_build_object('kind', r.kind, 'pct', r.pct, 'used', r.used_mb, 'max', r.max_mb);
      update platform_limits l set told = v_level, told_at = now() where l.kind = r.kind;
    elsif v_level < v_told then
      update platform_limits l set told = v_level where l.kind = r.kind; -- joy bo'shadi: keyingi safar yana aytiladi
    end if;
  end loop;
  if jsonb_array_length(v_items) > 0 then
    perform notify_call(jsonb_build_object('event', 'limit', 'items', v_items), 'admin-bot');
  end if;
  return jsonb_array_length(v_items);
end $$;
revoke all on function check_platform_limits() from public, anon, authenticated;

-- Super Admin → Sozlamalar: hozirgi holat; pullik tarifga o'tilganda chegara shu yerda oshiriladi
create or replace function admin_platform_limits(p_kind text default null, p_max_mb int default null) returns json
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from profiles where id = auth.uid() and role = 'super_admin') then
    raise exception 'Ruxsat yo''q' using errcode = 'P0001';
  end if;
  if p_kind is not null then
    if p_max_mb is null or p_max_mb not between 100 and 10000000 then raise exception 'Chegara kamida 100 MB' using errcode = 'P0001'; end if;
    update platform_limits set max_mb = p_max_mb, told = 0, told_at = null where kind = p_kind;
  end if;
  return (select json_agg(u) from platform_usage() u);
end $$;
revoke all on function admin_platform_limits(text, int) from public, anon;
grant execute on function admin_platform_limits(text, int) to authenticated;

do $$ begin
  if to_regprocedure('cron.schedule(text,text,text)') is not null then
    perform cron.schedule('yetkaz-joy', '0 5 * * *', 'select public.check_platform_limits()'); -- Toshkentda 10:00
  end if;
exception when others then null; end $$;

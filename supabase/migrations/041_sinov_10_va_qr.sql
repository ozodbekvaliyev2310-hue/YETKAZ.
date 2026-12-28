-- =====================================================================
-- YETKAZ 041: bepul sinov faqat 10 ta do'konga, hamma do'konga QR shartlari
-- Qayta ishga tushirsa ham buzilmaydi.
-- =====================================================================

-- 1. BEPUL JOYLAR. Hisob shu yangilanishdan boshlanadi: undan oldingi sinov do'konlari kirmaydi
alter table settings add column if not exists trial_slots int not null default 10 check (trial_slots between 0 and 10000);
alter table settings add column if not exists trial_since timestamptz not null default now();
update plans set description = '7 kun to‘liq ishlab ko‘ring, to‘lovsiz. Bitta raqamga 1 marta. Joylar soni cheklangan.'
 where id = 'TRIAL' and description = '7 kun to‘liq ishlab ko‘ring, to‘lovsiz. Bitta raqamga 1 marta.';

-- Bitta do'kon ikki raqam yozadi (egasi va kafe telefoni) — bitta joy hisoblanadi. O'chirilgan do'kon ham joyni band qiladi
create or replace function trial_left(p_except uuid default null) returns int
language sql stable security definer set search_path = public as $$
  select greatest(0, s.trial_slots - (select count(distinct coalesce(f.store_id::text, f.phone)) from free_trials f
                                       where f.used_at >= s.trial_since and f.store_id is distinct from p_except))::int
    from settings s where s.id = 1
$$;

-- Joy faqat admin tasdiqlaganda band bo'ladi. Panel ham, Telegram bot ham shu yerdan o'tadi; ikki tasdiq bir vaqtda bo'lsa navbat bilan
create or replace function trial_slot_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('trial_slots', 0));
  if coalesce(trial_left(new.store_id), 0) < 1 then
    raise exception 'Bepul sinov joylari tugagan. Do''konni oylik tarif bilan oching' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists free_trials_slot_trg on free_trials;
create trigger free_trials_slot_trg before insert on free_trials for each row execute function trial_slot_guard();

create or replace function store_trial_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from plans where id = new.plan_id and is_trial) then
    if exists (select 1 from free_trials where phone = any (trial_phones(new.owner_id, new.phone))) then
      raise exception 'Bu raqam bilan bepul sinov ishlatilgan. “Oylik” tarifni tanlang' using errcode = 'P0001';
    end if;
    if tg_op = 'INSERT' and coalesce(trial_left(), 0) < 1 then
      raise exception 'Bepul sinov joylari tugagan. “Oylik” tarifni tanlang' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;

-- Joy qolmagan bo'lsa admin oynasi oylik to'lovni so'raydi
create or replace function admin_trial_free(p_store uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare s stores%rowtype;
begin
  if not coalesce(is_super_admin(), false) then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  select * into s from stores where id = p_store;
  if not found then return false; end if;
  return not s.trial_used and trial_left(p_store) > 0 and not exists (select 1 from free_trials where phone = any (trial_phones(s.owner_id, s.phone)));
end $$;

create or replace function app_boot() returns json
language sql stable security invoker set search_path = public as $$
  select json_build_object(
    'now',       floor(extract(epoch from clock_timestamp()) * 1000)::bigint,
    'settings',  (select to_jsonb(s) || jsonb_build_object('trial_left', trial_left()) from settings s where id = 1),
    'regions',   (select coalesce(json_agg(r order by r.sort), '[]'::json) from regions r),
    'districts', (select coalesce(json_agg(d order by d.id), '[]'::json) from districts d),
    'plans',     (select coalesce(json_agg(p order by p.sort), '[]'::json) from plans p))
$$;

-- 2. QR SHARTLARI: bepul va oylik tarifda bir xil
do $yk$
declare v_oid oid; f text; g text;
begin
  select oid into v_oid from pg_proc where proname = 'register_store' and pronamespace = 'public'::regnamespace and prosrc like '%p_card_agreed%';
  if v_oid is null then raise exception '041: register_store topilmadi'; end if;
  f := pg_get_functiondef(v_oid);
  if f like '%-- 041%' then return; end if;
  g := replace(f, 'if v_trial and not coalesce(p_card_agreed, false) then', 'if not coalesce(p_card_agreed, false) then -- 041: hamma tarifda');
  if g = f then raise exception '041: rozilik sharti topilmadi'; end if; f := g;
  g := replace(f, 'Bepul sinov uchun QR vizitka shartini belgilang', 'Do''''kon shartlariga rozilikni belgilang. Belgi ko''''rinmasa, sahifani yangilang');
  if g = f then raise exception '041: rozilik matni topilmadi'; end if; f := g;
  g := replace(f, 'case when v_trial then now() end', 'now()');
  if g = f then raise exception '041: rozilik vaqti topilmadi'; end if;
  execute g;
end $yk$;

-- Do'kon admini "chiqardim" deb belgilaydi: joy — eshik va kassa, stol — har stol, vizitka — 500 ta
alter table stores add column if not exists qr_done text[] not null default '{}';
create or replace function store_qr_done(p_key text, p_done boolean) returns text[]
language plpgsql security definer set search_path = public as $$
declare v_store uuid := my_boss_store(); r text[];
begin
  if v_store is null then raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001'; end if;
  if p_key is null or p_key not in ('joy', 'stol', 'vizitka') then raise exception 'Noto''g''ri belgi' using errcode = 'P0001'; end if;
  update stores set qr_done = case when p_done then array(select distinct x from unnest(qr_done || p_key) x order by x) else array_remove(qr_done, p_key) end
   where id = v_store returning qr_done into r;
  return r;
end $$;

revoke all on function trial_left(uuid), trial_slot_guard(), store_trial_guard(), store_qr_done(text, boolean) from public, anon, authenticated;
grant execute on function trial_left(uuid) to anon, authenticated;
grant execute on function store_qr_done(text, boolean) to authenticated;

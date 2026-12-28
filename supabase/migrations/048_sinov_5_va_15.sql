-- =====================================================================
-- YETKAZ 048: birinchi 5 do'kon — 7 kun bepul; joy tugagach — 15 kun 77 000 so'm; sinovdan keyin hamma — oylik 199 000 so'm
-- Sinov (bepuli ham, pullisi ham) bitta raqamga 1 marta: 7 kun ishlatgan do'kon 15 kunlikni ololmaydi.
-- Qayta ishga tushirsa ham buzilmaydi: admin o'zgartirgan narx va joylar soniga tegilmaydi.
-- =====================================================================
do $$
begin
  if not exists (select 1 from plans where id = 'SINOV15') then
    insert into plans (id, name, price, max_products, max_staff, description, sort, period_days, is_trial, is_custom)
    values ('SINOV15', 'Sinov — 15 kun', 77000, 100, 3, '15 kun to‘liq ishlab ko‘ring. Faqat yangi do‘konga, bitta raqamga 1 marta.', 2, 15, true, false);
    update plans set sort = 3 where id = 'START';
    update plans set sort = 4 where id = 'INDIVIDUAL';
    -- shu yangilanish birinchi marta qo'yilyapti: bepul joylar 10 emas, 5 ta
    alter table settings alter column trial_slots set default 5;
    update settings set trial_slots = 5 where id = 1 and trial_slots = 10;
  end if;
end $$;

alter table free_trials add column if not exists paid boolean not null default false;
alter table stores add column if not exists trial_moved boolean not null default false; -- bepul joy yetmay, 15 kunlikka o'tgan ariza

-- Joyni faqat bepul sinov band qiladi
create or replace function trial_left(p_except uuid default null) returns int
language sql stable security definer set search_path = public as $$
  select greatest(0, s.trial_slots - (select count(distinct coalesce(f.store_id::text, f.phone)) from free_trials f
                                       where not f.paid and f.used_at >= s.trial_since and f.store_id is distinct from p_except))::int
    from settings s where s.id = 1
$$;

create or replace function trial_slot_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.paid := coalesce((select p.price > 0 from stores s join plans p on p.id = s.plan_id where s.id = new.store_id), false);
  if new.paid then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended('trial_slots', 0));
  if coalesce(trial_left(new.store_id), 0) < 1 then
    raise exception 'Bepul sinov joylari tugagan. Do''konni 15 kunlik sinov yoki oylik tarif bilan oching' using errcode = 'P0001';
  end if;
  return new;
end $$;

-- Bepul joy tugadi: navbatda turgan bepul arizalar 15 kunlik sinovga o'tadi (egasi panelida tushuntiriladi, pul o'zi yechilmaydi)
create or replace function trial_move_pending() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_next text;
begin
  if coalesce(trial_left(), 0) > 0 then
    -- admin joyni ko'paytirdi: 15 kunlikka o'tgan, hali ochilmagan arizalar bepulga qaytadi
    if tg_table_name = 'settings' then
      select id into v_next from plans where is_trial and price = 0 order by sort limit 1;
      if v_next is not null then
        update stores set plan_id = v_next, trial_moved = false
         where status = 'PENDING' and trial_moved and plan_id in (select id from plans where is_trial and price > 0);
      end if;
    end if;
    return null;
  end if;
  select id into v_next from plans where is_trial and price > 0 order by sort limit 1;
  if v_next is null then return null; end if;
  update stores s set plan_id = v_next, trial_moved = true
   where s.status = 'PENDING' and s.plan_id in (select id from plans where is_trial and price = 0)
     and not (tg_table_name = 'free_trials' and s.id in (select store_id from free_trials where store_id is not null));
  return null;
end $$;
drop trigger if exists free_trials_move_trg on free_trials;
create trigger free_trials_move_trg after insert on free_trials for each statement execute function trial_move_pending();
drop trigger if exists settings_trial_move_trg on settings;
create trigger settings_trial_move_trg after update of trial_slots on settings for each statement execute function trial_move_pending();

create or replace function store_trial_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_price int;
begin
  select price into v_price from plans where id = new.plan_id and is_trial;
  if not found then return new; end if;
  if exists (select 1 from free_trials where phone = any (trial_phones(new.owner_id, new.phone))) then
    raise exception 'Bu raqam bilan sinov ishlatilgan. “Oylik” tarifni tanlang' using errcode = 'P0001';
  end if;
  if tg_op = 'INSERT' then
    if v_price = 0 and coalesce(trial_left(), 0) < 1 then
      raise exception 'Bepul joylar tugagan. “Sinov — 15 kun” yoki “Oylik” tarifni tanlang' using errcode = 'P0001';
    end if;
    if v_price > 0 and coalesce(trial_left(), 0) > 0 and exists (select 1 from plans where is_trial and price = 0) then
      raise exception 'Hozir bepul joy bor: 7 kunlik bepul sinovni tanlang' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;

-- Admin oynasi: tanlangan sinovni berish mumkinmi (raqam ishlatmagan; bepulida joy ham bor). Bo'lmasa oylik to'lov so'raladi
create or replace function admin_trial_free(p_store uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare s stores%rowtype; v_price int;
begin
  if not coalesce(is_super_admin(), false) then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  select * into s from stores where id = p_store;
  if not found then return false; end if;
  select price into v_price from plans where id = s.plan_id and is_trial;
  return not s.trial_used and (coalesce(v_price, 0) > 0 or trial_left(p_store) > 0)
     and not exists (select 1 from free_trials where phone = any (trial_phones(s.owner_id, s.phone)));
end $$;
revoke all on function trial_slot_guard(), trial_move_pending(), store_trial_guard() from public, anon, authenticated;

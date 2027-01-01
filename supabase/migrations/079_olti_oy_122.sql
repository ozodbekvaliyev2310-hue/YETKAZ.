-- 079 (1-yanvar 2027, egasi belgiladi): Oylik — birinchi 6 oy 122 000 dan, 7-oydan 199 000. 3 oylik — doim 399 000, xohlagan payt (arizada ham, sinovdan keyin ham).
-- To'langan muddatlar o'zgarmaydi.
alter table stores add column if not exists paid_months int not null default 0 check (paid_months >= 0); -- jami to'langan oylar (sinov kirmaydi)
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'plans' and column_name = 'first_months') then
    alter table plans add column first_months int not null default 6 check (first_months between 0 and 24);
    update plans set price = 199000, first_price = 122000, first_months = 6 where id = 'START';
    update plans set price = 399000, description = 'Narxi o‘zgarmaydi. Xohlagan payt tanlaysiz.' where id = 'UCHOY';
    update stores set paid_months = greatest(1, round(extract(epoch from plan_paid_until - coalesce(approved_at, created_at)) / 2592000)::int) where first_used and paid_months = 0 and plan_paid_until is not null;
  end if;
end $$;

create or replace function store_due(p_store uuid, out amount int, out kind text) language plpgsql stable security definer set search_path to 'public' as $$
declare s stores%rowtype; p plans%rowtype;
begin
  select * into s from stores where id = p_store;
  select * into p from plans where id = s.plan_id;
  if p.is_trial then
    if s.status = 'PENDING' and not s.trial_used then amount := coalesce(s.custom_price, p.price); kind := 'sinov'; return; end if;
    select * into p from plans where not is_trial and not is_custom and months = 1 order by sort limit 1;
  end if;
  kind := case when p.months > 1 and s.custom_price is null then p.months || ' oylik' else '1 oy' end;
  amount := case when s.custom_price is not null or p.is_custom then s.custom_price when p.months > 1 then p.price
                 when s.paid_months < p.first_months and p.first_price is not null then p.first_price else coalesce(s.launch_price, p.price) end;
end $$;

-- 078 dagi "birinchi oydan keyin" sharti yo'q
create or replace function plan_first_guard() returns trigger language plpgsql security definer set search_path to 'public' as $$ begin return new; end $$;

/* To'lov: qaysi tarif va necha oy. p_plan bo'sh bo'lsa — do'konning o'z tarifi (oyi to'g'ri kelsa), aks holda oylik */
create or replace function admin_pay(p_store uuid, p_plan text, p_months int) returns void language plpgsql security definer set search_path to 'public' as $$
declare v_plan text; s stores%rowtype;
begin
  if not coalesce(is_super_admin(), false) then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  if p_months is null or p_months not between 1 and 24 then raise exception 'Oy soni 1–24' using errcode = 'P0001'; end if;
  select * into s from stores where id = p_store for update;
  if exists (select 1 from plans where id = s.plan_id and not is_custom) then
    select id into v_plan from plans where id = coalesce(p_plan, s.plan_id) and not is_trial and not is_custom and p_months % months = 0;
    if v_plan is null and p_plan is not null then raise exception 'Tarif va oy soni mos emas' using errcode = 'P0001'; end if;
    if v_plan is null then select id into v_plan from plans where not is_trial and not is_custom and months = 1 order by sort limit 1; end if;
    if v_plan is null then raise exception 'Oylik tarif topilmadi' using errcode = 'P0001'; end if;
    update stores set plan_id = v_plan where id = p_store and plan_id <> v_plan;
  end if;
  perform admin_set_store_status(p_store, 'APPROVED', p_months);
end $$;
create or replace function admin_paid_months(p_store uuid, p_months int) returns void language sql security definer set search_path to 'public' as $$ select admin_pay(p_store, null, p_months) $$;

create or replace function choose_plan(p_plan text) returns void language plpgsql security definer set search_path to 'public' as $$
declare s stores%rowtype; p plans%rowtype;
begin
  select * into s from stores where owner_id = live_uid() for update;
  if not found or s.status <> 'APPROVED' then raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001'; end if;
  select * into p from plans where id = p_plan and not is_trial and not is_custom;
  if not found or s.trial_wait_until > now() or exists (select 1 from plans where id = s.plan_id and is_custom) then raise exception 'Bu tarifni tanlab bo''lmaydi' using errcode = 'P0001'; end if;
  if s.plan_id = p.id then return; end if;
  update stores set plan_id = p.id where id = s.id;
  perform log_audit('Egasi', s.name || ': keyingi to''lov → ' || p.name);
end $$;

do $m$
declare d text; r record; n int;
begin
  for r in select * from (values
    ('admin_set_store_status', 'first_used = first_used or (p_months > 0 and not v_plan.is_trial),', 'first_used = first_used or (p_months > 0 and not v_plan.is_trial),
         paid_months = paid_months + case when v_plan.is_trial then 0 else p_months end,'),
    -- botdan tasdiqlansa, 3 oylik ariza 3 oyga ochiladi
    ('bot_set_store_status', 'admin_set_store_status(p_store, ''APPROVED'', 1)', 'admin_set_store_status(p_store, ''APPROVED'', (select p.months from stores s join plans p on p.id = s.plan_id where s.id = p_store))'),
    ('store_app_payload', 'else coalesce(s.custom_price, s.launch_price, pl.price) end', 'else (select t.amount from store_due(s.id) t) end')
  ) x(fn, a, b) loop
    select pg_get_functiondef(p.oid) into strict d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = r.fn;
    continue when position(r.b in d) > 0;
    n := (length(d) - length(replace(d, r.a, ''))) / length(r.a);
    if n <> 1 then raise exception '079: % ichida kutilgan joy % marta topildi', r.fn, n; end if;
    execute replace(d, r.a, r.b);
  end loop;
end $m$;

revoke all on function admin_pay(uuid, text, int) from public, anon;
grant execute on function admin_pay(uuid, text, int) to authenticated;

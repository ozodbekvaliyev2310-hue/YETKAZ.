-- 080 (1-yanvar 2027, egasi belgiladi): birinchi 5 ta do'konga 10 kun bepul; joy to'lgach 15 kunlik 89 000 (har do'konga 1 marta); keyin faqat 30 kunlik 149 000 yoki 90 kunlik 399 000.
-- Muddat birinchi mahsulot joylangan paytdan (kuryer kutilmaydi, ko'pi bilan 7 kun). Eslatma 3 kun oldin. To'langan muddatlar o'zgarmaydi.
alter table stores add column if not exists next_plan text references plans(id); -- egasi tanlagan keyingi tarif: admin to'lovni tasdiqlagach amalga oshadi
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'stores' and column_name = 'used15') then
    alter table stores add column used15 boolean not null default false; -- "15 kunlik ishlatilgan"
    update stores s set used15 = true where exists (select 1 from free_trials f where f.store_id = s.id and f.paid);
    update plans set name = 'Bepul — 10 kun', price = 0, period_days = 10, description = '10 kun to‘liq ishlaysiz, to‘lovsiz. Joylar soni cheklangan.' where id = 'TRIAL';
    update plans set name = '15 kunlik', price = 89000, period_days = 15, description = '15 kunlik tarif faqat birinchi marta ulanadigan do‘konlar uchun.' where id = 'SINOV15';
    update plans set name = '30 kunlik', price = 149000, period_days = 30, first_price = null, description = '30 kun to‘liq ishlaysiz. 100 tagacha mahsulot.' where id = 'START';
    update plans set name = '90 kunlik', price = 399000, period_days = 90, first_price = null, description = '90 kun uchun bir marta to‘laysiz. 100 tagacha mahsulot.' where id = 'UCHOY';
    update settings set trial_slots = 5 where id = 1;
  end if;
end $$;

create or replace function store_due(p_store uuid, out amount int, out kind text) language plpgsql stable security definer set search_path to 'public' as $$
declare s stores%rowtype; p plans%rowtype;
begin
  select * into s from stores where id = p_store;
  select * into p from plans where id = coalesce(s.next_plan, s.plan_id);
  if p.is_trial then
    if s.status = 'PENDING' and not s.trial_used then amount := coalesce(s.custom_price, p.price); kind := 'sinov'; return; end if;
    select * into p from plans where not is_trial and not is_custom and months = 1 order by sort limit 1;
  end if;
  kind := case when s.custom_price is null and not p.is_custom then p.name else '1 oy' end;
  amount := case when s.custom_price is not null or p.is_custom then s.custom_price when p.months > 1 then p.price
                 when s.paid_months < p.first_months and p.first_price is not null then p.first_price else coalesce(s.launch_price, p.price) end;
end $$;

-- Egasi tanlaydi: hozirgi tarif va muddat o'zgarmaydi, admin to'lovni tasdiqlagach yangisi boshlanadi
create or replace function choose_plan(p_plan text) returns void language plpgsql security definer set search_path to 'public' as $$
declare s stores%rowtype; p plans%rowtype;
begin
  select * into s from stores where owner_id = live_uid() for update;
  if not found or s.status <> 'APPROVED' then raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001'; end if;
  select * into p from plans where id = p_plan and not is_trial and not is_custom;
  if not found or s.trial_wait_until > now() or exists (select 1 from plans where id = s.plan_id and is_custom) then raise exception 'Bu tarifni tanlab bo''lmaydi' using errcode = 'P0001'; end if;
  if coalesce(s.next_plan, s.plan_id) = p.id then return; end if;
  update stores set next_plan = p.id where id = s.id;
  perform log_audit('Egasi', s.name || ': keyingi to''lov → ' || p.name);
end $$;

do $m$
declare d text; r record; n int;
begin
  for r in select * from (values
    -- to'lov tasdiqlandi: tanlangan tarif endi amalda
    ('admin_pay', 'coalesce(p_plan, s.plan_id)', 'coalesce(p_plan, s.next_plan, s.plan_id)'),
    ('admin_pay', 'update stores set plan_id = v_plan where id = p_store and plan_id <> v_plan;', 'update stores set plan_id = v_plan, next_plan = null where id = p_store;'),
    ('admin_change_plan', 'update stores set plan_id = p_plan,', 'update stores set plan_id = p_plan, next_plan = null,'),
    ('admin_change_plan', '(s.trial_used or exists', '(s.trial_used or s.first_used or exists'),
    ('admin_trial_free', 'return not s.trial_used and', 'return not s.trial_used and not s.first_used and'),
    -- 30 va 90 kunlik: aniq 30 va 90 kun; individual — oy
    ('admin_set_store_status', 'if s.trial_used then raise exception ''Bu kafe sinovdan foydalangan — oylik to''''lov kerak''', 'if s.trial_used or s.first_used then raise exception ''Bu do''''kon kirish tarifidan foydalangan. 30 yoki 90 kunlik to''''lov kerak'''),
    ('admin_set_store_status', 'raise exception ''Bu raqam bilan bepul sinov ishlatilgan — oylik to''''lov kerak''', 'raise exception ''Bu raqam bilan kirish tarifi ishlatilgan. 30 yoki 90 kunlik to''''lov kerak'''),
    ('admin_set_store_status', 'v_until := greatest(v_from + make_interval(months => p_months), v_from + make_interval(days => 30 * p_months));',
      'v_until := case when v_plan.is_custom then greatest(v_from + make_interval(months => p_months), v_from + make_interval(days => 30 * p_months)) else v_from + make_interval(days => 30 * p_months) end;'),
    ('admin_set_store_status', 'trial_used = trial_used or (p_months > 0 and v_plan.is_trial),', 'trial_used = trial_used or (p_months > 0 and v_plan.is_trial),
         used15 = used15 or (p_months > 0 and v_plan.is_trial and v_plan.price > 0),'),
    ('admin_set_store_status', 'else p_months || '' oy'' end', 'when v_plan.is_custom then p_months || '' oy'' else 30 * p_months || '' kun'' end'),
    ('admin_set_store_status', ''', tayyor bo''''lgach''', ''', mahsulot joylangach'''),
    -- muddat birinchi mahsulotdan
    ('trial_start', 's.courier_ready and exists', 'exists'),
    ('plan_notice', 'sinov hali boshlanmadi. Mahsulot joylang va kuryerni ulang. ', 'muddat hali boshlanmadi. Birinchi mahsulotni joylang. '),
    -- 3 kun oldin
    ('remind_plans', 'interval ''24 hours''', 'interval ''3 days'''),
    ('due_plan_reminders', 'interval ''24 hours''', 'interval ''3 days'''),
    ('store_trial_guard', 'Bu raqam bilan sinov ishlatilgan. “Oylik” tarifni tanlang', 'Bu raqam bilan kirish tarifi ishlatilgan. 30 yoki 90 kunlik tarifni tanlang'),
    ('store_trial_guard', 'Bepul joylar tugagan. “Sinov — 15 kun” yoki “Oylik” tarifni tanlang', 'Bepul joylar tugagan. 15, 30 yoki 90 kunlik tarifni tanlang'),
    ('store_trial_guard', 'Hozir bepul joy bor: 7 kunlik bepul sinovni tanlang', 'Hozir bepul joy bor: bepul tarifni tanlang'),
    ('trial_slot_guard', 'Bepul sinov joylari tugagan. Do''''konni 15 kunlik sinov yoki oylik tarif bilan oching', 'Bepul joylar tugagan. Do''''konni 15, 30 yoki 90 kunlik tarif bilan oching'),
    ('trial_move_pending', 'kunlik sinovga o''''tdi', 'kunlik tarifga o''''tdi'),
    ('trial_move_pending', 'kunlik bepul sinovga qaytdi', 'kunlik bepul tarifga qaytdi'),
    ('pay_referral', '2 ta do''''kon oylikni to''''ladi', '2 ta do''''kon tarifni to''''ladi'),
    ('pay_referral', '» oylikni to''''ladi', '» tarifni to''''ladi'),
    -- do'konning tarif ma'lumoti mijozlarga yuborilmaydi
    ('home_stores', '''card_agreed_at'', ''qr_done'']', '''card_agreed_at'', ''qr_done'', ''first_used'', ''paid_months'', ''trial_wait_until'', ''next_plan'', ''used15'']'),
    ('store_page', '''card_agreed_at'', ''qr_done'']', '''card_agreed_at'', ''qr_done'', ''first_used'', ''paid_months'', ''trial_wait_until'', ''next_plan'', ''used15'']')
  ) x(fn, a, b) loop
    select pg_get_functiondef(p.oid) into strict d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = r.fn;
    continue when position(r.b in d) > 0 and position(r.a in replace(d, r.b, '')) = 0;
    n := (length(d) - length(replace(d, r.a, ''))) / length(r.a);
    if n <> 1 then raise exception '080: % ichida «%» % marta topildi', r.fn, r.a, n; end if;
    execute replace(d, r.a, r.b);
  end loop;
end $m$;

-- Tarif ma'lumoti faqat egasi va adminga (stores_full): mijoz ko'rmaydi
revoke select (first_used, paid_months, trial_wait_until, next_plan, used15) on public.stores from anon, authenticated;

-- =====================================================================
-- 049: Bepul joy tugab arizasi to'lovli sinovga o'tgan (yoki joy ko'payib bepulga qaytgan) do'kon egasiga xabar boradi.
--      Ilgari faqat paneliga kirsa bilardi. 048 dan keyin
-- =====================================================================
create or replace function trial_move_pending() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_next plans%rowtype; r record; v_back boolean := coalesce(trial_left(), 0) > 0;
begin
  if v_back and tg_table_name <> 'settings' then return null; end if;
  if v_back then
    -- admin joyni ko'paytirdi: 15 kunlikka o'tgan, hali ochilmagan arizalar bepulga qaytadi
    select * into v_next from plans where is_trial and price = 0 order by sort limit 1;
  else
    select * into v_next from plans where is_trial and price > 0 order by sort limit 1;
  end if;
  if v_next.id is null then return null; end if;
  for r in
    update stores s set plan_id = v_next.id, trial_moved = not v_back
     where s.status = 'PENDING' and s.plan_id in (select id from plans where is_trial and (price > 0) = v_back)
       and (s.trial_moved or not v_back)
       and not (tg_table_name = 'free_trials' and s.id in (select store_id from free_trials where store_id is not null))
    returning s.id, s.name
  loop
    -- Panelda alohida yozuvi bor (TrialMoved), shuning uchun "ko'rilgan" bo'lib yoziladi
    insert into store_notices(store_id, kind, body, seen_at)
      values (r.id, 'admin', left('«' || r.name || '»: ' || case
        when v_back then 'bepul joy ochildi. Arizangiz yana ' || v_next.period_days || ' kunlik bepul sinovga qaytdi, to''lov kerak emas.'
        else 'bepul joylar tugadi. Arizangiz ' || v_next.period_days || ' kunlik sinovga o''tdi: ' || replace(to_char(v_next.price, 'FM999,999,999'), ',', ' ')
          || ' so''m. Xohlasangiz to''laysiz va do''kon ochiladi. To''lamasangiz, hech narsa yechilmaydi.' end, 400), clock_timestamp());
    perform notify_call(jsonb_build_object('event', 'plan', 'store_id', r.id));
  end loop;
  return null;
end $$;
revoke all on function trial_move_pending() from public, anon, authenticated;

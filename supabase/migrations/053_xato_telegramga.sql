-- =====================================================================
-- 053: saytda yangi xato chiqsa site admini Telegramiga xabar boradi (admin-bot, event 'site_error').
-- Bir xil xato kuniga 1 marta, jami kuniga ko'pi bilan 5 ta xabar. Qolgani "Audit jurnal"da turadi.
-- Qayta ishga tushirilsa ham xavfsiz.
-- =====================================================================
create or replace function public.log_client_error(p_msg text, p_stack text default '', p_page text default '', p_device text default '') returns void
language plpgsql security definer set search_path = public as $$
declare v_msg text := regexp_replace(left(coalesce(p_msg, ''), 300), '[0-9]{7,}', '#', 'g'); v_page text := left(split_part(split_part(coalesce(p_page, ''), '?', 1), '#', 1), 60);
        v_day date := (now() at time zone 'Asia/Tashkent')::date; v_hash text; v_new boolean; v_cnt int;
begin
  if char_length(trim(v_msg)) < 3 then return; end if;
  v_hash := md5(v_msg || '|' || v_page);
  update client_errors set n = least(n + 1, 1000000), last_at = now() where day = v_day and hash = v_hash;
  if found then return; end if;
  select count(*) into v_cnt from client_errors where day = v_day;
  if v_cnt >= 200 then return; end if;
  insert into client_errors(day, hash, msg, stack, page, device)
  values (v_day, v_hash, v_msg, regexp_replace(left(coalesce(p_stack, ''), 1200), '[0-9]{7,}', '#', 'g'), v_page, left(coalesce(p_device, ''), 160))
  on conflict (day, hash) do update set n = client_errors.n + 1, last_at = now()
  returning (xmax = 0) into v_new;
  if v_new and v_cnt < 5 then
    begin
      perform notify_call(jsonb_build_object('event', 'site_error', 'msg', v_msg, 'page', v_page, 'device', left(coalesce(p_device, ''), 160)), 'admin-bot');
    exception when others then null; -- xabar ketmasa ham xato jurnalda qoladi
    end;
  end if;
end $$;
revoke all on function public.log_client_error(text, text, text, text) from public;
grant execute on function public.log_client_error(text, text, text, text) to anon, authenticated;

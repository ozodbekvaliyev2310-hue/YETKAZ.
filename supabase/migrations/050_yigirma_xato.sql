-- =====================================================================
-- 050: kuryer almashganda yoki do'kon "Mijoz olmadi" desa, buyurtmadagi kuryerga xabar boradi;
--      xodim paroli tiklansa, eski telefoniga zakaz (mijoz raqami, manzili) bormaydi.
-- Qayta ishga tushirilsa ham xavfsiz. Edge Function "notify" ham yangilanadi ("released" hodisasi).
-- =====================================================================

create or replace function public.release_order(p_order_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare o orders%rowtype; v_me boolean; v_note text;
begin
  select * into o from orders where id = p_order_id for update;
  if not found then raise exception 'Buyurtma topilmadi' using errcode = 'P0001'; end if;
  v_me := auth_role() = 'courier' and o.courier_id = auth.uid();
  if not coalesce(v_me, false) and not coalesce(is_store_seller(o.store_id), false) then
    raise exception 'Bu amalga ruxsat yo''q' using errcode = 'P0001';
  end if;
  if o.pickup or o.status not in ('TAYYOR', 'ON_THE_WAY') or (o.status = 'TAYYOR' and o.courier_id is null) then
    raise exception 'Bu buyurtma allaqachon yopilgan' using errcode = 'P0001';
  end if;
  v_note := case when v_me then 'Kuryer voz kechdi: ' else 'Kuryer almashtirildi: ' end || coalesce(o.courier_name, '');
  update orders set status = 'TAYYOR', courier_id = null, courier_name = null, courier_phone = null, nag = 0 where id = p_order_id;
  insert into order_events(order_id, status, note) values (p_order_id, 'TAYYOR', v_note); -- shu vaqtdan boshqa kuryerlarga yana jiringlaydi
  -- 050: do'kon almashtirdi — eski kuryer bilib qolsin, bitta zakazga ikki kuryer bormasin
  if not coalesce(v_me, false) and o.courier_id is not null then
    perform notify_call(jsonb_build_object('event', 'released', 'order_id', p_order_id, 'user_id', o.courier_id));
  end if;
  -- holat o'zgarmadi (TAYYOR edi): boshqa kuryerlarga darhol xabar (aks holda trigger yuboradi)
  if o.status = 'TAYYOR' then
    perform notify_call(jsonb_build_object('event', 'ready', 'order_id', p_order_id, 'status', 'TAYYOR'));
  end if;
  perform log_audit(case when v_me then 'Kuryer' else 'Do''kon' end, '#' || p_order_id || ': ' || v_note);
end $$;

-- Do'kon yo'ldagi zakazni "Mijoz olmadi" deb yopdi: kuryer behuda bormasin (049 gacha unga xabar yo'q edi)
create or replace function public.orders_stop_courier()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- kuryer o'zi belgilagan bo'lsa kerak emas; soxta zakazda flag_fake_order o'zi yuboradi
  if coalesce(current_setting('yetkaz.quiet', true), '') <> '1' and auth.uid() is distinct from new.courier_id
     and new.reject_reason is distinct from 'Buyurtma telefon orqali tasdiqlanmadi' then
    perform notify_call(jsonb_build_object('event', 'stopped', 'order_id', new.id, 'status', new.status));
  end if;
  return null;
end $$;
revoke all on function public.orders_stop_courier() from public, anon, authenticated;
drop trigger if exists orders_stop_courier_trg on public.orders;
create trigger orders_stop_courier_trg after update of status on public.orders
  for each row when (new.status = 'RAD_ETILDI' and old.status = 'ON_THE_WAY' and new.courier_id is not null)
  execute function public.orders_stop_courier();

create or replace function public.reset_user_password(p_user uuid)
returns text language plpgsql security definer set search_path = public as $$
declare p profiles%rowtype; v_code text; a constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
begin
  if auth.uid() is null then raise exception 'Avval tizimga kiring' using errcode = 'P0001'; end if;
  select * into p from profiles where id = p_user for update;
  if not found or p.id = auth.uid() or p.role = 'super_admin'
     or not (is_super_admin() or (p.role in ('manager', 'courier') and p.panel is null and p.store_id is not null and coalesce(p.store_id = my_boss_store(), false))) then
    raise exception 'Bu odamning parolini tiklashga ruxsat yo''q' using errcode = 'P0001';
  end if;
  select string_agg(substr(a, 1 + (('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6))::bit(24)::int % 31), 1), '')
    into v_code from generate_series(1, 10);
  v_code := v_code || (floor(random() * 8) + 2)::int; -- kamida bitta raqam
  update auth.users set encrypted_password = extensions.crypt(v_code, extensions.gen_salt('bf', 10)), updated_at = now() where id = p.id;
  delete from auth.sessions where user_id = p.id;
  -- 050: eski (yo'qolgan yoki boshqa odamdagi) telefonga endi zakaz bormaydi; yangi parol bilan kirgach qayta yoqadi
  delete from push_devices where user_id = p.id;
  delete from tg_links where user_id = p.id;
  update profiles set password_set_at = null where id = p.id;
  perform log_audit('Parol', coalesce(nullif(p.full_name, ''), p.phone) || ' uchun vaqtinchalik parol berildi');
  return v_code;
end $$;

-- Bitta Wi-Fi'dan bitta do'konga: qabul qilinmagan 20 ta zakazgacha
create or replace function public.order_flood_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v text := request_ip();
begin
  if v is not null then
    perform pg_advisory_xact_lock(hashtextextended('ip:' || v, 0));
    -- bitta do'konda 20 ta (050 gacha 8 edi: universitet yoki kafe Wi-Fi'sidagi haqiqiy mijozga tegardi), hamma do'konda 25 ta hali qabul qilinmagan zakaz; qabul qilingani haqiqiy hisoblanadi
    if (select count(*) from order_ips i join orders o on o.id = i.order_id where i.ip = v and i.created_at > now() - interval '1 hour' and o.status = 'YANGI' and o.store_id = new.store_id) >= 20
       or (select count(*) from order_ips i join orders o on o.id = i.order_id where i.ip = v and i.created_at > now() - interval '1 hour' and o.status in ('YANGI', 'AWAITING_PAYMENT')) >= 25
       or (select count(*) from order_ips i where i.ip = v and i.created_at > now() - interval '1 hour') >= 300 then
      raise exception 'Bu internetdan juda ko''p buyurtma berildi. Birozdan keyin urinib ko''ring yoki do''konga qo''ng''iroq qiling' using errcode = 'P0001';
    end if;
    insert into order_ips(order_id, ip) values (new.id, v) on conflict do nothing;
  end if;
  return null;
end $$;

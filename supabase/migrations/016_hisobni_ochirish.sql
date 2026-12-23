-- =====================================================================
-- 016: Hisobni o'chirish (App Store va Play Market talabi). 015 dan keyin ishga tushiring
-- Kim: kafe egasi, menejer, kuryer, oddiy hisob — faqat O'Z hisobini. Adminlar bu yo'l bilan o'chirilmaydi.
-- Shaxsiy ma'lumot (ism, telefon, kirish, rasm, Telegram, manzillar, karta) o'chadi.
-- Yakunlangan buyurtmalar hisob-kitob uchun qoladi, lekin o'chirilgan odamga bog'lanmaydi.
-- =====================================================================
create or replace function delete_my_account(p_check boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare me profiles%rowtype; s stores%rowtype; v_had boolean := false;
  live constant order_status[] := array['AWAITING_PAYMENT','YANGI','TASDIQLANDI','TAYYORLANMOQDA','TAYYOR','ON_THE_WAY']::order_status[];
begin
  select * into me from profiles where id = auth.uid() for update;
  if not found then raise exception 'Avval tizimga kiring' using errcode = 'P0001'; end if;
  if me.role in ('super_admin', 'pro_admin') then
    raise exception 'Admin hisobi bu yerdan o''chirilmaydi' using errcode = 'P0001';
  end if;
  if exists (select 1 from orders where courier_id = me.id and status = any(live)) then
    raise exception 'Yetkazilmagan buyurtmangiz bor. Avval uni yakunlang' using errcode = 'P0001';
  end if;

  select * into s from stores where owner_id = me.id for update;
  if found then
    if exists (select 1 from orders where store_id = s.id and status = any(live)) then
      raise exception 'Kafeda yakunlanmagan buyurtma bor. Avval ularni yakunlang' using errcode = 'P0001';
    end if;
    if p_check then return; end if;
    update profiles set role = 'customer', store_id = null, region_id = null where store_id = s.id and id <> me.id;
    v_had := exists (select 1 from orders where store_id = s.id);
    if v_had then
      delete from store_payout where store_id = s.id;
      delete from store_docs where store_id = s.id;
      delete from store_invites where store_id = s.id;
      delete from favorites where store_id = s.id;
      update products set is_active = false, image_url = null where store_id = s.id;
      update stores set status = 'BLOCKED', is_open = false, phone = '', logo_url = null, banner_url = null, storefront_url = null where id = s.id;
    else
      delete from stores where id = s.id;
    end if;
  end if;

  if p_check then return; end if; -- faqat tekshiruv: o'chirish mumkinmi

  update orders set customer_id = null where customer_id = me.id;
  update orders set courier_id = null, courier_name = null, courier_phone = null where courier_id = me.id;
  delete from courier_applications where user_id = me.id or (me.phone <> '' and phone = me.phone);
  perform log_audit('Hisob', 'Hisob egasi tomonidan o''chirildi (' || me.role || ')');

  if v_had then
    -- kafe tarixi egasi yozuviga bog'langan: yozuv qoladi, lekin ichida shaxsiy ma'lumot yo'q va unga kirib bo'lmaydi
    delete from favorites where user_id = me.id;
    delete from saved_addresses where user_id = me.id;
    update profiles set full_name = 'O‘chirilgan hisob', phone = '', email = null, role = 'customer', store_id = null, region_id = null,
      home_region = null, home_district = null, home_mfy = null, avatar_url = null, telegram_id = null, password_set_at = null where id = me.id;
    delete from auth.sessions where user_id = me.id;
    delete from auth.identities where user_id = me.id;
    update auth.users set email = 'ochirilgan-' || me.id || '@tel.yetkaz.invalid', raw_user_meta_data = '{}'::jsonb, encrypted_password = '' where id = me.id;
  else
    delete from auth.users where id = me.id; -- profil va qolgani o'zi o'chadi
  end if;
end $$;
revoke all on function delete_my_account(boolean) from public, anon;
grant execute on function delete_my_account(boolean) to authenticated;

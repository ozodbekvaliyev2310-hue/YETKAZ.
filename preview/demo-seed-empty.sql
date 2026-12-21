-- =====================================================================
-- Ko'rinish rejimi: BO'SH platforma (namuna kafelarsiz). Kafe "Tariflar → Ulanish" orqali qo'shiladi,
-- Super Admin "Moderatsiya"da tasdiqlaydi. (Haqiqiy saytga yuklanmaydi.)
-- Barcha hisoblar paroli: 123456
-- =====================================================================
insert into auth.users (id, email, raw_user_meta_data, password_hash) values
 ('a0000000-0000-4000-8000-000000000001', 'admin@yetkaz.uz',    '{"full_name":"Ozodbek Valiyev","phone":"+998901000001"}', '{{PW}}'),
 ('a0000000-0000-4000-8000-000000000002', 'pro@yetkaz.uz',      '{"full_name":"Dilshod Karimov","phone":"+998901000002"}', '{{PW}}'),
 ('a0000000-0000-4000-8000-000000000005', 'kuryer@yetkaz.uz',   '{"full_name":"Azizbek Tursunov","phone":"+998901000005"}', '{{PW}}'),
 ('a0000000-0000-4000-8000-000000000006', 'mijoz@yetkaz.uz',    '{"full_name":"Nodira Aliyeva","phone":"+998901000006","home_region":"fergana","home_district":"Farg‘ona shahri","home_mfy":"Yangi hayot MFY"}', '{{PW}}');

update profiles set role = 'super_admin' where email = 'admin@yetkaz.uz';
update profiles set role = 'pro_admin' where email = 'pro@yetkaz.uz';
update profiles set role = 'courier', region_id = 'fergana' where email = 'kuryer@yetkaz.uz';

insert into mahallas (district_id, name)
select d.id, n from districts d, unnest(array['Yangi hayot MFY','Mustaqillik MFY','Navbahor MFY','Do‘stlik MFY','Bog‘ishamol MFY','Istiqlol MFY']) n
where d.region_id = 'fergana' and d.name = 'Farg‘ona shahri';

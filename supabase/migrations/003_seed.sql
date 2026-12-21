-- =====================================================================
-- YETKAZ — boshlang'ich ma'lumotlar: 14 hudud, tumanlar, tariflar, sozlamalar
-- =====================================================================

insert into regions (id, name, sort) values
  ('fergana', 'Farg‘ona viloyati', 1),
  ('tashkent-city', 'Toshkent shahri', 2),
  ('tashkent', 'Toshkent viloyati', 3),
  ('andijan', 'Andijon viloyati', 4),
  ('namangan', 'Namangan viloyati', 5),
  ('samarkand', 'Samarqand viloyati', 6),
  ('bukhara', 'Buxoro viloyati', 7),
  ('kashkadarya', 'Qashqadaryo viloyati', 8),
  ('surkhandarya', 'Surxondaryo viloyati', 9),
  ('jizzakh', 'Jizzax viloyati', 10),
  ('syrdarya', 'Sirdaryo viloyati', 11),
  ('navoi', 'Navoiy viloyati', 12),
  ('khorezm', 'Xorazm viloyati', 13),
  ('karakalpakstan', 'Qoraqalpog‘iston Resp.', 14)
on conflict (id) do update set name = excluded.name, sort = excluded.sort;

-- Tuman/shaharlar va mahallalar (MFY) — 004_hududlar_mfy.sql faylida (barcha 14 hudud).

-- Tariflar: 15 kunlik sinov (1 marta) → oylik → individual (narx kelishiladi, @ozodbekvaliyevv)
insert into plans (id, name, price, max_products, max_staff, description, sort, period_days, is_trial, is_custom) values
  ('TRIAL', 'Sinov — 15 kun', 77000, 100, 3, '15 kun to‘liq ishlab ko‘ring. Har bir kafe uchun 1 marta.', 1, 15, true, false),
  ('START', 'Oylik', 199000, 100, 3, 'Sinovdan keyin har oy. 100 tagacha taom — narx oshmaydi.', 2, null, false, false),
  ('INDIVIDUAL', 'Individual', 0, 3000, 30, 'Ko‘proq taom, filiallar yoki boshqacha shart — o‘zingizga moslab kelishamiz.', 3, null, false, true)
on conflict (id) do nothing;
-- Avvalgi o'rnatishdan o'tish: START nomi "Oylik"ga, BUSINESS/PREMIUM dagi kafelar Oylik tarifga, eski tariflar o'chiriladi
update plans set name = 'Oylik', description = 'Sinovdan keyin har oy. 100 tagacha taom — narx oshmaydi.', sort = 2
 where id = 'START' and name = 'START';
update stores set plan_id = 'START' where plan_id in ('BUSINESS', 'PREMIUM');
delete from plans where id in ('BUSINESS', 'PREMIUM');

insert into settings (id) values (1) on conflict (id) do nothing;

-- Promokodlarni har bir do'kon egasi o'z panelida yaratadi (Sotuvchi paneli → Promokodlar).

-- Qo'shimcha himoya: TRUNCATE qatorlar qoidasini (RLS) chetlab o'tadi — mijoz va xodim rollaridan olib qo'yiladi.
-- Ilova TRUNCATE ishlatmaydi; ma'lumotlar baribir faqat RLS va RPC orqali o'zgaradi.
revoke truncate on all tables in schema public from anon, authenticated;
alter default privileges in schema public revoke truncate on tables from anon, authenticated;

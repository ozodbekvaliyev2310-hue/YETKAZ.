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

insert into plans (id, name, price, max_products, max_staff, description, sort) values
  ('START', 'START', 199000, 100, 3, 'Kichik oshxona, choyxona va kafelar uchun', 1),
  ('BUSINESS', 'BUSINESS', 499000, 500, 10, 'Faol kafe va fast food — kuryer jamoasi bilan', 2),
  ('PREMIUM', 'PREMIUM', 999000, 3000, 30, 'Restoran tarmoqlari va filiallar uchun', 3)
on conflict (id) do nothing;

insert into settings (id) values (1) on conflict (id) do nothing;

-- Promokodlarni har bir do'kon egasi o'z panelida yaratadi (Sotuvchi paneli → Promokodlar).

-- Qo'shimcha himoya: TRUNCATE qatorlar qoidasini (RLS) chetlab o'tadi — mijoz va xodim rollaridan olib qo'yiladi.
-- Ilova TRUNCATE ishlatmaydi; ma'lumotlar baribir faqat RLS va RPC orqali o'zgaradi.
revoke truncate on all tables in schema public from anon, authenticated;
alter default privileges in schema public revoke truncate on tables from anon, authenticated;

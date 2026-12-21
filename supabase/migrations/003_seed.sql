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

insert into districts (region_id, name, lat, lng) values
  ('fergana', 'Farg‘ona shahri', 40.3842, 71.7843),
  ('fergana', 'Marg‘ilon shahri', 40.4718, 71.7247),
  ('fergana', 'Qo‘qon shahri', 40.5333, 70.9333),
  ('fergana', 'Quva tumani', 40.5220, 72.0729),
  ('fergana', 'Oltiariq tumani', 40.3919, 71.4742),
  ('tashkent-city', 'Yunusobod tumani', 41.3667, 69.2889),
  ('tashkent-city', 'Chilonzor tumani', 41.2721, 69.2046),
  ('tashkent-city', 'Mirzo Ulug‘bek', 41.3350, 69.3350),
  ('tashkent-city', 'Mirobod tumani', 41.2920, 69.2770),
  ('tashkent-city', 'Shayxontohur', 41.3266, 69.2348),
  ('tashkent', 'Nurafshon shahri', 41.0315, 69.3422),
  ('tashkent', 'Chirchiq shahri', 41.4689, 69.5822),
  ('tashkent', 'Olmaliq shahri', 40.8447, 69.5983),
  ('andijan', 'Andijon shahri', 40.7821, 72.3442),
  ('andijan', 'Asaka tumani', 40.6415, 72.2387),
  ('andijan', 'Shahrixon tumani', 40.7133, 72.0570),
  ('namangan', 'Namangan shahri', 40.9983, 71.6726),
  ('namangan', 'Chust tumani', 41.0033, 71.2378),
  ('namangan', 'Pop tumani', 40.8736, 71.1089),
  ('samarkand', 'Samarqand shahri', 39.6542, 66.9597),
  ('samarkand', 'Urgut tumani', 39.4022, 67.2431),
  ('samarkand', 'Kattaqo‘rg‘on', 39.8989, 66.2561),
  ('bukhara', 'Buxoro shahri', 39.7747, 64.4286),
  ('bukhara', 'Kogon tumani', 39.7228, 64.5517),
  ('bukhara', 'G‘ijduvon tumani', 40.1000, 64.6833),
  ('kashkadarya', 'Qarshi shahri', 38.8606, 65.7891),
  ('kashkadarya', 'Shahrisabz shahri', 39.0578, 66.8342),
  ('surkhandarya', 'Termiz shahri', 37.2242, 67.2783),
  ('surkhandarya', 'Denov tumani', 38.2672, 67.8989),
  ('jizzakh', 'Jizzax shahri', 40.1158, 67.8422),
  ('jizzakh', 'Zomin tumani', 39.9606, 68.3958),
  ('syrdarya', 'Guliston shahri', 40.4897, 68.7842),
  ('syrdarya', 'Yangiyer shahri', 40.2750, 68.8225),
  ('navoi', 'Navoiy shahri', 40.0844, 65.3792),
  ('navoi', 'Zarafshon shahri', 41.5722, 64.2056),
  ('khorezm', 'Urganch shahri', 41.5535, 60.6317),
  ('khorezm', 'Xiva shahri', 41.3783, 60.3639),
  ('karakalpakstan', 'Nukus shahri', 42.4619, 59.6166),
  ('karakalpakstan', 'Xo‘jayli tumani', 42.4004, 59.4601)
on conflict (region_id, name) do update set lat = excluded.lat, lng = excluded.lng;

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

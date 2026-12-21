-- =====================================================================
-- Ko'rinish rejimi uchun NAMUNA ma'lumotlar (haqiqiy saytga yuklanmaydi).
-- Barcha hisoblar paroli: 123456
-- =====================================================================
insert into auth.users (id, email, raw_user_meta_data, password_hash) values
 ('a0000000-0000-4000-8000-000000000001', 'admin@yetkaz.uz',    '{"full_name":"Ozodbek Valiyev","phone":"+998901000001"}', '{{PW}}'),
 ('a0000000-0000-4000-8000-000000000002', 'pro@yetkaz.uz',      '{"full_name":"Dilshod Karimov","phone":"+998901000002"}', '{{PW}}'),
 ('a0000000-0000-4000-8000-000000000003', 'sotuvchi@yetkaz.uz', '{"full_name":"Jasur Rahimov","phone":"+998901000003"}', '{{PW}}'),
 ('a0000000-0000-4000-8000-000000000004', 'menejer@yetkaz.uz',  '{"full_name":"Malika Usmonova","phone":"+998901000004"}', '{{PW}}'),
 ('a0000000-0000-4000-8000-000000000005', 'kuryer@yetkaz.uz',   '{"full_name":"Azizbek Tursunov","phone":"+998901000005"}', '{{PW}}'),
 ('a0000000-0000-4000-8000-000000000006', 'mijoz@yetkaz.uz',    '{"full_name":"Nodira Aliyeva","phone":"+998901000006","home_region":"fergana","home_district":"Farg‘ona shahri","home_mfy":"Mustaqillik MFY"}', '{{PW}}'),
 ('a0000000-0000-4000-8000-000000000007', 'taom@yetkaz.uz',     '{"full_name":"Bekzod Qodirov","phone":"+998901000007"}', '{{PW}}'),
 ('a0000000-0000-4000-8000-000000000008', 'gul@yetkaz.uz',      '{"full_name":"Shahnoza Ergasheva","phone":"+998901000008"}', '{{PW}}'),
 ('a0000000-0000-4000-8000-000000000009', 'tech@yetkaz.uz',     '{"full_name":"Sardor Mirzayev","phone":"+998901000009"}', '{{PW}}'),
 ('a0000000-0000-4000-8000-000000000010', 'shirin@yetkaz.uz',   '{"full_name":"Gulnora Hasanova","phone":"+998901000010"}', '{{PW}}'),
 ('a0000000-0000-4000-8000-000000000011', 'dori@yetkaz.uz',     '{"full_name":"Akmal Yusupov","phone":"+998901000011"}', '{{PW}}'),
 ('a0000000-0000-4000-8000-000000000012', 'yangi@yetkaz.uz',    '{"full_name":"Otabek Nazarov","phone":"+998901000012"}', '{{PW}}'),
 ('a0000000-0000-4000-8000-000000000020', 'kafe@yetkaz.uz',     '{"full_name":"Sardor Toshmatov","phone":"+998901000020","home_region":"fergana","home_district":"Farg‘ona shahri","home_mfy":"Mustaqillik MFY"}', '{{PW}}');

update profiles set role = 'super_admin' where email = 'admin@yetkaz.uz';
update profiles set role = 'pro_admin' where email = 'pro@yetkaz.uz';
update profiles set role = 'courier', region_id = 'fergana' where email = 'kuryer@yetkaz.uz';


insert into stores (id, owner_id, slug, name, category, description, region_id, district, address, landmark, phone, lat, lng,
                    prep_minutes, status, plan_id, plan_paid_until) values
 ('b0000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000003','navbahor-oshxonasi','Navbahor oshxonasi','Milliy taomlar','Farg‘ona oshi, sho‘rva, manti va lag‘mon — har kuni yangi.','fergana','Farg‘ona shahri','Al-Farg‘oniy ko‘chasi 12','Dehqon bozori yonida','+998901000003',40.3885,71.7890,25,'APPROVED','START', now() + interval '6 months'),
 ('b0000000-0000-4000-8000-000000000002','a0000000-0000-4000-8000-000000000007','lavash-house','Lavash House','Fast food','Lavash, burger va hot-dog.','fergana','Farg‘ona shahri','Mustaqillik ko‘chasi 44','Markaziy park ro‘parasi','+998901000007',40.3792,71.7785,15,'APPROVED','START', now() + interval '6 months'),
 ('b0000000-0000-4000-8000-000000000003','a0000000-0000-4000-8000-000000000008','kafe-bahor','Kafe Bahor','Kafe','Qahva, nonushta va desertlar.','fergana','Farg‘ona shahri','Navoiy ko‘chasi 28','Teatr yonida','+998901000008',40.3910,71.7740,15,'APPROVED','START', now() + interval '3 months'),
 ('b0000000-0000-4000-8000-000000000004','a0000000-0000-4000-8000-000000000009','pitsa-fargona','Pitsa Farg‘ona','Pitsa','Tandirda pishgan pitsalar.','fergana','Farg‘ona shahri','Ma’rifat ko‘chasi 5','Savdo markazi, 1-qavat','+998901000009',40.3770,71.7950,25,'APPROVED','START', now() + interval '12 months'),
 ('b0000000-0000-4000-8000-000000000005','a0000000-0000-4000-8000-000000000010','choyxona-dostlik','Choyxona Do‘stlik','Choyxona','Shashlik, jiz, norin va ko‘k choy.','fergana','Farg‘ona shahri','Sayilgoh ko‘chasi 19','Bekat yonida','+998901000010',40.3820,71.7920,30,'APPROVED','START', now() + interval '2 months'),
 ('b0000000-0000-4000-8000-000000000006','a0000000-0000-4000-8000-000000000011','shirin-qandolat','Shirin qandolat','Qandolat','Tortlar, pishiriqlar va muzqaymoq.','fergana','Farg‘ona shahri','B. Marg‘iloniy ko‘chasi 7','Poliklinika ro‘parasi','+998901000011',40.3860,71.7810,10,'APPROVED','START', now() + interval '1 month');

-- Ish jadvali, yetkazish narxi/tumanlari va eng kam buyurtma (har kafe o'zi belgilaydi)
create or replace function pg_temp.week(o text, c text, sun_off boolean default false) returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('open', o, 'close', c, 'off', (i = 6 and sun_off)) order by i) from generate_series(0, 6) i
$$;
-- Tumanlar ro'yxati: pg_temp.areas('Farg‘ona shahri=', 'Marg‘ilon shahri=8000') — '=' dan keyin bo'sh bo'lsa asosiy narx
create or replace function pg_temp.areas(variadic a text[]) returns jsonb language sql as $$
  select coalesce(jsonb_agg(jsonb_build_object('district_id', d.id, 'fee', nullif(split_part(x, '=', 2), '')::int) order by d.id), '[]'::jsonb)
  from unnest(a) x join districts d on d.region_id = 'fergana' and d.name = split_part(x, '=', 1)
$$;
-- Har kafe o'z narxini o'zi belgilaydi. Choyxona Do'stlik yetkazishni hali yoqmagan (narx yozilmagan).
update stores s set schedule = v.sch, delivery_fee = v.fee, free_from = v.free, delivery_areas = v.ar, min_order = v.m from (values
  ('b0000000-0000-4000-8000-000000000001'::uuid, pg_temp.week('00:00','00:00'), 5000, 50000, pg_temp.areas('Farg‘ona shahri=', 'Marg‘ilon shahri=8000', 'Quva tumani=12000'), 30000),
  ('b0000000-0000-4000-8000-000000000002'::uuid, pg_temp.week('10:00','03:00'), 15000, 150000, pg_temp.areas('Farg‘ona shahri='), 25000),
  ('b0000000-0000-4000-8000-000000000003'::uuid, pg_temp.week('00:00','00:00'), 7000, null::int, pg_temp.areas('Farg‘ona shahri=', 'Marg‘ilon shahri='), 20000),
  ('b0000000-0000-4000-8000-000000000004'::uuid, pg_temp.week('11:00','23:00'), 10000, 100000, pg_temp.areas('Farg‘ona shahri=', 'Oltiariq tumani=18000'), 50000),
  ('b0000000-0000-4000-8000-000000000005'::uuid, pg_temp.week('00:00','00:00'), null::int, null::int, '[]'::jsonb, 40000),
  ('b0000000-0000-4000-8000-000000000006'::uuid, pg_temp.week('00:00','00:00'), 0, null::int, pg_temp.areas('Farg‘ona shahri='), 0)
) as v(id, sch, fee, free, ar, m) where s.id = v.id;

update profiles p set role = 'seller', store_id = s.id from stores s where s.owner_id = p.id;
update profiles set role = 'manager', store_id = 'b0000000-0000-4000-8000-000000000001' where email = 'menejer@yetkaz.uz';

insert into products (store_id, category, name, unit, description, price, old_price, stock, popular) values
 ('b0000000-0000-4000-8000-000000000001','Ikkinchi taomlar','Farg‘ona oshi','1 portsiya','Devzira guruch, mol go‘shti, bedana tuxumi',38000,null,40,true),
 ('b0000000-0000-4000-8000-000000000001','Birinchi taomlar','Sho‘rva','1 portsiya','Mol go‘shtli, sabzavotli',25000,null,30,true),
 ('b0000000-0000-4000-8000-000000000001','Birinchi taomlar','Mastava','1 portsiya','Qatiq bilan',22000,null,25,false),
 ('b0000000-0000-4000-8000-000000000001','Birinchi taomlar','Lag‘mon','1 portsiya','Qo‘lda cho‘zilgan',28000,32000,20,true),
 ('b0000000-0000-4000-8000-000000000001','Ikkinchi taomlar','Manti (5 dona)','5 dona','Qo‘y go‘shti va piyoz',30000,null,4,false),
 ('b0000000-0000-4000-8000-000000000001','Salatlar','Achchiq-chuchuk salat','1 portsiya','Pomidor, bodring, piyoz',12000,null,30,false),
 ('b0000000-0000-4000-8000-000000000001','Non va somsa','Tandir non','1 dona','',5000,null,60,false),
 ('b0000000-0000-4000-8000-000000000001','Non va somsa','Tandir somsa','1 dona','Go‘shtli',8000,null,50,true),
 ('b0000000-0000-4000-8000-000000000001','Ichimliklar','Ko‘k choy','1 choynak','',5000,null,99,false),
 ('b0000000-0000-4000-8000-000000000001','Ichimliklar','Kompot','1 litr','Uy usulida',12000,null,20,false),
 ('b0000000-0000-4000-8000-000000000002','Fast food','Tovuqli lavash','1 dona','Achchiq yoki oddiy',30000,null,50,true),
 ('b0000000-0000-4000-8000-000000000002','Fast food','Mol go‘shtli lavash','1 dona','',35000,null,40,false),
 ('b0000000-0000-4000-8000-000000000002','Fast food','Burger kombo','1 to‘plam','Burger, kartoshka fri, ichimlik',52000,60000,30,true),
 ('b0000000-0000-4000-8000-000000000002','Fast food','Hot-dog','1 dona','',18000,null,40,false),
 ('b0000000-0000-4000-8000-000000000002','Ichimliklar','Kola 0.5 L','1 dona','',9000,null,60,false),
 ('b0000000-0000-4000-8000-000000000003','Ichimliklar','Kapuchino','300 ml','',22000,null,99,true),
 ('b0000000-0000-4000-8000-000000000003','Ichimliklar','Latte','300 ml','',24000,null,99,false),
 ('b0000000-0000-4000-8000-000000000003','Ikkinchi taomlar','Tuxum qaygana nonushta','1 portsiya','Tuxum, non, salat',28000,null,20,false),
 ('b0000000-0000-4000-8000-000000000003','Salatlar','Sezar salat','1 portsiya','Tovuq bilan',38000,42000,15,true),
 ('b0000000-0000-4000-8000-000000000003','Shirinliklar','Chizkeyk','1 bo‘lak','',32000,null,12,false),
 ('b0000000-0000-4000-8000-000000000004','Pitsa','Pitsa Margarita 30 sm','1 dona','',65000,null,20,true),
 ('b0000000-0000-4000-8000-000000000004','Pitsa','Pitsa Pepperoni 30 sm','1 dona','',75000,85000,20,true),
 ('b0000000-0000-4000-8000-000000000004','Ichimliklar','Limonad','1 litr','',18000,null,30,false),
 ('b0000000-0000-4000-8000-000000000005','Kaboblar','Shashlik (mol go‘shti)','1 six','',18000,null,80,true),
 ('b0000000-0000-4000-8000-000000000005','Kaboblar','Jiz','300 g','',55000,null,15,false),
 ('b0000000-0000-4000-8000-000000000005','Ikkinchi taomlar','Norin','1 portsiya','Ot go‘shti bilan',35000,null,12,true),
 ('b0000000-0000-4000-8000-000000000005','Ichimliklar','Ko‘k choy','1 choynak','',5000,null,99,false),
 ('b0000000-0000-4000-8000-000000000006','Shirinliklar','Napoleon torti','1 kg','',120000,null,6,true),
 ('b0000000-0000-4000-8000-000000000006','Shirinliklar','Medovik','1 kg','',110000,null,5,false),
 ('b0000000-0000-4000-8000-000000000006','Shirinliklar','Kurabye','250 g','',25000,28000,20,false),
 ('b0000000-0000-4000-8000-000000000006','Shirinliklar','Muzqaymoq plombir','500 g','',15000,null,25,false);


-- Haqiqiy taom suratlari (Wikimedia Commons, erkin litsenziya; mualliflar: Footer → Rasm mualliflari)
update products p set image_url = 'img/' || v.f || '.jpg' from (values
  ('Farg‘ona oshi', 'osh'),
  ('Sho‘rva', 'shorva'),
  ('Mastava', 'mastava'),
  ('Lag‘mon', 'lagmon'),
  ('Manti (5 dona)', 'manti'),
  ('Achchiq-chuchuk salat', 'salat'),
  ('Tandir non', 'non'),
  ('Tandir somsa', 'somsa'),
  ('Ko‘k choy', 'choy'),
  ('Kompot', 'kompot'),
  ('Tovuqli lavash', 'lavash_tovuq'),
  ('Mol go‘shtli lavash', 'lavash_mol'),
  ('Burger kombo', 'burger'),
  ('Hot-dog', 'hotdog'),
  ('Kola 0.5 L', 'kola'),
  ('Kapuchino', 'kapuchino'),
  ('Latte', 'latte'),
  ('Tuxum qaygana nonushta', 'nonushta'),
  ('Sezar salat', 'sezar'),
  ('Chizkeyk', 'chizkeyk'),
  ('Pitsa Margarita 30 sm', 'margarita'),
  ('Pitsa Pepperoni 30 sm', 'pepperoni'),
  ('Limonad', 'limonad'),
  ('Shashlik (mol go‘shti)', 'shashlik'),
  ('Jiz', 'jiz'),
  ('Norin', 'norin'),
  ('Napoleon torti', 'napoleon'),
  ('Medovik', 'medovik'),
  ('Kurabye', 'kurabye'),
  ('Muzqaymoq plombir', 'muzqaymoq')
) as v(n, f) where p.name = v.n;
update stores s set banner_url = 'img/cover_' || v.f || '.jpg', logo_url = null from (values
  ('b0000000-0000-4000-8000-000000000001'::uuid, 'navbahor'),
  ('b0000000-0000-4000-8000-000000000002'::uuid, 'lavash'),
  ('b0000000-0000-4000-8000-000000000003'::uuid, 'kafe'),
  ('b0000000-0000-4000-8000-000000000004'::uuid, 'pitsa'),
  ('b0000000-0000-4000-8000-000000000005'::uuid, 'choyxona'),
  ('b0000000-0000-4000-8000-000000000006'::uuid, 'qandolat')
) as v(id, f) where s.id = v.id;

-- Do'kon egalarining o'z promokodlari (har biri faqat o'z do'koniga amal qiladi)
insert into promos (store_id, code, pct, min_amount, max_uses) values
  ('b0000000-0000-4000-8000-000000000001', 'NAVBAHOR10', 10, 0, null),
  ('b0000000-0000-4000-8000-000000000001', 'OSH20', 20, 50000, 100),
  ('b0000000-0000-4000-8000-000000000004', 'PITSA15', 15, 60000, null);

update product_costs c set cost_price = round(p.price * 0.55) from products p where p.id = c.product_id;

-- Namuna buyurtmalar (biznes funksiyalari orqali — haqiqiy oqim)
do $$
declare r json; v_id bigint; p1 uuid; p2 uuid; p3 uuid; -- p3 keyingi namunalar uchun
begin
  select id into p1 from products where name = 'Farg‘ona oshi';
  select id into p2 from products where name = 'Tandir somsa';
  select id into p3 from products where name = 'Napoleon torti';

  -- 1) Yetkazilgan va baholangan buyurtma
  perform set_config('test.uid', 'a0000000-0000-4000-8000-000000000006', false);
  r := place_order('b0000000-0000-4000-8000-000000000001', json_build_array(json_build_object('product_id', p1, 'qty', 3), json_build_object('product_id', p2, 'qty', 2))::jsonb,
                   40.3842, 71.7843, 'fergana', 'Farg‘ona shahri', 'Mustaqillik MFY', 'Islom Karimov ko‘chasi 15, 3-xonadon', 'FDTU yonida', '', 'Nodira Aliyeva', '+998901000006', 'CASH', null);
  v_id := (r->>'id')::bigint;
  perform set_config('test.uid', 'a0000000-0000-4000-8000-000000000003', false);
  perform set_order_status(v_id, 'TASDIQLANDI'); perform set_order_status(v_id, 'TAYYORLANMOQDA'); perform set_order_status(v_id, 'TAYYOR');
  perform set_config('test.uid', 'a0000000-0000-4000-8000-000000000005', false);
  perform claim_order(v_id); perform set_order_status(v_id, 'ON_THE_WAY'); perform set_order_status(v_id, 'YETKAZILDI');
  perform set_config('test.uid', 'a0000000-0000-4000-8000-000000000006', false);
  perform rate_order(v_id, 5, 'Osh issiq va mazali keldi');

  -- 2) Do'kon tasdig'ini kutayotgan yangi buyurtma (sotuvchi panelida ovozli signal bilan chiqadi)
  r := place_order('b0000000-0000-4000-8000-000000000001', json_build_array(json_build_object('product_id', p1, 'qty', 2), json_build_object('product_id', p2, 'qty', 1))::jsonb,
                   40.3842, 71.7843, 'fergana', 'Farg‘ona shahri', 'Mustaqillik MFY', 'Islom Karimov ko‘chasi 15, 3-xonadon', 'FDTU yonida', 'Eshik qo‘ng‘irog‘i ishlamaydi, qo‘ng‘iroq qiling', 'Nodira Aliyeva', '+998901000006', 'CASH', null);

  -- 3) Ko'rib chiqilayotgan do'kon arizasi (Super Admin → Moderatsiya)
  perform set_config('test.uid', 'a0000000-0000-4000-8000-000000000012', false);
  perform register_store('Marg‘ilon kafe', 'Kafe', 'Qahva, nonushta va milliy shirinliklar.', 'START', 'fergana', 'Marg‘ilon shahri',
    'Xo‘jamag‘iz ko‘chasi 3', 'Bozor yonida', '+998901000012', 40.4718, 71.7247,
    pg_temp.week('08:00', '22:00', true), 6000, 80000, pg_temp.areas('Marg‘ilon shahri=', 'Farg‘ona shahri=9000'), 30000, 20,
    null, 'img/cover_kafe.jpg', 'img/latte.jpg', 'a0000000-0000-4000-8000-000000000012/guvohnoma.webp', 'Ariq bo‘yi MFY');

  perform set_config('test.uid', '', false);
end $$;

-- Kafe kartasiga o'tkazma (namuna kartalar — haqiqiy emas). Navbahor va Lavash House yoqgan, qolganlarida yopiq.
insert into store_payout (store_id, card_number, card_holder) values
  ('b0000000-0000-4000-8000-000000000001', '1111222233334444', 'NAVBAHOR OSHXONASI (namuna)'),
  ('b0000000-0000-4000-8000-000000000002', '5555666677778888', 'LAVASH HOUSE (namuna)')
on conflict (store_id) do nothing;

-- Namuna kafelar mahallasi (MFY) — sozlamalarni saqlashda talab qilinadi
update stores set mfy = 'Mustaqillik MFY' where mfy = '' and district = 'Farg‘ona shahri';
update stores set mfy = 'Ariq bo‘yi MFY' where mfy = '' and district = 'Marg‘ilon shahri';

-- Namuna hisoblar parolini allaqachon bilishadi (kafe@ — yangi kafe ochish oqimi uchun)
update profiles set password_set_at = now() where email <> 'kafe@yetkaz.uz';

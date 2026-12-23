-- Sinov sahifasidagi tayyor kafe (haqiqiy saytga yuklanmaydi): egasi 90 000 00 01, kuryer 90 000 00 02, parol Namuna2026
insert into auth.users (id, email, raw_user_meta_data, password_hash) values
 ('c0000000-0000-4000-8000-000000000001', '998900000001@tel.yetkaz.invalid', '{"full_name":"Namuna Egasi"}', '{{PW}}'),
 ('c0000000-0000-4000-8000-000000000002', '998900000002@tel.yetkaz.invalid', '{"full_name":"Namuna Kuryer"}', '{{PW}}');
insert into stores (id, owner_id, slug, name, category, description, region_id, district, mfy, address, landmark, phone, lat, lng, prep_minutes, status, plan_id, plan_paid_until,
                    schedule, delivery_fee, free_from, delivery_areas, min_order, banner_url, storefront_url)
select 'c1000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'namuna-oshxona', 'Namuna oshxona', 'Milliy taomlar', 'Sinov uchun tayyor kafe: buyurtma berib ko‘ring.',
       'fergana', d.name, 'Mustaqillik MFY', 'Mustaqillik ko‘chasi 1', 'Markaziy bozor yonida', '+998900000001', d.lat, d.lng, 25, 'APPROVED', 'START', now() + interval '3 years',
       (select jsonb_agg('{"open":"00:00","close":"00:00","off":false}'::jsonb) from generate_series(1, 7)), 5000, 150000,
       (select jsonb_agg(jsonb_build_object('district_id', x.id, 'fee', v.fee)) from (values ('Farg‘ona shahri', 5000), ('Marg‘ilon shahri', 10000), ('Quva tumani', 15000)) v(n, fee) join districts x on x.region_id = 'fergana' and x.name = v.n),
       0, 'img/osh.jpg', 'img/cover_choyxona.jpg'
  from districts d where d.region_id = 'fergana' and d.name = 'Farg‘ona shahri';
update profiles set role = 'seller', store_id = 'c1000000-0000-4000-8000-000000000001', password_set_at = now() where id = 'c0000000-0000-4000-8000-000000000001';
update profiles set role = 'courier', store_id = 'c1000000-0000-4000-8000-000000000001', region_id = 'fergana', password_set_at = now() where id = 'c0000000-0000-4000-8000-000000000002';
insert into products (store_id, category, name, unit, description, price, stock, popular, image_url)
select 'c1000000-0000-4000-8000-000000000001', c, n, u, t, p, 200, pop, 'img/' || f || '.jpg' from (values
 ('Ikkinchi taomlar','Osh','1 portsiya','Guruch, mol go‘shti, sabzi',35000,true,'osh'),
 ('Ikkinchi taomlar','Manti','1 portsiya','5 dona, qatiq bilan',30000,true,'manti'),
 ('Ikkinchi taomlar','Norin','1 portsiya','Qo‘lda kesilgan',32000,false,'norin'),
 ('Ikkinchi taomlar','Jiz','1 portsiya','Mol go‘shti',60000,false,'jiz'),
 ('Birinchi taomlar','Sho‘rva','1 portsiya','Mol go‘shtli, sabzavotli',25000,true,'shorva'),
 ('Birinchi taomlar','Lag‘mon','1 portsiya','Qo‘lda cho‘zilgan',28000,false,'lagmon'),
 ('Birinchi taomlar','Mastava','1 portsiya','Qatiq bilan',22000,false,'mastava'),
 ('Kaboblar','Shashlik','1 six','Mol go‘shti',18000,true,'shashlik'),
 ('Fast food','Lavash','1 dona','Mol go‘shtli',30000,false,'lavash_mol'),
 ('Fast food','Burger','1 dona','Mol go‘shtli kotlet',32000,false,'burger'),
 ('Pitsa','Pepperoni','1 dona','32 sm',75000,false,'pepperoni'),
 ('Salatlar','Sezar','1 portsiya','Tovuq bilan',35000,false,'sezar'),
 ('Non va somsa','Tandir non','1 dona','Issiq',5000,false,'non'),
 ('Non va somsa','Somsa','1 dona','Go‘shtli',9000,false,'somsa'),
 ('Ichimliklar','Ko‘k choy','1 choynak','',5000,false,'choy'),
 ('Ichimliklar','Limonad','1 stakan','',15000,false,'limonad'),
 ('Shirinliklar','Medovik','1 bo‘lak','',25000,false,'medovik')
) v(c, n, u, t, p, pop, f);

-- Doimiy mijoz (90 555 55 55): kecha yetkazilgan buyurtma — unga qo'ng'iroq shart emas. Qora ro'yxatda bitta belgi (90 444 44 44) — hali bloklanmagan
do $$
declare s stores%rowtype; p products%rowtype; v bigint; i int;
begin
  select * into s from stores where slug = 'namuna-oshxona';
  select * into p from products where store_id = s.id and name = 'Osh';
  for i in 1..2 loop
    insert into orders (store_id, status, store_name, store_lat, store_lng, customer_name, customer_phone, region_id, district, mfy, address, cust_lat, cust_lng, distance_km,
                        subtotal, delivery_fee, total, payment_method, payment_status, reject_reason, created_at, updated_at)
    values (s.id, case i when 1 then 'YETKAZILDI' else 'RAD_ETILDI' end::order_status, s.name, s.lat, s.lng, case i when 1 then 'Doimiy Mijoz' else 'Soxta Buyurtmachi' end,
            case i when 1 then '+998905555555' else '+998904444444' end, 'fergana', s.district, 'Mustaqillik MFY', 'Mustaqillik ko‘chasi 5', s.lat, s.lng, 1,
            p.price, 5000, p.price + 5000, 'CASH', case i when 1 then 'PAID' else 'PENDING' end::payment_status, case i when 2 then 'Buyurtma telefon orqali tasdiqlanmadi' end, now() - interval '1 day', now() - interval '1 day') returning id into v;
    insert into order_items (order_id, product_id, name, price, qty) values (v, p.id, p.name, p.price, 1);
    if i = 2 then insert into phone_flags (phone, customer_name, store_id, order_id, flagged_by, created_at) values ('+998904444444', 'Soxta Buyurtmachi', s.id, v, s.owner_id, now() - interval '1 day'); end if;
  end loop;
end $$;

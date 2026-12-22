-- =====================================================================
-- YETKAZ — 006: Kafe ochishda guvohnoma talab qilinmaydi
-- Ariza: muqova va kafe KIRISH surati majburiy (kirish surati do'kon sahifasida hammaga ko'rinadi).
-- register_store qayta yoziladi (imzo o'zgarmaydi — eski ilovalar ham ishlayveradi). Qayta ishga tushirish xavfsiz.
-- =====================================================================

create or replace function register_store(
  p_name text, p_category text, p_description text, p_plan text, p_region text, p_district text,
  p_address text, p_landmark text, p_phone text, p_lat double precision, p_lng double precision,
  p_schedule jsonb, p_delivery_fee int, p_free_from int, p_areas jsonb, p_min_order int, p_prep int,
  p_logo text, p_banner text, p_storefront text, p_license text, p_mfy text default ''
) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_slug text; v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g');
begin
  if auth.uid() is null then raise exception 'Avval tizimga kiring' using errcode = 'P0001'; end if;
  if exists (select 1 from stores where owner_id = auth.uid()) then
    raise exception 'Sizda allaqachon kafe arizasi bor' using errcode = 'P0001';
  end if;
  if char_length(trim(coalesce(p_name, ''))) not between 2 and 80 then raise exception 'Kafe nomini kiriting (2–80 belgi)' using errcode = 'P0001'; end if;
  if not exists (select 1 from plans where id = p_plan) then raise exception 'Tarif topilmadi' using errcode = 'P0001'; end if;
  if exists (select 1 from plans where id = p_plan and is_custom) then
    raise exception 'Individual tarif uchun Telegramda @ozodbekvaliyevv ga yozing' using errcode = 'P0001';
  end if;
  if not exists (select 1 from regions where id = p_region) then raise exception 'Viloyatni tanlang' using errcode = 'P0001'; end if;
  if char_length(trim(coalesce(p_district, ''))) < 2 then raise exception 'Tuman yoki shaharni tanlang' using errcode = 'P0001'; end if;
  if not exists (select 1 from districts where region_id = p_region and name = trim(p_district)) then
    raise exception 'Tuman yoki shaharni ro''yxatdan tanlang' using errcode = 'P0001';
  end if;
  if char_length(trim(coalesce(p_mfy, ''))) not between 2 and 120 then raise exception 'Mahallani (MFY) tanlang' using errcode = 'P0001'; end if;
  if v_phone !~ '^\+998[0-9]{9}$' then raise exception 'Telefon +998XXXXXXXXX ko''rinishida bo''lsin' using errcode = 'P0001'; end if;
  if char_length(trim(coalesce(p_address, ''))) < 5 then raise exception 'Ko''cha va uy raqamini aniq yozing' using errcode = 'P0001'; end if;
  -- O'zbekiston chegarasi (taxminiy to'rtburchak) — noto'g'ri nuqtani to'xtatadi
  if p_lat is null or p_lng is null or p_lat not between 37.1 and 45.6 or p_lng not between 55.9 and 73.2 then
    raise exception 'Kafe joyini xaritada belgilang (O''zbekiston hududida)' using errcode = 'P0001';
  end if;
  if p_min_order is null or p_min_order not between 0 and 1000000 then raise exception 'Eng kam buyurtma 0–1 000 000 so''m' using errcode = 'P0001'; end if;
  if p_prep is not null and p_prep not between 5 and 180 then raise exception 'Tayyorlash vaqti 5–180 daqiqa' using errcode = 'P0001'; end if;
  if p_delivery_fee is not null and p_delivery_fee not between 0 and 200000 then raise exception 'Yetkazish narxi 0–200 000 so''m' using errcode = 'P0001'; end if;
  if coalesce(p_free_from, 0) <> 0 and p_free_from not between 1000 and 10000000 then raise exception 'Bepul yetkazish summasi kamida 1 000 so''m' using errcode = 'P0001'; end if;
  if coalesce(p_banner, '') = '' then raise exception 'Muqova suratini yuklang' using errcode = 'P0001'; end if;
  if coalesce(p_storefront, '') = '' then raise exception 'Kafe kirish suratini yuklang — mijozlar va kuryer shu bilan topadi' using errcode = 'P0001'; end if;
  -- Guvohnoma endi talab qilinmaydi; eski ilova yuborsa — faqat o'z papkasidagi fayl qabul qilinadi
  if coalesce(p_license, '') <> '' and p_license not like auth.uid()::text || '/%' then
    raise exception 'Hujjat fayli noto''g''ri' using errcode = 'P0001';
  end if;

  v_slug := coalesce(nullif(slugify(p_name), ''), 'kafe');
  while exists (select 1 from stores where slug = v_slug) loop
    v_slug := coalesce(nullif(slugify(p_name), ''), 'kafe') || '-' || substr(md5(random()::text), 1, 4);
  end loop;

  insert into stores(owner_id, slug, name, category, description, region_id, district, mfy, address, landmark, phone,
                     lat, lng, schedule, delivery_fee, free_from, delivery_areas, min_order, prep_minutes,
                     logo_url, banner_url, storefront_url, plan_id, status)
  values (auth.uid(), v_slug, trim(p_name), p_category, left(trim(coalesce(p_description, '')), 300), p_region, trim(p_district), trim(p_mfy),
          trim(p_address), coalesce(trim(p_landmark), ''), v_phone, p_lat, p_lng, p_schedule, p_delivery_fee, nullif(p_free_from, 0), coalesce(p_areas, '[]'::jsonb), p_min_order, p_prep,
          nullif(p_logo, ''), p_banner, p_storefront, p_plan, 'PENDING')
  returning id into v_id;
  if coalesce(p_license, '') <> '' then
    insert into store_docs(store_id, license_path) values (v_id, p_license);
  end if;

  perform log_audit('Ariza', 'Yangi kafe arizasi: ' || trim(p_name));
  return v_id;
end $$;

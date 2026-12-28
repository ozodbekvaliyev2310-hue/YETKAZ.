-- YETKAZ 044: kirillcha nomdan to'g'ri havola. Oldin "Шашлычная" → "saslycnay" bo'lib, harflar yo'qolardi, endi "shashlychnaya".
-- Havola abadiy (042), shuning uchun do'konlar ochilishidan oldin to'g'rilanadi. Mavjud do'konlarning havolasi o'zgarmaydi.
create or replace function slugify(p text) returns text language sql immutable as $$
  select trim(both '-' from regexp_replace(
    translate(
      replace(replace(replace(replace(replace(replace(replace(
        translate(p, 'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЫЭЮЯЎҚҒҲЪЬ', 'абвгдеёжзийклмнопрстуфхцчшщыэюяўқғҳъь'),
        'щ', 'sh'), 'ш', 'sh'), 'ч', 'ch'), 'ц', 'ts'), 'ю', 'yu'), 'я', 'ya'), 'ё', 'yo'),
      'абвгдежзийклмнопрстуфхыэўқғҳABCDEFGHIJKLMNOPQRSTUVWXYZъьʻʼ‘’''`',
      'abvgdejziyklmnoprstufxyeoqghabcdefghijklmnopqrstuvwxyz'),
    '[^a-z0-9]+', '-', 'g'))
$$;

create or replace function store_slug_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_base text; v_slug text; n int := 1;
begin
  if tg_op = 'UPDATE' then
    if new.slug is distinct from old.slug then
      raise exception 'Do''kon manzili o''zgarmaydi: chop etilgan QR kodlar shunga bog''langan' using errcode = 'P0001';
    end if;
    return new;
  end if;
  -- bir xil nomli ikki do'kon bir vaqtda ochilsa, navbat bilan
  perform pg_advisory_xact_lock(hashtextextended('store_slugs', 0));
  -- zaxiradan tiklash: o'z manzili o'zida qoladi
  if exists (select 1 from store_slugs where slug = new.slug and store_id = new.id) then return new; end if;
  -- 40 belgigacha: manzil qisqa bo'lsa QR katakchalari yirik chiqadi. So'z o'rtasidan kesilmaydi
  v_base := slugify(coalesce(new.slug, new.name));
  if char_length(v_base) > 40 then
    v_base := case when left(v_base, 41) like '%-%' then regexp_replace(left(v_base, 41), '-[^-]*$', '') else left(v_base, 40) end;
  end if;
  v_base := coalesce(nullif(trim(both '-' from v_base), ''), 'kafe');
  v_slug := v_base;
  while exists (select 1 from store_slugs where slug = v_slug) or exists (select 1 from stores where slug = v_slug) loop
    n := n + 1; v_slug := v_base || '-' || n;
  end loop;
  new.slug := v_slug;
  insert into store_slugs(slug, store_id) values (v_slug, new.id);
  return new;
end $$;

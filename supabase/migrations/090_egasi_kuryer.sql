-- 090 (2-yanvar): "O'zim yetkazaman" yoqilgan do'kon egasi telefonini ulasa yoki uzsa (paneldan chiqsa ham), do'kon holati shu zahoti yangilanadi.
-- Oldin faqat kuryerniki darrov, egasiniki daqiqada bir yangilanardi: do'kon "ochiq" ko'rinib, zakaz "kuryer yo'q" deb rad etilardi.
create or replace function courier_link_changed() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v uuid; u uuid[] := '{}';
begin
  if tg_table_name = 'profiles' then
    if tg_op <> 'INSERT' then u := u || old.store_id; end if;
    if tg_op <> 'DELETE' then u := u || new.store_id; end if;
  else
    -- Telegramini ulagan kuryer ishga tayyor
    if tg_table_name = 'tg_links' and tg_op = 'INSERT' then update profiles set resting_at = null where id = new.user_id and role = 'courier' and resting_at is not null; end if;
    if tg_op <> 'INSERT' then u := u || (select store_id from profiles where id = old.user_id and role = 'courier') || array(select id from stores where owner_id = old.user_id and owner_rides); end if;
    if tg_op <> 'DELETE' then u := u || (select store_id from profiles where id = new.user_id and role = 'courier') || array(select id from stores where owner_id = new.user_id and owner_rides); end if;
  end if;
  foreach v in array array(select distinct x from unnest(u) x where x is not null) loop perform refresh_couriers(v); end loop;
  return null;
end $$;

-- Ish vaqti 00:00–23:59 yozilgan do'kon yarim tunda bir daqiqa "yopiq" bo'lib qolmaydi: store_minutes_left() dagi kabi 23:55 va 00:05 orasi uzilish emas
create or replace function store_open_at(p_schedule jsonb, p_is_open boolean, p_at timestamp with time zone default now()) returns boolean language plpgsql stable as $$
declare
  loc timestamp := p_at at time zone 'Asia/Tashkent';
  t text := to_char(loc, 'HH24:MI');
  i int := extract(isodow from loc)::int - 1;
  d jsonb := p_schedule->i;
  y jsonb := p_schedule->((i + 6) % 7);
  x jsonb := p_schedule->((i + 1) % 7);
begin
  if not p_is_open or not valid_schedule(p_schedule) then return false; end if;
  -- kechagi tungi smenaning davomi (masalan 18:00–03:00)
  if not (y->>'off')::boolean and y->>'close' < y->>'open' and t < y->>'close' then return true; end if;
  if (d->>'off')::boolean then return false; end if;
  if coalesce(d->>'break_from', '') <> '' and t >= d->>'break_from' and t < d->>'break_to' then return false; end if;
  if d->>'open' = d->>'close' then return true; end if;          -- 24 soat
  if d->>'open' < d->>'close' then
    if t >= d->>'close' then return d->>'close' >= '23:55' and not (x->>'off')::boolean and x->>'open' <= '00:05'; end if;
    if t < d->>'open' then return d->>'open' <= '00:05' and not (y->>'off')::boolean and y->>'open' <= y->>'close' and (y->>'close' >= '23:55' or y->>'open' = y->>'close'); end if;
    return true;
  end if;
  return t >= d->>'open';                                          -- tungi smena, yarim tungacha
end $$;

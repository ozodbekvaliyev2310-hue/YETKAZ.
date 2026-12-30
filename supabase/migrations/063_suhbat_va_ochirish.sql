-- 063: 1) YETKAZ bilan suhbat — mijoz, do'kon va kuryer muammosini yozadi, sayt admini "7" paneldan yoki Telegramdan javob beradi
--      2) "Butunlay o'chirish" do'konni zakazlari tarixi bilan birga o'chiradi (egasi so'radi, 30-dekabr)
--      3) ovoz tekshiruvi natijasi: telefonda ovoz chiqdimi (sababi bilan)

create table if not exists public.help_threads (
  id uuid primary key default gen_random_uuid(),       -- hisobsiz odamga kalit ham shu: bilmagan odam o'qiy olmaydi
  no bigint generated always as identity (start with 101) unique,
  user_id uuid references public.profiles(id) on delete cascade,
  store_name text not null default '', kind text not null default 'mijoz',
  name text not null, phone text not null default '',
  closed boolean not null default false, wait boolean not null default true, -- wait: admin javobi kutilyapti
  fresh boolean not null default false,                                       -- fresh: odam javobni hali ko'rmagan
  ip text, created_at timestamptz not null default now(), last_at timestamptz not null default now()
);
create table if not exists public.help_msgs (
  id bigint generated always as identity primary key,
  thread_id uuid not null references public.help_threads(id) on delete cascade,
  admin boolean not null default false, body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index if not exists help_msgs_thread on public.help_msgs(thread_id, id);
create index if not exists help_threads_last on public.help_threads(last_at desc);
create unique index if not exists help_threads_user on public.help_threads(user_id) where user_id is not null; -- bitta odam — bitta suhbat
create table if not exists public.sound_checks (
  id bigint generated always as identity primary key, at timestamptz not null default now(),
  user_id uuid references public.profiles(id) on delete cascade, played boolean, heard boolean, why text not null default '', device text not null default ''
);
alter table public.help_threads enable row level security; alter table public.help_msgs enable row level security; alter table public.sound_checks enable row level security;
revoke all on public.help_threads, public.help_msgs, public.sound_checks from public, anon, authenticated;
grant all on public.help_threads, public.help_msgs, public.sound_checks to service_role;

create or replace function public.help_json(p_id uuid) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('id', t.id, 'no', t.no, 'name', t.name, 'phone', t.phone, 'store', t.store_name, 'kind', t.kind, 'closed', t.closed, 'fresh', t.fresh, 'wait', t.wait,
    'msgs', coalesce((select json_agg(json_build_object('id', m.id, 'admin', m.admin, 'body', m.body, 'at', m.created_at) order by m.id)
                        from (select * from help_msgs where thread_id = t.id order by id desc limit 200) m), '[]'::json))
    from help_threads t where t.id = p_id
$$;

/* Kimning suhbati: hisobiga kirgan bo'lsa — hisobiniki, bo'lmasa telefonida saqlangan kaliti */
create or replace function public.help_find(p_key uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select case when live_uid() is not null then (select id from help_threads where user_id = live_uid())
              else (select id from help_threads where id = p_key and user_id is null) end
$$;

create or replace function public.help_send(p_key uuid, p_body text, p_name text default '', p_phone text default '') returns json
language plpgsql security definer set search_path = public as $$
declare v_id uuid; me profiles%rowtype; v_uid uuid := live_uid(); v_body text := trim(coalesce(p_body, '')); v_name text := trim(coalesce(p_name, '')); v_phone text := left(regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g'), 16);
        v_ip text := request_ip(); v_store text := ''; v_kind text := 'mijoz'; v_new boolean := false;
begin
  if auth.uid() is not null and v_uid is null then raise exception 'Avval tizimga kiring' using errcode = 'P0001'; end if;
  if char_length(v_body) < 2 then raise exception 'Muammoni yozing' using errcode = 'P0001'; end if;
  if char_length(v_body) > 1000 then raise exception 'Xabar 1000 ta belgidan oshmasin' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('yordam' || coalesce(v_uid::text, p_key::text, '')));
  v_id := help_find(p_key);
  if v_id is null then
    if v_uid is not null then
      select * into me from profiles where id = v_uid;
      if me.role = 'super_admin' then raise exception 'Bu suhbatda siz javob berasiz: “7” paneldagi Murojaatlar' using errcode = 'P0001'; end if;
      select coalesce(s.name, '') into v_store from stores s where s.id = me.store_id or s.owner_id = me.id order by (s.id = me.store_id) desc nulls last limit 1;
      v_kind := case when me.role = 'courier' then 'kuryer' when me.role = 'customer' and coalesce(v_store, '') = '' then 'mijoz' else 'dokon' end;
      v_name := coalesce(nullif(v_name, ''), nullif(me.full_name, ''), 'Foydalanuvchi'); v_phone := coalesce(nullif(v_phone, ''), me.phone, '');
    else
      if p_key is null then raise exception 'Sahifani yangilang' using errcode = 'P0001'; end if;
      if exists (select 1 from help_threads where id = p_key) then raise exception 'Bu suhbat hisobingizga bog''langan. Avval tizimga kiring' using errcode = 'P0001'; end if;
      if char_length(v_name) < 2 then raise exception 'Ismingizni kiriting' using errcode = 'P0001'; end if;
    end if;
    -- spam: bitta internetdan kuniga 5 ta, hammasi bo'lib 300 ta yangi suhbat
    if v_ip is not null and (select count(*) from help_threads where ip = v_ip and created_at > now() - interval '1 day') >= 5
       or (select count(*) from help_threads where created_at > now() - interval '1 day') >= 300 then
      raise exception 'Bugun murojaatlar ko''p. Ertaga yozing yoki do''koningizga qo''ng''iroq qiling' using errcode = 'P0001';
    end if;
    delete from help_threads where last_at < now() - interval '180 days';
    insert into help_threads(id, user_id, store_name, kind, name, phone, ip) values (coalesce(case when v_uid is null then p_key end, gen_random_uuid()), v_uid, coalesce(v_store, ''), v_kind, left(v_name, 80), v_phone, v_ip) returning id into v_id;
    v_new := true;
  end if;
  -- internet uzilib qayta bosilsa bir xil xabar ikki marta tushmaydi
  if not exists (select 1 from help_msgs where thread_id = v_id and not admin and body = v_body and created_at > now() - interval '2 minutes') then
    if (select count(*) from help_msgs where thread_id = v_id and not admin and created_at > now() - interval '10 minutes') >= 10 then
      raise exception 'Juda tez yozyapsiz. Bir necha daqiqa kuting' using errcode = 'P0001';
    end if;
    insert into help_msgs(thread_id, body) values (v_id, v_body);
    update help_threads set wait = true, closed = false, fresh = false, last_at = now() where id = v_id;
    perform notify_call(jsonb_build_object('event', 'help_new', 'thread', v_id), 'admin-bot');
  end if;
  return help_json(v_id);
end $$;

create or replace function public.help_get(p_key uuid default null) returns json
language plpgsql security definer set search_path = public as $$
declare v_id uuid; r json;
begin
  -- hisobsiz yozib, keyin kirgan bo'lsa suhbati hisobiga o'tadi
  if live_uid() is not null and p_key is not null and help_find(p_key) is null and not coalesce(is_super_admin(), false) then
    update help_threads set user_id = live_uid() where id = p_key and user_id is null;
  end if;
  v_id := help_find(p_key);
  if v_id is null then return null; end if;
  r := help_json(v_id);
  update help_threads set fresh = false where id = v_id and fresh;
  return r;
end $$;

/* Javob keldimi: ochmasdan so'raladi (belgi va xabar uchun) */
create or replace function public.help_fresh(p_key uuid default null) returns text
language sql stable security definer set search_path = public as $$
  select (select left(m.body, 140) from help_msgs m where m.thread_id = t.id and m.admin order by m.id desc limit 1) from help_threads t where t.id = help_find(p_key) and t.fresh
$$;

create or replace function public.help_list(p_all boolean default false) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not coalesce(is_super_admin(), false) then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  return (select coalesce(json_agg(x order by x.wait desc, x.last_at desc), '[]'::json) from (
    select t.id, t.no, t.name, t.phone, t.store_name as store, t.kind, t.closed, t.wait, t.last_at,
           (select left(m.body, 160) from help_msgs m where m.thread_id = t.id order by m.id desc limit 1) as last
      from help_threads t where p_all or not t.closed order by t.wait desc, t.last_at desc limit 200) x);
end $$;

create or replace function public.help_open(p_id uuid) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not coalesce(is_super_admin(), false) then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  return help_json(p_id);
end $$;

create or replace function public.help_answer(p_id uuid, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare v_body text := trim(coalesce(p_body, ''));
begin
  if char_length(v_body) not between 1 and 1000 then raise exception 'Javob 1–1000 ta belgi bo''lsin' using errcode = 'P0001'; end if;
  update help_threads set wait = false, closed = false, fresh = true, last_at = now() where id = p_id;
  if not found then raise exception 'Suhbat topilmadi' using errcode = 'P0001'; end if;
  if exists (select 1 from help_msgs where thread_id = p_id and admin and body = v_body and created_at > now() - interval '20 seconds') then return; end if;
  insert into help_msgs(thread_id, admin, body) values (p_id, true, v_body);
  perform notify_call(jsonb_build_object('event', 'help_reply', 'thread', p_id), 'notify');
end $$;

create or replace function public.help_reply(p_id uuid, p_body text) returns json
language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(is_super_admin(), false) then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  perform help_answer(p_id, p_body);
  return help_json(p_id);
end $$;

create or replace function public.help_done(p_id uuid, p_closed boolean default true) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(is_super_admin(), false) then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  update help_threads set closed = coalesce(p_closed, true), wait = false where id = p_id;
end $$;

/* Bot uchun (faqat server): xabar matni va kimga borishi; Telegramdan javob */
create or replace function public.bot_help(p_id uuid) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('no', t.no, 'name', t.name, 'phone', t.phone, 'store', t.store_name, 'kind', t.kind,
    'ask', (select m.body from help_msgs m where m.thread_id = t.id and not m.admin order by m.id desc limit 1),
    'answer', (select m.body from help_msgs m where m.thread_id = t.id and m.admin order by m.id desc limit 1),
    'admins', admin_telegram_chats(), 'chats', (select coalesce(array_agg(distinct l.chat_id), '{}') from tg_links l where l.user_id = t.user_id))
    from help_threads t where t.id = p_id
$$;
create or replace function public.bot_help_act(p_chat bigint, p_no bigint, p_id uuid, p_body text) returns text
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if p_chat is null or not (p_chat = any(admin_telegram_chats())) then return 'forbidden'; end if;
  select id into v_id from help_threads where id = p_id or no = p_no limit 1;
  if v_id is null then return 'not_found'; end if;
  if p_body is null then update help_threads set closed = true, wait = false where id = v_id; return 'done'; end if;
  perform help_answer(v_id, p_body);
  return 'sent';
end $$;

create or replace function public.log_sound(p_played boolean, p_heard boolean, p_why text default '', p_device text default '') returns void
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from sound_checks where at > now() - interval '1 day') >= 300 then return; end if;
  delete from sound_checks where at < now() - interval '30 days';
  insert into sound_checks(user_id, played, heard, why, device) values (live_uid(), p_played, p_heard, left(coalesce(p_why, ''), 200), left(coalesce(p_device, ''), 200));
end $$;

revoke all on function public.help_json(uuid), public.help_find(uuid), public.help_answer(uuid, text), public.bot_help(uuid), public.bot_help_act(bigint, bigint, uuid, text),
  public.help_send(uuid, text, text, text), public.help_get(uuid), public.help_fresh(uuid), public.help_list(boolean), public.help_open(uuid), public.help_reply(uuid, text), public.help_done(uuid, boolean),
  public.log_sound(boolean, boolean, text, text) from public, anon, authenticated;
grant execute on function public.help_send(uuid, text, text, text), public.help_get(uuid), public.help_fresh(uuid), public.log_sound(boolean, boolean, text, text) to anon, authenticated;
grant execute on function public.help_list(boolean), public.help_open(uuid), public.help_reply(uuid, text), public.help_done(uuid, boolean) to authenticated;
grant execute on function public.bot_help(uuid), public.bot_help_act(bigint, bigint, uuid, text) to service_role;

/* Butunlay o'chirish: zakazlar tarixi ham o'chadi. Himoya: faqat sayt admini va faqat muzlatilgan do'kon */
create or replace function public.admin_delete_store(p_store uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s stores%rowtype; o profiles%rowtype; n int;
begin
  if not coalesce(is_super_admin(), false) then raise exception 'Ruxsat yo''q' using errcode = 'P0001'; end if;
  select * into s from stores where id = p_store for update;
  if not found then raise exception 'Do''kon topilmadi' using errcode = 'P0001'; end if;
  if s.status <> 'BLOCKED' then raise exception 'Avval do''konni yoping' using errcode = 'P0001'; end if;
  select * into o from profiles where id = s.owner_id;
  delete from payments where order_id in (select id from orders where store_id = s.id);
  delete from orders where store_id = s.id; get diagnostics n = row_count;
  update orders set courier_id = null where courier_id in (select id from profiles where store_id = s.id and panel is not null);
  delete from auth.users where id in (select id from profiles where store_id = s.id and panel is not null);
  update profiles set role = 'customer', region_id = null where store_id = s.id and id <> s.owner_id and role in ('manager', 'courier');
  delete from stores where id = s.id;
  if o.role = 'seller' then
    update orders set customer_id = null where customer_id = o.id;
    delete from auth.users where id = o.id;
  end if;
  perform log_audit('Super Admin', s.name || ' butunlay o''chirildi (' || n || ' ta zakaz tarixi bilan)');
end $$;

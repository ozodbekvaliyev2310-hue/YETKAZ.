-- 060: bot avval kanalga obuna bo'lishni so'raydi. Kutayotgan odam nima uchun kelgani shu yerda turadi: obuna bo'lishi bilan ish o'zi davom etadi
create table if not exists public.tg_gate (
  chat_id bigint primary key,
  payload text not null default '' check (length(payload) <= 64),
  message_id bigint,
  created_at timestamptz not null default now()
);
alter table public.tg_gate enable row level security;
revoke all on public.tg_gate from anon, authenticated;
grant all on public.tg_gate to service_role;

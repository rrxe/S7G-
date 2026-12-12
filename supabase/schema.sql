-- S7G Mining — Supabase / PostgreSQL schema
-- شغّله مرة وحدة في Supabase → SQL Editor (آمن لو انعاد تشغيله)

create table if not exists public.users (
  id          text primary key,
  data        jsonb not null,
  updated_at  timestamptz not null default now()
);

create table if not exists public.tasks (
  id          text primary key,
  position    integer not null default 0,
  data        jsonb not null,
  updated_at  timestamptz not null default now()
);

create table if not exists public.withdrawals (
  id          text primary key,
  user_id     text not null,
  status      text not null,
  created_at  bigint not null,
  data        jsonb not null,
  updated_at  timestamptz not null default now()
);
create index if not exists idx_withdrawals_status on public.withdrawals(status);
create index if not exists idx_withdrawals_user   on public.withdrawals(user_id);

create table if not exists public.activation_orders (
  id          text primary key,
  user_id     text not null,
  status      text not null,
  created_at  bigint not null,
  data        jsonb not null,
  updated_at  timestamptz not null default now()
);
create index if not exists idx_activation_user_status on public.activation_orders(user_id, status);

create table if not exists public.proof_challenges (
  user_id     text primary key,
  data        jsonb not null,
  updated_at  timestamptz not null default now()
);

create table if not exists public.app_state (
  key         text primary key,
  value       jsonb not null,
  updated_at  timestamptz not null default now()
);

create table if not exists public.audit (
  id          text primary key,
  actor       text not null,
  action      text not null,
  at          bigint not null,
  data        jsonb not null
);
create index if not exists idx_audit_at on public.audit(at desc);

-- أمان: تفعيل RLS بدون أي policy = لا أحد يقدر يقرأ/يكتب عبر anon key أو REST API.
-- الخادم يستخدم Supabase REST عبر SUPABASE_SERVICE_ROLE_KEY مثل Thekiller S2.1.
alter table public.users             enable row level security;
alter table public.tasks             enable row level security;
alter table public.withdrawals       enable row level security;
alter table public.activation_orders enable row level security;
alter table public.proof_challenges  enable row level security;
alter table public.app_state         enable row level security;
alter table public.audit             enable row level security;

revoke all on public.users, public.tasks, public.withdrawals, public.activation_orders,
              public.proof_challenges, public.app_state, public.audit
  from anon, authenticated;


-- السماح لخادم S7G بالوصول عبر SUPABASE_SERVICE_ROLE_KEY فقط.
GRANT ALL ON TABLE public.users, public.tasks, public.withdrawals,
  public.activation_orders, public.proof_challenges, public.app_state, public.audit
TO service_role;

-- S7G Mining — Supabase / PostgreSQL schema
-- آمن للتشغيل أكثر من مرة (idempotent). الخادم يشغّله تلقائياً عند الإقلاع أيضاً.

CREATE TABLE IF NOT EXISTS public.users (
  id          text PRIMARY KEY,
  data        jsonb NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.tasks (
  id          text PRIMARY KEY,
  position    integer NOT NULL DEFAULT 0,
  data        jsonb NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_tasks_position ON public.tasks(position);

CREATE TABLE IF NOT EXISTS public.withdrawals (
  id          text PRIMARY KEY,
  user_id     text NOT NULL,
  status      text NOT NULL,
  created_at  bigint NOT NULL,
  data        jsonb NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_withdrawals_status ON public.withdrawals(status);
CREATE INDEX IF NOT EXISTS idx_withdrawals_user ON public.withdrawals(user_id);
CREATE INDEX IF NOT EXISTS idx_withdrawals_created ON public.withdrawals(created_at DESC);

CREATE TABLE IF NOT EXISTS public.activation_orders (
  id          text PRIMARY KEY,
  user_id     text NOT NULL,
  status      text NOT NULL,
  created_at  bigint NOT NULL,
  data        jsonb NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_activation_user_status ON public.activation_orders(user_id, status);
CREATE INDEX IF NOT EXISTS idx_activation_status ON public.activation_orders(status);

CREATE TABLE IF NOT EXISTS public.proof_challenges (
  user_id     text PRIMARY KEY,
  data        jsonb NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.app_state (
  key         text PRIMARY KEY,
  value       jsonb NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.audit (
  id          text PRIMARY KEY,
  actor       text NOT NULL,
  action      text NOT NULL,
  at          bigint NOT NULL,
  data        jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_at ON public.audit(at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_actor ON public.audit(actor);

-- الخادم يستخدم Supabase REST بمفتاح service_role مثل Thekiller S2.1.
-- نفعّل RLS ونسحب الصلاحيات من anon/authenticated؛ service_role فقط للخادم.
ALTER TABLE public.users              ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tasks              ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.withdrawals        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activation_orders  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.proof_challenges   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_state          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit              ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.users, public.tasks, public.withdrawals, public.activation_orders,
              public.proof_challenges, public.app_state, public.audit
  FROM anon, authenticated;


-- السماح لخادم S7G بالوصول عبر SUPABASE_SERVICE_ROLE_KEY فقط.
GRANT ALL ON TABLE public.users, public.tasks, public.withdrawals,
  public.activation_orders, public.proof_challenges, public.app_state, public.audit
TO service_role;

-- AfterBell schema.
--
-- Access model
--   * Users authenticate with Sign-In With Ethereum. The Next.js server verifies the signature and derives an
--     owner_id ("wallet:<lowercase address>" or "demo:<uuid>") — never from client input.
--   * The server talks to Postgres with the service-role key and always filters by owner_id.
--   * RLS is enabled on every table. anon gets nothing. The optional `authenticated` policies below allow
--     read-only access when a Supabase JWT carries a `wallet_address` claim (e.g. minted after SIWE).
--   * Only public data and configuration are stored: no private keys, seed phrases or API secrets.
--
-- Each domain table keeps indexed columns for querying/RLS plus `payload jsonb` holding the full document as
-- produced by the application (validated server-side with zod before it is written).

create extension if not exists pgcrypto;

-- ------------------------------------------------------------------ users & wallets

create table if not exists public.users (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  display_name text
);

create table if not exists public.wallet_profiles (
  address text primary key check (address ~ '^0x[0-9a-f]{40}$'),
  user_id uuid not null references public.users(id) on delete cascade,
  last_chain_id integer,
  last_sign_in_at timestamptz,
  created_at timestamptz not null default now()
);

-- ------------------------------------------------------------------ helper

create or replace function public.afterbell_owner_id() returns text
language sql stable as $$
  select case
    when auth.jwt() ->> 'wallet_address' is null then null
    else 'wallet:' || lower(auth.jwt() ->> 'wallet_address')
  end
$$;

-- ------------------------------------------------------------------ domain tables

create table if not exists public.agents (
  id uuid primary key,
  owner_id text not null,
  agent_id uuid,                    -- unused for agents (kept for a uniform store interface)
  name text not null,
  status text not null check (status in ('active', 'paused', 'retired')),
  mode text not null check (mode in ('live', 'demo')),
  mandate_hash text not null check (mandate_hash ~ '^0x[0-9a-f]{64}$'),
  payload jsonb not null,           -- full Agent: mandate, treasury metadata, onchain record, risk config
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists agents_owner_idx on public.agents (owner_id, created_at desc);

-- Agent mandates and treasury metadata live inside agents.payload (mandate, treasury.onchain). These views
-- expose them as relations for analytics and inspection.
create or replace view public.agent_mandates as
  select id as agent_id, owner_id, mandate_hash,
         payload -> 'mandate' as mandate, payload -> 'risk' as risk_config, payload -> 'treasury' -> 'targetAllocations' as target_allocations
  from public.agents;

create or replace view public.treasury_metadata as
  select id as agent_id, owner_id,
         (payload -> 'treasury' -> 'onchain' ->> 'status') as onchain_status,
         (payload -> 'treasury' -> 'onchain' ->> 'chainId')::int as chain_id,
         (payload -> 'treasury' -> 'onchain' ->> 'treasuryAddress') as treasury_address,
         (payload -> 'treasury' -> 'onchain' ->> 'agentId') as onchain_agent_id,
         (payload -> 'treasury' -> 'onchain' ->> 'txHash') as creation_tx
  from public.agents;

create table if not exists public.portfolio_snapshots (
  id uuid primary key,
  owner_id text not null,
  agent_id uuid not null references public.agents(id) on delete cascade,
  total_value_usd numeric not null,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz
);
create index if not exists snapshots_agent_idx on public.portfolio_snapshots (owner_id, agent_id, created_at desc);

-- Demo-only simulated holdings (never used for live agents).
create table if not exists public.simulated_holdings (
  id uuid primary key,
  owner_id text not null check (owner_id like 'demo:%'),
  agent_id uuid not null references public.agents(id) on delete cascade,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz
);

create table if not exists public.research_reports (
  id uuid primary key,
  owner_id text not null,
  agent_id uuid not null references public.agents(id) on delete cascade,
  confidence integer check (confidence between 0 and 100),
  payload jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz
);
create index if not exists reports_agent_idx on public.research_reports (owner_id, agent_id, created_at desc);

create table if not exists public.risk_alerts (
  id uuid primary key,
  owner_id text not null,
  agent_id uuid not null references public.agents(id) on delete cascade,
  severity text not null check (severity in ('info', 'low', 'medium', 'high')),
  type text not null,
  resolved boolean not null default false,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz
);
create index if not exists alerts_agent_idx on public.risk_alerts (owner_id, agent_id, created_at desc);

create table if not exists public.rebalancing_proposals (
  id uuid primary key,
  owner_id text not null,
  agent_id uuid not null references public.agents(id) on delete cascade,
  kind text not null,
  status text not null check (status in ('pending', 'approved', 'awaiting_execution', 'executed', 'executed_simulated', 'rejected', 'expired')),
  expires_at timestamptz not null,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz
);
create index if not exists proposals_owner_idx on public.rebalancing_proposals (owner_id, status, created_at desc);

create table if not exists public.approval_records (
  id uuid primary key,
  owner_id text not null,
  agent_id uuid not null references public.agents(id) on delete cascade,
  proposal_id uuid not null references public.rebalancing_proposals(id) on delete cascade,
  action text not null check (action in ('approve', 'reject')),
  payload jsonb not null,          -- includes signer, signed message and EIP-191 signature for live decisions
  created_at timestamptz not null default now(),
  updated_at timestamptz
);

create table if not exists public.transaction_records (
  id uuid primary key,
  owner_id text not null,
  agent_id uuid not null references public.agents(id) on delete cascade,
  proposal_id uuid references public.rebalancing_proposals(id) on delete set null,
  kind text not null,
  chain_id integer not null,
  tx_hash text not null check (tx_hash ~ '^0x[0-9a-fA-F]{64}$'),
  status text not null check (status in ('confirmed', 'failed')),
  payload jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz
);
create index if not exists tx_agent_idx on public.transaction_records (owner_id, agent_id, created_at desc);

create table if not exists public.audit_logs (
  id uuid primary key,
  owner_id text not null,
  agent_id uuid references public.agents(id) on delete cascade,
  actor text not null,
  type text not null,
  tx_hash text,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz
);
create index if not exists audit_owner_idx on public.audit_logs (owner_id, created_at desc);
create index if not exists audit_agent_idx on public.audit_logs (owner_id, agent_id, created_at desc);

-- Audit logs are append-only for everyone except the service role (which only deletes demo workspaces).
create or replace function public.afterbell_block_audit_update() returns trigger language plpgsql as $$
begin
  raise exception 'audit_logs is append-only';
end $$;
drop trigger if exists audit_logs_no_update on public.audit_logs;
create trigger audit_logs_no_update before update on public.audit_logs for each row execute function public.afterbell_block_audit_update();

-- ------------------------------------------------------------------ row level security

do $$
declare t text;
begin
  foreach t in array array['users', 'wallet_profiles', 'agents', 'portfolio_snapshots', 'simulated_holdings', 'research_reports',
                           'risk_alerts', 'rebalancing_proposals', 'approval_records', 'transaction_records', 'audit_logs']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
  foreach t in array array['agents', 'portfolio_snapshots', 'research_reports', 'risk_alerts', 'rebalancing_proposals',
                           'approval_records', 'transaction_records', 'audit_logs']
  loop
    execute format('drop policy if exists %I on public.%I', t || '_owner_read', t);
    execute format('create policy %I on public.%I for select to authenticated using (owner_id = public.afterbell_owner_id())', t || '_owner_read', t);
  end loop;
end $$;

drop policy if exists wallet_profiles_self_read on public.wallet_profiles;
create policy wallet_profiles_self_read on public.wallet_profiles for select to authenticated
  using (address = lower(auth.jwt() ->> 'wallet_address'));

-- Views run with the invoker's privileges so RLS on agents applies.
alter view public.agent_mandates set (security_invoker = on);
alter view public.treasury_metadata set (security_invoker = on);

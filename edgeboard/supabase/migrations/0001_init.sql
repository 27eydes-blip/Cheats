-- EdgeBoard schema. Market data tables are public-read (service role writes);
-- user tables have RLS so each user sees only their own rows.

create extension if not exists vector;
create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- market data
create table if not exists events (
  id text primary key,                 -- = polymarket_event_id (see DECISIONS.md D-004)
  polymarket_event_id text not null unique,
  title text not null,
  slug text not null,
  category text,
  neg_risk boolean not null default false,
  end_date timestamptz,
  status text not null check (status in ('active','closed','archived')),
  updated_at timestamptz not null default now()
);

create table if not exists markets (
  id text primary key,                 -- Polymarket (Gamma) market id
  event_id text not null references events(id) on delete cascade,
  condition_id text not null,
  token_ids text[] not null default '{}',
  question text not null,
  description text not null default '',
  resolution_rules text not null default '',
  outcomes text[] not null default '{}',
  outcome_prices double precision[] not null default '{}',
  yes_price double precision,
  best_bid double precision,
  best_ask double precision,
  spread double precision,
  last_trade_price double precision,
  volume_24h double precision not null default 0,
  liquidity double precision not null default 0,
  close_time timestamptz,
  status text not null check (status in ('active','closed','resolved')),
  uma_status text,
  group_item_title text,
  neg_risk boolean not null default false,
  resolved_outcome_index int,
  slug text not null,
  event_slug text,
  category text,
  raw_json jsonb,
  updated_at timestamptz not null default now()
);
create index if not exists markets_event_idx on markets(event_id);
create index if not exists markets_status_vol_idx on markets(status, volume_24h desc);
create index if not exists markets_condition_idx on markets(condition_id);

create table if not exists price_snapshots (
  market_id text not null references markets(id) on delete cascade,
  ts timestamptz not null,
  mid double precision,
  bid double precision,
  ask double precision,
  volume double precision,
  primary key (market_id, ts)
);
create index if not exists price_snapshots_market_ts_idx on price_snapshots(market_id, ts desc);
create index if not exists price_snapshots_ts_idx on price_snapshots(ts);

create table if not exists book_snapshots (
  market_id text not null references markets(id) on delete cascade,
  ts timestamptz not null,
  bids jsonb not null,
  asks jsonb not null,
  depth_1pct double precision not null,
  depth_5pct double precision not null,
  primary key (market_id, ts)
);

create table if not exists trades (
  id bigserial primary key,
  market_id text not null references markets(id) on delete cascade,
  ts timestamptz not null,
  side text not null check (side in ('BUY','SELL')),
  outcome_index int not null,
  size double precision not null,
  price double precision not null,
  wallet_hash text not null,           -- salted hash of a public proxy wallet; never a name
  tx_hash text not null,
  unique (market_id, tx_hash, ts, outcome_index, size, price, wallet_hash)
);
create index if not exists trades_market_ts_idx on trades(market_id, ts desc);
create index if not exists trades_ts_idx on trades(ts);

create table if not exists wallet_stats (
  wallet text primary key,             -- wallet_hash, computed from public data only
  realized_pnl double precision not null default 0,
  win_rate double precision not null default 0,
  markets_traded int not null default 0,
  first_seen timestamptz not null default now(),
  notes text                           -- behavioural notes only; never a real-world identity
);

create table if not exists news_items (
  id text primary key,                 -- sha256(url) prefix
  source text not null,
  url text not null unique,
  title text not null,
  published_at timestamptz not null,
  summary text not null default '',
  embedding vector(256),
  entities jsonb not null default '[]',
  reliability double precision not null default 0.5,
  created_at timestamptz not null default now()
);
create index if not exists news_published_idx on news_items(published_at desc);

create table if not exists signals (
  id uuid primary key default gen_random_uuid(),
  market_id text not null references markets(id) on delete cascade,
  event_id text not null references events(id) on delete cascade,
  type text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  market_prob double precision,
  model_prob double precision,
  gap double precision,
  direction text not null default 'none',
  confidence double precision not null,
  rationale text not null,
  evidence jsonb not null default '[]',
  dedupe_key text not null,
  meta jsonb not null default '{}',
  status text not null default 'open' check (status in ('open','expired','resolved','suppressed')),
  outcome double precision,
  brier double precision,
  market_brier double precision,
  realized_gap double precision,
  expired_at timestamptz
);
create index if not exists signals_created_idx on signals(created_at desc);
create index if not exists signals_market_idx on signals(market_id);
create index if not exists signals_key_idx on signals(dedupe_key, created_at desc);
create index if not exists signals_status_idx on signals(status);

-- ---------------------------------------------------------------- ops
create table if not exists job_runs (
  id bigserial primary key,
  job text not null,
  started_at timestamptz not null,
  finished_at timestamptz not null,
  ok boolean not null,
  counts jsonb not null default '{}',
  error text
);
create index if not exists job_runs_job_idx on job_runs(job, finished_at desc);

create table if not exists dead_letters (
  id text primary key,
  job text not null,
  payload jsonb,
  error text not null,
  attempts int not null default 1,
  created_at timestamptz not null default now()
);

create table if not exists settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- users
create table if not exists plans (
  id text primary key check (id in ('free','pro','elite')),
  name text not null,
  price_cents int not null,
  stripe_price_id text,
  watchlist_limit int,                 -- null = unlimited
  realtime boolean not null,
  channels text[] not null,
  api_access boolean not null default false,
  export boolean not null default false
);
insert into plans (id, name, price_cents, watchlist_limit, realtime, channels, api_access, export) values
  ('free',  'Free',  0,    3,    false, '{}',                              false, false),
  ('pro',   'Pro',   2900, null, true,  '{email,telegram,discord}',        false, false),
  ('elite', 'Elite', 9900, null, true,  '{email,telegram,discord,sms}',    true,  true)
on conflict (id) do nothing;

create table if not exists users (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  plan text not null default 'free' references plans(id),
  stripe_customer_id text unique,
  timezone text not null default 'UTC',
  quiet_start int check (quiet_start between 0 and 23),
  quiet_end int check (quiet_end between 0 and 23),
  channels jsonb not null default '{}',
  alert_types text[] not null default '{}',
  min_gap double precision not null default 0.05,
  min_confidence double precision not null default 0.5,
  watchlist_only boolean not null default false,
  api_key_hash text unique,
  created_at timestamptz not null default now()
);

create table if not exists watchlists (
  user_id uuid not null references users(id) on delete cascade,
  market_id text not null references markets(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, market_id)
);

create table if not exists alerts_sent (
  id bigserial primary key,
  user_id uuid not null references users(id) on delete cascade,
  signal_id uuid not null references signals(id) on delete cascade,
  channel text not null,
  sent_at timestamptz not null default now(),
  status text not null check (status in ('sent','failed','skipped')),
  error text
);
create unique index if not exists alerts_sent_dedupe on alerts_sent(user_id, signal_id, channel) where status = 'sent';

-- New auth user -> profile row.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.users (id, email) values (new.id, new.email) on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Watchlist limit enforced in the database too, not just the UI.
create or replace function public.enforce_watchlist_limit() returns trigger
language plpgsql security definer set search_path = public as $$
declare lim int; n int;
begin
  select p.watchlist_limit into lim from users u join plans p on p.id = u.plan where u.id = new.user_id;
  if lim is not null then
    select count(*) into n from watchlists where user_id = new.user_id;
    if n >= lim then raise exception 'watchlist limit reached for plan'; end if;
  end if;
  return new;
end $$;
drop trigger if exists watchlist_limit on watchlists;
create trigger watchlist_limit before insert on watchlists
  for each row execute function public.enforce_watchlist_limit();

-- ---------------------------------------------------------------- RLS
alter table users enable row level security;
alter table watchlists enable row level security;
alter table alerts_sent enable row level security;
alter table plans enable row level security;

create policy users_self_select on users for select using (auth.uid() = id);
-- Users may update their own prefs but never their plan or billing ids (column grants below).
create policy users_self_update on users for update using (auth.uid() = id) with check (auth.uid() = id);
revoke update on users from authenticated;
grant update (timezone, quiet_start, quiet_end, channels, alert_types, min_gap, min_confidence, watchlist_only)
  on users to authenticated;

create policy watchlists_self on watchlists for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy alerts_self_select on alerts_sent for select using (auth.uid() = user_id);
create policy plans_public_read on plans for select using (true);

-- Market data: readable by anyone (anon key), writable only by the service role (bypasses RLS).
do $$
declare t text;
begin
  foreach t in array array['events','markets','price_snapshots','book_snapshots','news_items']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists %I on %I', t || '_public_read', t);
    execute format('create policy %I on %I for select using (true)', t || '_public_read', t);
  end loop;
end $$;
-- signals: NO public policy. Free users get a 15-minute delay, enforced server-side,
-- so the anon key must not be able to read fresh signals directly.
alter table signals enable row level security;
alter table trades enable row level security;
alter table wallet_stats enable row level security;
alter table job_runs enable row level security;
alter table dead_letters enable row level security;  -- no policies: service role only
alter table settings enable row level security;      -- no policies: service role only

-- Hisab schema. Money is integer santim (1 birr = 100 santim). Dates are Gregorian `date`;
-- the Ethiopian date is derived in code (src/lib/ethcal.ts).

create table if not exists shops (
  id serial primary key,
  name text not null
);

alter table shops add column if not exists sheet_id text;

create table if not exists branches (
  id serial primary key,
  shop_id int not null references shops(id),
  name text not null,
  unique (shop_id, name)
);

create table if not exists users (
  id serial primary key,
  shop_id int not null references shops(id),
  telegram_id bigint unique not null,
  name text not null,
  role text not null check (role in ('owner','manager','accountant')),
  branch_id int references branches(id)  -- null = all branches
);

-- Append-only ledger. A correction is a new row with reverses_id set (see trigger below).
create table if not exists entries (
  id bigserial primary key,
  shop_id int not null references shops(id),
  branch_id int not null references branches(id),
  created_by int references users(id),
  kind text not null check (kind in ('income','expense')),
  amount_santim bigint not null check (amount_santim > 0),
  orig_amount_minor bigint,            -- amount in the original currency (cents) when not ETB
  orig_currency text not null default 'ETB',
  fx_rate numeric(14,6),               -- ETB per 1 unit of orig_currency
  fx_source text,
  category text not null,
  counterparty text,
  note text,
  occurred_on date not null,
  source text not null check (source in ('text','receipt','statement','review','system')),
  confidence numeric(4,3),
  reverses_id bigint references entries(id),
  idem_key text unique,                -- Telegram update_id + index, or statement line id
  created_at timestamptz not null default now()
);
create index if not exists entries_shop_date on entries (shop_id, occurred_on);

create or replace function entries_immutable() returns trigger as $$
begin
  raise exception 'entries is append-only: insert a reversing entry instead';
end $$ language plpgsql;

drop trigger if exists entries_no_update on entries;
create trigger entries_no_update before update or delete on entries
  for each row execute function entries_immutable();

-- Signed view: income positive, expense negative; a reversal flips the sign of the row it cancels.
create or replace view ledger as
select e.*,
  (case when e.kind = 'income' then 1 else -1 end)
  * (case when e.reverses_id is null then 1 else -1 end) * e.amount_santim as signed_santim
from entries e;

create table if not exists review_queue (
  id bigserial primary key,
  shop_id int not null references shops(id),
  branch_id int not null references branches(id),
  created_by int references users(id),
  payload jsonb not null,              -- proposed entry fields
  reason text not null,                -- why it needs a human
  confidence numeric(4,3),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  resolved_by int references users(id),
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);

-- Per-shop rules learned from owner corrections. Run before the model.
create table if not exists rules (
  id serial primary key,
  shop_id int not null references shops(id),
  counterparty_key text not null,      -- lower-cased counterparty
  category text not null,
  enabled boolean not null default true,
  hits int not null default 0,
  created_at timestamptz not null default now(),
  unique (shop_id, counterparty_key)
);

create table if not exists stock_items (
  id serial primary key,
  shop_id int not null references shops(id),
  title text not null,
  reorder_point int not null default 5,
  lead_days int not null default 7,
  last_counted_on date,
  unique (shop_id, title)
);

create table if not exists stock_moves (
  id bigserial primary key,
  shop_id int not null references shops(id),
  branch_id int not null references branches(id),
  item_id int not null references stock_items(id),
  qty int not null,                    -- positive = received, negative = sold
  occurred_on date not null,
  entry_id bigint references entries(id),
  created_at timestamptz not null default now()
);

create table if not exists payables (
  id bigserial primary key,
  shop_id int not null references shops(id),
  direction text not null check (direction in ('payable','receivable')),
  counterparty text not null,
  amount_santim bigint not null check (amount_santim > 0),
  settled_santim bigint not null default 0,
  due_on date not null,
  note text,
  created_at timestamptz not null default now()
);

create table if not exists reminders (
  id serial primary key,
  shop_id int not null references shops(id),
  label text not null,
  due_on date not null,
  sent_offsets int[] not null default '{}'
);

create unique index if not exists reminders_unique on reminders (shop_id, label, due_on);

create table if not exists statements (
  id bigserial primary key,
  shop_id int not null references shops(id),
  filename text,
  created_at timestamptz not null default now()
);

create table if not exists statement_lines (
  id bigserial primary key,
  statement_id bigint not null references statements(id),
  occurred_on date not null,
  amount_santim bigint not null,       -- signed: positive = money in
  description text not null,
  matched_entry_id bigint references entries(id),
  class text not null check (class in ('matched','missing_receipt','duplicate','amount_mismatch','unknown')),
  note text
);

-- One row per agent run, so a wrong answer can be replayed from the dashboard.
create table if not exists traces (
  id bigserial primary key,
  shop_id int references shops(id),
  user_id int references users(id),
  input text not null,
  tool_calls jsonb not null default '[]',
  reply text,
  model text,
  tokens_in int,
  tokens_out int,
  latency_ms int,
  error text,
  created_at timestamptz not null default now()
);

create table if not exists processed_updates (
  update_id bigint primary key,
  created_at timestamptz not null default now()
);

create table if not exists llm_usage (
  day date not null,
  model text not null,
  calls int not null default 0,
  primary key (day, model)
);

create table if not exists login_codes (
  user_id int not null references users(id),
  code_hash text not null,
  expires_at timestamptz not null
);

-- Failed dashboard sign-ins per client address, used to lock out code guessing.
create table if not exists login_failures (
  ip text not null,
  at timestamptz not null default now()
);
create index if not exists login_failures_ip_at on login_failures (ip, at);

create type role as enum ('ADMIN', 'REVIEWER', 'VIEWER');
create type status as enum ('UPLOADED', 'PROCESSING', 'NEEDS_REVIEW', 'VALIDATED', 'REJECTED', 'FAILED');

create table workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 80),
  iban text, bic text,
  -- Approves an invoice without a person when nothing is wrong with it and its supplier is known.
  auto_approve boolean not null default false,
  is_demo boolean not null default false,
  -- A demo that is filled already and waits for its visitor.
  is_waiting boolean not null default false,
  expires_at timestamptz,
  created_at timestamptz not null default now()
);
create table users (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces on delete cascade,
  email text not null, name text not null, password_hash text,
  role role not null default 'REVIEWER',
  verified_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index users_email on users (lower(email));
create index users_workspace on users (workspace_id);
create table sessions (
  token_hash text primary key,
  user_id uuid not null references users on delete cascade,
  expires_at timestamptz not null, created_at timestamptz not null default now()
);
create index sessions_user on sessions (user_id);
-- Links for a new password, a confirmed address or an invitation. Only the hash is stored.
create table links (
  token_hash text primary key,
  kind text not null check (kind in ('RESET', 'VERIFY', 'INVITE')),
  user_id uuid references users on delete cascade,
  workspace_id uuid references workspaces on delete cascade,
  email text, role role,
  expires_at timestamptz not null, used_at timestamptz, created_at timestamptz not null default now()
);
create index links_user on links (user_id); create index links_workspace on links (workspace_id);
create table api_keys (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces on delete cascade,
  user_id uuid not null references users on delete cascade,
  name text not null, key_hash text not null unique, start text not null,
  last_used_at timestamptz, created_at timestamptz not null default now()
);
create index api_keys_workspace on api_keys (workspace_id); create index api_keys_user on api_keys (user_id);

-- The same bytes are stored once. Who may see them is decided by the documents that point to them.
create table files (hash text primary key, bytes bytea not null, preview bytea, created_at timestamptz not null default now());

create table suppliers (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces on delete cascade,
  name text not null, key text not null,
  address text, tax_id text, currency text,
  -- The account that was approved by a person. Another one on an invoice is an alarm.
  iban text, iban_approved_by uuid references users on delete set null, iban_approved_at timestamptz,
  category text,
  created_at timestamptz not null default now(),
  unique (workspace_id, key)
);
create table lessons (
  supplier_id uuid not null references suppliers on delete cascade,
  field text not null, place jsonb not null,
  taught_by uuid references users on delete set null, taught_at timestamptz not null default now(),
  uses integer not null default 0,
  primary key (supplier_id, field)
);

create table documents (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces on delete cascade,
  file_hash text not null references files, name text not null, kind text not null check (kind in ('PDF', 'IMAGE', 'SHEET', 'XML')), size integer not null,
  status status not null default 'UPLOADED',
  uploaded_by uuid references users on delete set null, origin text not null default 'UPLOAD' check (origin in ('UPLOAD', 'API', 'SAMPLE')),
  created_at timestamptz not null default now(),
  -- The queue is this table. A worker takes the oldest one that nobody else has.
  attempts integer not null default 0, run_after timestamptz not null default now(), taken_at timestamptz,
  problem text, read_ms integer, source text check (source in ('TEXT', 'PHOTO', 'DATA')), pages integer, language text,
  paper jsonb, data jsonb,
  supplier_id uuid references suppliers on delete set null,
  number text, issued date, due date, currency text,
  net numeric(14, 2), tax numeric(14, 2), gross numeric(14, 2),
  supplier_key text, supplier_name text, supplier_address text, supplier_tax_id text, iban text, reference text,
  -- For every field: where it is on the paper, how it was found and how sure that is.
  found jsonb not null default '{}',
  category text, note text,
  decided_by uuid references users on delete set null, decided_at timestamptz, decision_reason text, by_rule boolean not null default false,
  paid_at timestamptz,
  version integer not null default 1
);
create index documents_list on documents (workspace_id, created_at desc, id);
create index documents_status on documents (workspace_id, status);
create index documents_supplier on documents (supplier_id, issued);
create index documents_key on documents (workspace_id, supplier_key);
create index documents_file on documents (file_hash);
create index documents_queue on documents (run_after) where status in ('UPLOADED', 'PROCESSING');
create table lines (
  document_id uuid not null references documents on delete cascade,
  position integer not null,
  description text not null, quantity numeric(14, 4), unit_price numeric(14, 4), tax_rate numeric(6, 2), amount numeric(14, 2), box jsonb,
  primary key (document_id, position)
);
create table checks (
  document_id uuid not null references documents on delete cascade,
  position integer not null,
  code text not null, level text not null check (level in ('ERROR', 'WARNING')), field text, line integer, message text not null,
  other_id uuid references documents on delete set null,
  primary key (document_id, position)
);
create index checks_code on checks (code); create index checks_other on checks (other_id);

-- Nothing in here is ever changed. It says who did what.
create table events (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references workspaces on delete cascade,
  document_id uuid references documents on delete cascade,
  user_id uuid references users on delete set null, actor text not null,
  kind text not null, message text not null, detail jsonb,
  at timestamptz not null default now()
);
create index events_workspace on events (workspace_id, id desc); create index events_document on events (document_id, id desc);

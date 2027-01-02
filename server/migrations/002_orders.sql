-- What was ordered. An invoice is compared with it, and with what arrived.
create table orders (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces on delete cascade,
  supplier_id uuid not null references suppliers on delete cascade,
  number text not null check (length(number) between 1 and 60),
  -- The number without spaces and signs, so "PO 4411" on an invoice finds "PO-4411".
  key text not null check (key <> ''),
  currency text not null check (currency ~ '^[A-Z]{3}$'), ordered_on date not null, note text,
  status text not null default 'OPEN' check (status in ('OPEN', 'CLOSED')),
  created_by uuid references users on delete set null, created_at timestamptz not null default now(),
  unique (workspace_id, key)
);
create index orders_list on orders (workspace_id, created_at desc, id); create index orders_supplier on orders (supplier_id);
create table order_lines (
  order_id uuid not null references orders on delete cascade,
  position integer not null,
  description text not null, quantity numeric(14, 4) not null check (quantity > 0), unit_price numeric(14, 4) not null check (unit_price >= 0), tax_rate numeric(6, 2) check (tax_rate >= 0),
  primary key (order_id, position)
);

-- Every delivery is a new row and none is ever changed. A mistake is corrected with a second one that has a minus.
create table receipts (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders on delete cascade,
  -- Comes from the browser. The same form sent twice is one delivery.
  key uuid not null,
  received_on date not null, note text,
  user_id uuid references users on delete set null, actor text not null, created_at timestamptz not null default now(),
  unique (order_id, key), unique (id, order_id)
);
create table receipt_lines (
  receipt_id uuid not null, order_id uuid not null, position integer not null,
  quantity numeric(14, 4) not null check (quantity <> 0),
  primary key (receipt_id, position),
  foreign key (receipt_id, order_id) references receipts (id, order_id) on delete cascade,
  foreign key (order_id, position) references order_lines on delete cascade
);
create index receipt_lines_order on receipt_lines (order_id, position);

-- How a supplier calls something, and how our orders call it. Only a person can say that two names are the same.
create table product_names (
  supplier_id uuid not null references suppliers on delete cascade,
  theirs text not null, ours text not null,
  taught_by uuid references users on delete set null, taught_at timestamptz not null default now(),
  primary key (supplier_id, theirs)
);

-- The order is found by the reference on the invoice, until a person chooses one or says that there is none.
alter table documents add column order_id uuid references orders on delete set null;
alter table documents add column order_by_person boolean not null default false;
create index documents_order on documents (order_id) where order_id is not null;

create table restaurant_counters (
  restaurant_id uuid primary key references restaurants (id) on delete restrict,
  last_order_number integer not null default 0 check (last_order_number >= 0)
);

create table orders (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references restaurants (id) on delete restrict,
  order_number integer not null check (order_number > 0),
  public_token text not null unique check (char_length(public_token) >= 32),
  order_type text not null check (order_type in ('dine_in', 'takeaway')),
  table_id uuid,
  table_label text check (char_length(table_label) <= 40),
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'preparing', 'ready', 'completed', 'rejected', 'cancelled')),
  payment_status text not null default 'unpaid'
    check (payment_status in ('unpaid', 'paid', 'voided')),
  payment_method text check (payment_method in ('cash', 'card', 'other')),
  paid_at timestamptz,
  paid_by_user_id uuid references users (id) on delete restrict,
  customer_name text check (char_length(customer_name) <= 80),
  customer_phone text check (char_length(customer_phone) <= 30),
  notes text check (char_length(notes) <= 500),
  currency char(3) not null default 'TND',
  subtotal numeric(12,3) not null check (subtotal >= 0),
  service_charge numeric(12,3) not null default 0 check (service_charge >= 0),
  tax_total numeric(12,3) not null default 0 check (tax_total >= 0),
  total numeric(12,3) not null check (total >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (restaurant_id, id),
  unique (restaurant_id, order_number),
  foreign key (restaurant_id, table_id)
    references tables (restaurant_id, id) on delete restrict,
  check ((order_type = 'dine_in') = (table_id is not null)),
  check ((table_id is null) = (table_label is null)),
  check (total = subtotal + service_charge + tax_total),
  check (payment_status = 'unpaid' or (paid_at is not null and paid_by_user_id is not null))
);
create index orders_status_idx on orders (restaurant_id, status, created_at desc);
create index orders_created_idx on orders (restaurant_id, created_at desc);

create table order_items (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references restaurants (id) on delete restrict,
  order_id uuid not null,
  product_id uuid not null,
  product_name text not null check (char_length(product_name) between 1 and 120),
  unit_price numeric(12,3) not null check (unit_price >= 0),
  options_unit_total numeric(12,3) not null default 0 check (options_unit_total >= 0),
  quantity integer not null check (quantity between 1 and 99),
  line_total numeric(12,3) not null check (line_total >= 0),
  notes text check (char_length(notes) <= 200),
  created_at timestamptz not null default now(),
  unique (restaurant_id, id),
  foreign key (restaurant_id, order_id)
    references orders (restaurant_id, id) on delete restrict,
  foreign key (restaurant_id, product_id)
    references products (restaurant_id, id) on delete restrict,
  check (line_total = (unit_price + options_unit_total) * quantity)
);
create index order_items_order_idx on order_items (restaurant_id, order_id);

create table order_item_options (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references restaurants (id) on delete restrict,
  order_item_id uuid not null,
  group_name text not null check (char_length(group_name) between 1 and 120),
  option_name text not null check (char_length(option_name) between 1 and 120),
  price_delta numeric(12,3) not null default 0 check (price_delta >= 0),
  foreign key (restaurant_id, order_item_id)
    references order_items (restaurant_id, id) on delete restrict
);
create index order_item_options_item_idx on order_item_options (restaurant_id, order_item_id);

create table order_events (
  id bigint generated always as identity primary key,
  restaurant_id uuid not null references restaurants (id) on delete restrict,
  order_id uuid not null,
  event_type text not null check (event_type in (
    'created', 'accepted', 'rejected', 'preparing', 'ready', 'completed',
    'cancelled', 'payment_recorded', 'payment_voided')),
  from_status text,
  to_status text,
  actor_user_id uuid references users (id) on delete restrict,
  note text check (char_length(note) <= 500),
  created_at timestamptz not null default now(),
  foreign key (restaurant_id, order_id)
    references orders (restaurant_id, id) on delete restrict
);
create index order_events_order_idx on order_events (restaurant_id, order_id, id);

create function forbid_change() returns trigger
language plpgsql as $$
begin
  raise exception 'order_events is append-only' using errcode = '55000';
end $$;

create trigger order_events_append_only before update or delete on order_events
  for each row execute function forbid_change();

create table idempotency_keys (
  restaurant_id uuid not null references restaurants (id) on delete restrict,
  key text not null check (char_length(key) between 8 and 128),
  request_hash text not null,
  order_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (restaurant_id, key),
  foreign key (restaurant_id, order_id)
    references orders (restaurant_id, id) on delete restrict
);

create trigger orders_updated_at before update on orders
  for each row execute function set_updated_at();

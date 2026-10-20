create table categories (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references restaurants (id) on delete restrict,
  slug text not null
    check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 1 and 80),
  name text not null check (char_length(name) between 1 and 120),
  position integer not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (restaurant_id, id),
  unique (restaurant_id, slug)
);

create table products (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references restaurants (id) on delete restrict,
  category_id uuid not null,
  slug text not null
    check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 1 and 80),
  name text not null check (char_length(name) between 1 and 120),
  description text check (char_length(description) <= 1000),
  price numeric(12,3) not null check (price >= 0),
  image_url text,
  available boolean not null default true,
  position integer not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (restaurant_id, id),
  unique (restaurant_id, slug),
  foreign key (restaurant_id, category_id)
    references categories (restaurant_id, id) on delete restrict
);
create index products_category_idx on products (restaurant_id, category_id);

create table product_option_groups (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references restaurants (id) on delete restrict,
  product_id uuid not null,
  name text not null check (char_length(name) between 1 and 120),
  min_select integer not null default 0 check (min_select >= 0),
  max_select integer not null default 1 check (max_select >= 1),
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (max_select >= min_select),
  unique (restaurant_id, id),
  foreign key (restaurant_id, product_id)
    references products (restaurant_id, id) on delete restrict
);
create index option_groups_product_idx on product_option_groups (restaurant_id, product_id);

create table product_options (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references restaurants (id) on delete restrict,
  group_id uuid not null,
  name text not null check (char_length(name) between 1 and 120),
  price_delta numeric(12,3) not null default 0 check (price_delta >= 0),
  available boolean not null default true,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (restaurant_id, id),
  foreign key (restaurant_id, group_id)
    references product_option_groups (restaurant_id, id) on delete restrict
);
create index product_options_group_idx on product_options (restaurant_id, group_id);

create table tables (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references restaurants (id) on delete restrict,
  label text not null check (char_length(label) between 1 and 40),
  token text not null unique check (char_length(token) >= 32),
  token_rotated_at timestamptz,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (restaurant_id, id)
);
create unique index tables_active_label_key on tables (restaurant_id, label)
  where archived_at is null;

create trigger categories_updated_at before update on categories
  for each row execute function set_updated_at();
create trigger products_updated_at before update on products
  for each row execute function set_updated_at();
create trigger product_option_groups_updated_at before update on product_option_groups
  for each row execute function set_updated_at();
create trigger product_options_updated_at before update on product_options
  for each row execute function set_updated_at();
create trigger tables_updated_at before update on tables
  for each row execute function set_updated_at();

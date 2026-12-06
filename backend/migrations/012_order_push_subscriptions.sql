create table order_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  endpoint text not null,
  endpoint_hash char(64) not null,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now(),
  unique (order_id, endpoint_hash)
);

create index order_push_subscriptions_order_idx
  on order_push_subscriptions (order_id);

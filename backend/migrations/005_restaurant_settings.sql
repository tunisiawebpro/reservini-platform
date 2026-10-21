create table restaurant_settings (
  restaurant_id uuid primary key references restaurants (id) on delete cascade,
  currency char(3) not null default 'TND' check (currency ~ '^[A-Z]{3}$'),
  timezone text not null default 'Africa/Tunis',
  locale text not null default 'fr' check (locale in ('fr', 'ar', 'en')),
  dine_in_enabled boolean not null default true,
  takeaway_enabled boolean not null default true,
  accepting_orders boolean not null default true,
  service_charge_rate numeric(6,4) not null default 0
    check (service_charge_rate >= 0 and service_charge_rate <= 1),
  tax_rate numeric(6,4) not null default 0
    check (tax_rate >= 0 and tax_rate <= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger restaurant_settings_updated_at before update on restaurant_settings
  for each row execute function set_updated_at();

create function create_default_settings() returns trigger
language plpgsql as $$
begin
  insert into restaurant_settings (restaurant_id) values (new.id) on conflict do nothing;
  return new;
end $$;

create trigger restaurants_default_settings after insert on restaurants
  for each row execute function create_default_settings();

insert into restaurant_settings (restaurant_id)
  select id from restaurants on conflict do nothing;

alter table order_items
  add column position integer not null default 0 check (position >= 0);

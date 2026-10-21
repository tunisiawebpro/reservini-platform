-- Invitations to join a restaurant team. A user may only register through a
-- valid invitation, which keeps the platform closed to invited staff.
create table team_invitations (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references restaurants (id) on delete cascade,
  email text not null check (email = lower(email) and char_length(email) <= 254),
  role text not null check (role in ('owner', 'manager', 'staff', 'kitchen')),
  token text not null unique check (char_length(token) >= 32),
  invited_by_user_id uuid not null references users (id) on delete restrict,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  revoked_at timestamptz,
  check (expires_at > created_at)
);
create index team_invitations_restaurant_idx on team_invitations (restaurant_id, created_at desc);
-- At most one open invitation per address and restaurant.
create unique index team_invitations_open_key
  on team_invitations (restaurant_id, email)
  where accepted_at is null and revoked_at is null;

-- Venue type (restaurant, cafe, ...) and public branding. Everything is
-- optional so existing venues keep working unchanged.
alter table restaurants
  add column business_type text not null default 'restaurant'
    check (business_type in ('restaurant', 'cafe', 'lounge', 'snack', 'bakery', 'other'));

alter table restaurant_settings
  add column tagline text check (char_length(tagline) <= 140),
  add column logo_url text check (logo_url ~ '^https://' and char_length(logo_url) <= 500),
  add column cover_url text check (cover_url ~ '^https://' and char_length(cover_url) <= 500),
  add column review_url text check (review_url ~ '^https://' and char_length(review_url) <= 500),
  add column brand_color text check (brand_color ~ '^#[0-9a-fA-F]{6}$'),
  add column phone text check (char_length(phone) <= 30),
  add column address text check (char_length(address) <= 200);

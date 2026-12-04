alter table restaurant_settings
  add column theme text not null default 'classic'
    check (theme in ('classic', 'sage', 'ocean', 'berry'));

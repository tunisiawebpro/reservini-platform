alter table restaurant_settings
  drop constraint restaurant_settings_logo_url_check,
  add constraint restaurant_settings_logo_url_check
    check (
      logo_url is null or
      (
        char_length(logo_url) <= 500 and
        (
          logo_url ~ '^https://' or
          logo_url ~ '^/uploads/[a-f0-9]{32}\.(jpg|png|webp)$'
        )
      )
    );

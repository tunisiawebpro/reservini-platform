create or replace function forbid_change() returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE'
     and current_setting('reservini.allow_order_event_delete', true) = 'on' then
    return old;
  end if;
  raise exception 'order_events is append-only' using errcode = '55000';
end $$;

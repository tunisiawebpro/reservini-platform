-- The original check required paid_at and paid_by_user_id for every payment
-- status other than "unpaid". That made it impossible to void a payment,
-- because a voided payment has no payer and no payment date any more.
-- Only a "paid" order must carry the payment proof.

do $$
declare c record;
begin
  for c in
    select conname
      from pg_constraint
     where conrelid = 'orders'::regclass
       and contype = 'c'
       and pg_get_constraintdef(oid) like '%paid_at%'
  loop
    execute format('alter table orders drop constraint %I', c.conname);
  end loop;
end $$;

alter table orders
  add constraint orders_payment_recorded_check
  check (payment_status <> 'paid' or (paid_at is not null and paid_by_user_id is not null));

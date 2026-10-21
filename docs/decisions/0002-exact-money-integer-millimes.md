# 0002 - Money is stored and computed as integer millimes

Date: 2026-10-21

## Status

Accepted

## Context

Order totals combine a unit price, per-option price deltas, a quantity, a
service charge rate and a tax rate. Currency amounts are 3 decimal places.
Doing this in JavaScript floating point produces drift: `0.1 + 0.2` is not
`0.3`, and a customer must never be charged a cent that the server cannot
reproduce.

## Decision

1. **All arithmetic happens in integer millimes** (`BigInt`), never in
   floating point. `src/modules/orders/pricing.js` converts a decimal string
   such as `"4.500"` into `4500n`.

2. **The database stores exact decimals** (`numeric(12,3)`), never `float`.
   Postgres `numeric` is exact, so the stored value is what was computed.

3. **Amounts travel over the API as strings** (`"12.500"`), never as JSON
   numbers. A JSON number would re-introduce binary floating point on the
   client. The test suite asserts that a price stays an exact string.

4. **Rates are basis points** (`numeric(6,4)` stored, converted to an integer
   count of `1/10000` for the calculation). A rate of `0.07` is `700n`.

5. **Rounding is half up to the nearest millime** and happens exactly once,
   at the point where a rounded value is produced. The tax is applied to
   `subtotal + service_charge`, which matches the displayed breakdown.

6. **Prices are snapshotted onto the order.** `order_items` stores
   `product_name`, `unit_price` and `line_total` as they were at the time of
   the order. A later menu price change never rewrites history.

7. **The server is the only source of truth for prices.** The client may send
   quantities and product ids; it never sends a price. `createOrder` re-reads
   every price from the database and recomputes the total.

## Consequences

- Amounts are compared as strings in tests, which is slightly more verbose
  but avoids a whole class of rounding bugs.
- `toMillimes` throws on malformed input rather than returning `NaN`, so a
  bad price fails loudly at the boundary.

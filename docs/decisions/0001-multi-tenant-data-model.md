# 0001 - Multi-tenant data model

Date: 2026-10-21

## Status

Accepted

## Context

The platform serves many restaurants from one deployment. Each restaurant has its
own staff team, menu, tables and orders. A single mistake in a query could let
one restaurant read or modify another restaurant's data.

## Decision

1. **Every tenant-owned table carries `restaurant_id`.** There is no global
   `id` lookup path; the tenant is always part of the query.

2. **Composite foreign keys.** Child rows reference their parent with
   `(restaurant_id, id)` so the database itself rejects a row that points
   outside the tenant. For example `order_items` references
   `orders (restaurant_id, id)`, not just `orders (id)`. A product id from
   another restaurant can therefore never be attached to an order, even if the
   application layer has a bug.

3. **The tenant comes from the URL, never from the body.** The slug in
   `/:slug/...` is resolved against the authenticated user's active
   membership (`requireRole` in `src/middleware/tenant.js`). A `restaurantId`
   supplied in a request body is ignored.

4. **Cross-tenant access answers 404, not 403.** A member of restaurant B
   asking for restaurant A gets exactly the same response as asking for a
   restaurant that does not exist. This prevents an attacker from enumerating
   which slugs are real. The error bodies are byte-identical, which the test
   suite asserts explicitly.

5. **The tenant is a row lock discipline, not just a filter.** Order
   transitions run inside a transaction and lock the order row with
   `SELECT ... FOR UPDATE`, so two staff members cannot move the same order at
   the same time.

## Consequences

- Writes carry an extra column and reads carry an extra predicate. This is
  the cost of making isolation enforceable at the database level.
- Tests assert tenant isolation on every route family, not just once.
- Platform administrators have **no** implicit cross-tenant access. Support
  work goes through a membership row, which keeps the audit trail honest.

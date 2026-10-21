# 0004 - Sessions are server-side, opaque and stored as a hash

Date: 2026-10-21

## Status

Accepted

## Context

The staff and admin areas are multi-user, browser based and served from a
different origin during development. A stateless signed token (JWT) would be
hard to revoke: a dismissed staff member would keep a valid token until it
expired.

## Decision

1. **The session is an opaque random token** of 32 bytes, delivered in an
   `HttpOnly`, `SameSite=Lax` cookie named `sid`. `Secure` is set when
   `NODE_ENV=production`.

2. **Only the SHA-256 hash of the token is stored** in the `sessions` table.
   A database leak therefore does not hand out usable sessions. The test
   suite asserts the raw token never appears in the database.

3. **The session is looked up on every request** by `loadSession`, and it
   expires after `SESSION_TTL_HOURS`. An expired row is treated as no
   session at all.

4. **State-changing requests are checked against the `Origin` header**
   (`checkOrigin`). A request with a foreign `Origin` is refused with `403`.
   This is the CSRF defence that works without requiring a CSRF token,
   because the browser always sends `Origin` on such a request.

5. **The session grants nothing on its own.** Every tenant route additionally
   requires an active `restaurant_members` row. Deactivating a membership
   revokes access immediately, without waiting for the session to expire.

6. **A wrong password and an unknown email produce the same `401`**, and
   password verification runs against a dummy hash when the user does not
   exist, so the response time does not reveal whether an account exists.

7. **Login is rate limited** per IP (`express-rate-limit`).

## Consequences

- Every authenticated request costs one extra database lookup. That is the
  price of being able to revoke access immediately.
- Sessions are not shared between devices: logging in on a phone creates a
  separate session.

# 0003 - Order lifecycle is a state machine with explicit role permissions

Date: 2026-10-21

## Status

Accepted

## Context

An order moves through several states and different team members are allowed
to do different things with it. The kitchen should be able to move an order
forward but must not be able to reject a customer order or cancel it. If the
rules live in route handlers, they drift apart and become impossible to
test in isolation.

## Decision

1. **The lifecycle is declared in one place.** `src/modules/orders/order-status.js`
   holds the status list, the allowed transitions, the staff verbs, the
   terminal statuses and the role matrix. It is a pure module with no
   database access, so it can be unit tested on its own.

2. **The lifecycle is:**

   ```
   pending --accept--> accepted --prepare--> preparing --ready--> ready --complete--> completed
      |                    |                      |
      +--reject--> rejected+--cancel--> cancelled<--cancel--+
   ```

   `completed`, `rejected` and `cancelled` are terminal.

3. **Cancelling is only allowed while the order is still being worked on**
   (`pending`, `accepted`, `preparing`). A ready or completed order cannot
   be cancelled; that is a different operation (a refund), not a cancel.

4. **Every verb has an explicit role list.** Kitchen may `accept`, `prepare`
   and `ready`. Staff may additionally `reject` and `complete`. Only an owner
   or manager may `cancel`. A role that is not listed for a verb gets `403`.

5. **A transition runs in a transaction that locks the order row**
   (`SELECT ... FOR UPDATE`). The current status is re-read inside the
   transaction, so two concurrent staff members cannot both move the same
   order. The second one gets `409 invalid_transition`.

6. **Every transition writes an append-only `order_events` row.** The table
   has a trigger that forbids `UPDATE` and `DELETE`, so the audit trail
   cannot be rewritten.

7. **The event log is the source of truth for what happened**, including the
   actor (`actor_user_id`) and an optional note.

## Consequences

- Adding a status or a verb means editing one file. The route handler and the
  service layer both read from it, so they cannot disagree.
- A unit test asserts that the transition matrix and the action table agree
  with each other, which catches a verb that maps to a status the matrix
  does not allow.

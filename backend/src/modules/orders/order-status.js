// Order lifecycle state machine.
//
//   pending ──accept──> accepted ──prepare──> preparing ──ready──> ready ──complete──> completed
//      │                   │                      │
//      └──reject──> rejected└──cancel──> cancelled<──cancel──┘
//
// rejected, cancelled and completed are terminal. Cancelling is only allowed
// while the order is still being worked on.

export const ORDER_STATUSES = Object.freeze([
  'pending',
  'accepted',
  'preparing',
  'ready',
  'completed',
  'rejected',
  'cancelled',
]);

export const TERMINAL_STATUSES = Object.freeze(['completed', 'rejected', 'cancelled']);

// Allowed target statuses per current status.
export const TRANSITIONS = Object.freeze({
  pending: Object.freeze(['accepted', 'rejected', 'cancelled']),
  accepted: Object.freeze(['preparing', 'cancelled']),
  preparing: Object.freeze(['ready', 'cancelled']),
  ready: Object.freeze(['completed']),
  completed: Object.freeze([]),
  rejected: Object.freeze([]),
  cancelled: Object.freeze([]),
});

// The staff-facing verbs. Each verb maps to exactly one (from -> to) pair.
export const ACTIONS = Object.freeze({
  accept: Object.freeze({ from: 'pending', to: 'accepted', event: 'accepted' }),
  reject: Object.freeze({ from: 'pending', to: 'rejected', event: 'rejected' }),
  cancel: Object.freeze({
    from: ['pending', 'accepted', 'preparing'],
    to: 'cancelled',
    event: 'cancelled',
  }),
  prepare: Object.freeze({ from: 'accepted', to: 'preparing', event: 'preparing' }),
  ready: Object.freeze({ from: 'preparing', to: 'ready', event: 'ready' }),
  complete: Object.freeze({ from: 'ready', to: 'completed', event: 'completed' }),
});

// Who may run which verb. Kitchen can only move an order forward.
export const ACTION_ROLES = Object.freeze({
  accept: Object.freeze(['owner', 'manager', 'staff', 'kitchen']),
  reject: Object.freeze(['owner', 'manager', 'staff']),
  cancel: Object.freeze(['owner', 'manager']),
  prepare: Object.freeze(['owner', 'manager', 'staff', 'kitchen']),
  ready: Object.freeze(['owner', 'manager', 'staff', 'kitchen']),
  complete: Object.freeze(['owner', 'manager', 'staff']),
});

export const PAYMENT_METHODS = Object.freeze(['cash', 'card', 'other']);

export const isAction = (name) => typeof name === 'string' && Object.hasOwn(ACTIONS, name);

export function rolesForAction(name) {
  return ACTION_ROLES[name] ?? [];
}

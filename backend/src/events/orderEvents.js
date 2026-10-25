// In-memory event bus for real-time order updates.
// In production (multiple workers), this should be backed by Redis or PostgreSQL LISTEN/NOTIFY.
import { EventEmitter } from 'node:events';

export const orderEvents = new EventEmitter();

// Max listeners for a busy restaurant stream.
orderEvents.setMaxListeners(100);

// Event shape:
// { type: 'order_created' | 'order_updated', restaurantId, order, timestamp }

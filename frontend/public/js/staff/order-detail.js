import { api } from '/js/core/api.js';
import { statusBadge, formatMoney, formatDate, escapeHtml, showToast } from '/js/core/ui.js';

const params = new URLSearchParams(location.search);
const slug = params.get('slug') || '';
const orderId = params.get('id') || '';

const container = document.getElementById('orderContainer');
const error = document.getElementById('error');

const ACTION_LABELS = {
  accept: 'Accept',
  reject: 'Reject',
  prepare: 'Prepare',
  ready: 'Ready',
  complete: 'Complete',
  cancel: 'Cancel',
};

const ACTION_CLASSES = {
  accept: 'kitchen',
  reject: 'owner-manager',
  prepare: 'kitchen',
  ready: 'kitchen',
  complete: 'owner-manager',
  cancel: 'danger',
};

async function loadOrder() {
  try {
    const data = await api.get(`/restaurants/${encodeURIComponent(slug)}/orders/${orderId}`);
    const o = data.order;
    if (!o) {
      container.innerHTML = '<div class="empty-state">Order not found.</div>';
      return;
    }

    const isTerminal = ['completed', 'rejected', 'cancelled'].includes(o.status);
    const canPay = o.payment_status === 'unpaid' && !isTerminal;
    const canVoid = o.payment_status === 'paid';
    const availableActions = getAvailableActions(o.status);

    container.innerHTML = buildOrderHtml(o, isTerminal, canPay, canVoid, availableActions);

    wireActions(availableActions);
function buildOrderHtml(o, isTerminal, canPay, canVoid, availableActions) {
  return `
    <div class="order-header">
      <div>
        <h1 class="page-title">Order #${o.order_number}</h1>
        <div class="order-meta">
          Status: ${statusBadge(o.status)} &nbsp;•&nbsp;
          Payment: <span class="badge badge-${o.payment_status}">${o.payment_status}</span> &nbsp;•&nbsp;
          ${o.table_label || '—'} · ${o.order_type || '—'} &nbsp;•&nbsp;
          ${formatDate(o.created_at)}
        </div>
      </div>
      <div class="order-meta" style="text-align:right;">
        <div style="font-size:1.25rem; font-weight:700;">${formatMoney(o.total)}</div>
        <div style="font-size:0.9rem; color:#6b7280;">Subtotal ${formatMoney(o.subtotal)} · Tax ${formatMoney(o.tax_total)}</div>
      </div>
    </div>

    <div class="actions-group" id="actionsGroup">
      ${availableActions.map((a) => `
        <button class="action-btn ${ACTION_CLASSES[a] || ''}" data-action="${a}">
          ${ACTION_LABELS[a]}
        </button>
      `).join('')}
      ${canPay ? `
        <button class="action-btn owner-manager" id="payBtn">Record payment</button>
      ` : ''}
      ${canVoid ? `
        <button class="action-btn danger" id="voidBtn">Void payment</button>
      ` : ''}
    </div>

    <div class="card">
      <div class="card-title">Items</div>
      ${buildItemsHtml(o.items)}
    </div>
function buildItemsHtml(items) {
  if (!items || !items.length) return '<div class="empty-state">No items.</div>';
  return `
    <table>
      <thead>
        <tr>
          <th>Item</th>
          <th style="text-align:right;">Qty</th>
          <th style="text-align:right;">Unit</th>
          <th style="text-align:right;">Total</th>
          <th>Options</th>
          <th>Notes</th>
        </tr>
      </thead>
      <tbody>
        ${items.map((i) => `
          <tr>
            <td class="item-name">${escapeHtml(i.name)}</td>
            <td class="item-qty" style="text-align:right;">${i.quantity}</td>
            <td class="item-price" style="text-align:right;">${formatMoney(i.unitPrice)}</td>
            <td class="item-price" style="text-align:right;">${formatMoney(i.lineTotal)}</td>
            <td>${i.options && i.options.length ? i.options.map((o) => `${escapeHtml(o.group)}: ${escapeHtml(o.name)} (+${formatMoney(o.priceDelta)})`).join('<br>') : '—'}</td>
            <td>${escapeHtml(i.notes) || '—'}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
}

function buildEventsHtml(events) {
  if (!events || !events.length) return '<div class="empty-state">No events.</div>';
  return `
    <div style="font-size:0.875rem;">
      ${events.map((e) => `
        <div class="event">
          <span class="event-type">${escapeHtml(e.type)}</span>
          ${e.from_status ? ` → <strong>${escapeHtml(e.to_status)}</strong>` : ''}
          <span style="color:#6b7280; font-size:0.8rem;"> · ${formatDate(e.created_at)}</span>
          ${e.note ? `<br><span style="color:#4b5563;">${escapeHtml(e.note)}</span>` : ''}
        </div>
      `).join('')}
    </div>
  `;
}

function buildPaymentFormHtml(total) {
  return `
    <form id="paymentForm" style="display:flex; gap:0.5rem; flex-wrap:wrap; align-items:end;">
      <select id="paymentMethod" style="padding:0.5rem; border:1px solid #d1d5db; border-radius:0.375rem;">
        <option value="cash">Cash</option>
        <option value="card">Card</option>
        <option value="other">Other</option>
      </select>
      <input type="number" id="paymentAmount" step="0.01" min="0" placeholder="Amount" style="padding:0.5rem; border:1px solid #d1d5db; border-radius:0.375rem;" value="${formatMoney(total)}">
      <input type="text" id="paymentNote" placeholder="Note (optional)" style="padding:0.5rem; border:1px solid #d1d5db; border-radius:0.375rem;">
      <button type="submit" class="btn btn-primary btn-small">Record</button>
    </form>
  `;
}

function buildVoidFormHtml() {
  return `
    <form id="voidForm" style="margin-top:1rem; display:flex; gap:0.5rem; flex-wrap:wrap; align-items:end;">
      <input type="text" id="voidNote" placeholder="Reason (optional)" style="padding:0.5rem; border:1px solid #d1d5db; border-radius:0.375rem;">
      <button type="submit" class="btn btn-danger btn-small">Void payment</button>
    </form>
  `;
}

function wireActions(availableActions) {
  availableActions.forEach((a) => {
    document.querySelector(`button[data-action="${a}"]`).addEventListener('click', () => transition(a));
  });
}

async function transition(action) {
  const note = prompt(`Add a note for "${ACTION_LABELS[action]}" (optional):`);
  if (note === null) return;
  try {
    await api.post(`/restaurants/${encodeURIComponent(slug)}/orders/${orderId}/${action}`, { note });
    showToast(`Order ${ACTION_LABELS[action].toLowerCase()}`, 'success');
    loadOrder();
  } catch (err) {
    showToast(err.message || `Failed to ${action} order`, 'error');
  }
}

function wirePaymentForm() {
  document.getElementById('paymentForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const amount = document.getElementById('paymentAmount').value;
    const method = document.getElementById('paymentMethod').value;
    const note = document.getElementById('paymentNote').value || null;
    try {
      await api.post(`/restaurants/${encodeURIComponent(slug)}/orders/${orderId}/payment`, {
        method,
        amount: Number(amount),
        note,
      });
      showToast('Payment recorded', 'success');
      loadOrder();
    } catch (err) {
      showToast(err.message || 'Failed to record payment', 'error');
    }
  });
}

function wireVoidForm() {
  document.getElementById('voidForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const note = document.getElementById('voidNote').value || null;
    try {
      await api.post(`/restaurants/${encodeURIComponent(slug)}/orders/${orderId}/payment/void`, { note });
      showToast('Payment voided', 'success');
      loadOrder();
    } catch (err) {
      showToast(err.message || 'Failed to void payment', 'error');
    }
  });
}

function getAvailableActions(status) {
  const map = {
    pending: ['accept', 'reject', 'cancel'],
    accepted: ['prepare', 'cancel'],
    preparing: ['ready', 'cancel'],
    ready: ['complete'],
    completed: [],
    rejected: [],
    cancelled: [],
  };
  return map[status] || [];
}

document.getElementById('logoutBtn').addEventListener('click', async (e) => {
  e.preventDefault();
  await api.post('/auth/logout');
  window.location.href = '/login.html';
});

loadOrder();


    <div class="card">
      <div class="card-title">Timeline</div>
      ${buildEventsHtml(o.events)}
    </div>

    <div class="card" style="display:${canPay || canVoid ? 'block' : 'none'}" id="paymentCard">
      <div class="card-title">Payment</div>
      ${canPay ? buildPaymentFormHtml(o.total) : ''}
      ${canVoid ? buildVoidFormHtml() : ''}
    </div>
  `;
}

    if (canPay) wirePaymentForm();
    if (canVoid) wireVoidForm();
  } catch (err) {
    error.textContent = err.message || 'Failed to load order.';
    error.style.display = 'block';
    showToast(err.message || 'Failed to load order', 'error');
  }
}

import { api } from '/js/core/api.js';
import { statusBadge, formatMoney, formatDate, showToast } from '/js/core/ui.js';

const params = new URLSearchParams(location.search);
const slug = params.get('slug') || '';
document.getElementById('restaurantSlug').textContent = slug;

const statusFilter = document.getElementById('statusFilter');
const paymentFilter = document.getElementById('paymentFilter');
const limitInput = document.getElementById('limitInput');
const body = document.getElementById('ordersBody');
const pagination = document.getElementById('pagination');
const error = document.getElementById('error');
const empty = document.getElementById('empty');

let offset = 0;
let limit = 25;

async function loadOrders() {
  const qs = new URLSearchParams();
  if (statusFilter.value) qs.set('status', statusFilter.value);
  if (paymentFilter.value) qs.set('paymentStatus', paymentFilter.value);
  qs.set('limit', limitInput.value || 25);
  qs.set('offset', offset);

  try {
    const data = await api.get(`/restaurants/${encodeURIComponent(slug)}/orders?${qs}`);
    const orders = data.orders || [];
    const total = data.total ?? orders.length;
    ordersRendered = orders.length;

    if (!orders.length) {
      body.innerHTML = '';
      empty.style.display = 'block';
      pagination.innerHTML = '';
      return;
    }
    empty.style.display = 'none';

    body.innerHTML = orders.map((o) => `
      <tr>
        <td><strong>#${o.order_number}</strong></td>
        <td>${statusBadge(o.status)}</td>
        <td>
          <span class="badge badge-${o.payment_status}">${o.payment_status}</span>
          ${o.payment_method ? ` · ${o.payment_method}` : ''}
        </td>
        <td>${o.table_label || '—'} · ${o.order_type || '—'}</td>
        <td>${o.customer_name || '—'}</td>
        <td class="item-price">${formatMoney(o.total)}</td>
        <td>${formatDate(o.created_at)}</td>
        <td style="text-align:right;">
          <a href="/order-detail.html?slug=${encodeURIComponent(slug)}&id=${o.id}" class="btn btn-small btn-primary">View</a>
        </td>
      </tr>
    `).join('');

    renderPagination(total);
  } catch (err) {
    error.textContent = err.message || 'Failed to load orders.';
    error.style.display = 'block';
    showToast(err.message || 'Failed to load orders', 'error');
  }
}

function renderPagination(total) {
  const pages = Math.ceil(total / limit);
  const start = offset + 1;
  const end = Math.min(offset + ordersRendered, total);
  let html = `<span style="font-size:0.9rem; color:#6b7280;">Showing ${start}–${end} of ${total}</span>`;
  if (offset > 0) {
    html += `<button class="btn btn-small btn-secondary" data-call="prevPage">Prev</button>`;
  }
  if (offset + limit < total) {
    html += `<button class="btn btn-small btn-secondary" data-call="nextPage">Next</button>`;
  }
  pagination.innerHTML = html;
}

let ordersRendered = 0;

window.prevPage = () => { offset = Math.max(0, offset - limit); loadOrders(); };
window.nextPage = () => { offset += limit; loadOrders(); };

statusFilter.addEventListener('change', () => { offset = 0; loadOrders(); });
paymentFilter.addEventListener('change', () => { offset = 0; loadOrders(); });
limitInput.addEventListener('change', () => { offset = 0; limit = Number(limitInput.value) || 25; loadOrders(); });

// ---------- Real-time SSE stream ----------
const realtimeIndicator = document.getElementById('realtimeIndicator');
let eventSource = null;

function connectStream() {
  if (eventSource) return;
  eventSource = new EventSource(`/api/v1/restaurants/${encodeURIComponent(slug)}/orders/stream`);
  eventSource.onopen = () => {
    realtimeIndicator.style.display = 'block';
    showToast('Live updates connected', 'success');
  };
  eventSource.onmessage = (ev) => {
    try {
      const data = JSON.parse(ev.data);
      if (data.type === 'order_created') {
        showToast('New order received!', 'success');
        offset = 0;
        loadOrders();
      } else if (data.type === 'order_updated') {
        // Refresh to reflect status changes
        loadOrders();
      }
    } catch {
      // Ignore malformed events
    }
  };
  eventSource.onerror = () => {
    eventSource.close();
    eventSource = null;
    realtimeIndicator.style.display = 'none';
    // Retry after 5 seconds
    setTimeout(connectStream, 5000);
  };
}

connectStream();

loadOrders();
  

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-call]');
  if (el) window[el.dataset.call](el.dataset.arg);
});

// Customer order tracking page.
import { api } from '/js/core/api.js';
import { statusBadge, formatMoney, formatDate, escapeHtml, showToast } from '/js/core/ui.js';

const params = new URLSearchParams(location.search);
const token = params.get('token') || '';

const trackContainer = document.getElementById('trackContainer');

const STATUS_STEPS = ['pending', 'accepted', 'preparing', 'ready', 'completed'];

async function loadOrder() {
  if (!token) {
    trackContainer.innerHTML = '<div class="empty-state">No order token provided.</div>';
    return;
  }

  try {
    const data = await api.get(`/public/orders/${encodeURIComponent(token)}`);
    const o = data.order;
    if (!o) {
      trackContainer.innerHTML = '<div class="empty-state">Order not found.</div>';
      return;
    }

    const currentIndex = STATUS_STEPS.indexOf(o.status);
    const progressPct = currentIndex >= 0 ? ((currentIndex) / (STATUS_STEPS.length - 1)) * 100 : 0;

    trackContainer.innerHTML = `
      <div style="text-align:center; margin-bottom:2rem;">
        <div class="badge badge-${o.status}" style="font-size:1.1rem; padding:0.5rem 1rem;">Order #${o.order_number}</div>
        <div style="font-size:1.5rem; font-weight:700; margin-top:0.5rem;">${escapeHtml(o.restaurant_name || 'Restaurant')}</div>
        <div style="font-size:0.9rem; color:#6b7280;">${o.order_type === 'dine_in' ? 'Dine In · ' + (o.table_label || 'Table') : 'Takeaway'}</div>
      </div>

      <div class="card">
        <div class="card-title">Order Progress</div>
        <div style="position:relative; height:40px; display:flex; align-items:center;">
          <div style="position:absolute; top:20px; left:0; right:0; height:4px; background:#e5e7eb; border-radius:2px;">
            <div style="height:100%; background:#2563eb; width:${progressPct}%; border-radius:2px; transition:width 0.5s;"></div>
          </div>
          <div style="display:flex; justify-content:space-between; width:100%; position:relative; z-index:1;">
            ${STATUS_STEPS.map((s, i) => `
              <div style="text-align:center; flex:1;">
                <div style="width:24px; height:24px; border-radius:50%; border:2px solid ${i <= currentIndex ? '#2563eb' : '#d1d5db'}; background:${i <= currentIndex ? '#2563eb' : '#fff'}; margin:0 auto 0.5rem; display:flex; align-items:center; justify-content:center; font-size:0.75rem; color:#fff; font-weight:700;">
                  ${i + 1}
                </div>
                <div style="font-size:0.75rem; font-weight:600; color:${i <= currentIndex ? '#111827' : '#9ca3af';}">${s.replace(/_/g, ' ')}</div>
              </div>
            `).join('')}
          </div>
        </div>
      </div>

      <div class="card" style="margin-top:1rem;">
        <div class="card-title">Order Details</div>
        <div style="display:flex; justify-content:space-between; gap:1rem;">
          <div style="flex:1;">
            <div style="font-size:0.875rem; color:#6b7280;">Status</div>
            <div style="font-weight:600;">${statusBadge(o.status)}</div>
          </div>
          <div style="flex:1;">
            <div style="font-size:0.875rem; color:#6b7280;">Payment</div>
            <div style="font-weight:600;"><span class="badge badge-${o.payment_status}">${o.payment_status}</span></div>
          </div>
          <div style="flex:1;">
            <div style="font-size:0.875rem; color:#6b7280;">Total</div>
            <div style="font-weight:600; font-variant-numeric: tabular-nums;">${formatMoney(o.total)}</div>
          </div>
        </div>
        <div style="margin-top:1rem; font-size:0.875rem; color:#6b7280;">
          Placed: ${formatDate(o.created_at)}
        </div>
      </div>

      <div class="card" style="margin-top:1rem;">
        <div class="card-title">Items</div>
        ${buildItemsHtml(o.items)}
      </div>
    `;
  } catch (err) {
    trackContainer.innerHTML = '<div class="empty-state">Failed to load order.</div>';
    showToast(err.message || 'Failed to load order', 'error');
  }
}

function buildItemsHtml(items) {
  if (!items || !items.length) return '<div class="empty-state">No items.</div>';
  return `
    <table>
      <thead>
        <tr>
          <th>Item</th>
          <th style="text-align:right;">Qty</th>
          <th style="text-align:right;">Total</th>
        </tr>
      </thead>
      <tbody>
        ${items.map((i) => `
          <tr>
            <td>${escapeHtml(i.name)}</td>
            <td style="text-align:right;">${i.quantity}</td>
            <td style="text-align:right;">${formatMoney(i.lineTotal)}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
}

loadOrder();

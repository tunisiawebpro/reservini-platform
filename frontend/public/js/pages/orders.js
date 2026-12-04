import { api } from "../core/api.js";
import {
  statusBadge,
  formatMoney,
  formatDate,
  escapeHtml,
  showToast,
} from "../core/ui.js";
import { loadRestaurantTheme } from "../core/restaurantTheme.js";

const params = new URLSearchParams(location.search);
const slug = params.get("slug") || "";
loadRestaurantTheme(slug).catch((err) => {
  if (err.status !== 401)
    console.error("Could not load restaurant theme.", err);
});
document.getElementById("restaurantSlug").textContent = slug;
document.getElementById("logoutBtn").setAttribute("aria-label", "Sign out");

const statusFilter = document.getElementById("statusFilter");
const paymentFilter = document.getElementById("paymentFilter");
const limitInput = document.getElementById("limitInput");
const body = document.getElementById("ordersBody");
const pagination = document.getElementById("pagination");
const error = document.getElementById("error");
const empty = document.getElementById("empty");

let offset = 0;
let limit = 25;

async function loadOrders() {
  const qs = new URLSearchParams();
  if (statusFilter.value) qs.set("status", statusFilter.value);
  if (paymentFilter.value) qs.set("paymentStatus", paymentFilter.value);
  qs.set("limit", limitInput.value || 25);
  qs.set("offset", offset);

  try {
    const data = await api.get(
      `/restaurants/${encodeURIComponent(slug)}/orders?${qs}`,
    );
    const orders = data.orders || [];
    const total = data.counts?.total ?? data.total ?? orders.length;
    ordersRendered = orders.length;
    document.getElementById("ordersCount").textContent =
      `${orders.length} shown · ${total} total`;

    if (!orders.length) {
      body.innerHTML = "";
      empty.hidden = false;
      document.getElementById("ordersTable").hidden = true;
      pagination.innerHTML = "";
      return;
    }
    empty.hidden = true;
    document.getElementById("ordersTable").hidden = false;

    body.innerHTML = orders
      .map(
        (o) => `
      <tr>
          <td data-label="Order"><strong class="order-number">#${escapeHtml(o.orderNumber)}</strong></td>
          <td data-label="Status">${statusBadge(o.status)}</td>
        <td>
            <span class="sr-only">Payment: </span>
            <span class="badge badge-${escapeHtml(o.paymentStatus)}">${escapeHtml(o.paymentStatus)}</span>
            ${o.paymentMethod ? ` · ${escapeHtml(o.paymentMethod)}` : ""}
          </td>
          <td data-label="Table / Type">${escapeHtml(o.tableLabel || "—")} <span class="table-type-separator">·</span> ${escapeHtml(o.orderType || "—")}</td>
          <td data-label="Customer">${escapeHtml(o.customerName || "—")}</td>
          <td data-label="Total" class="item-price order-total">${formatMoney(o.total)} <span class="currency">TND</span></td>
          <td data-label="Created">${formatDate(o.createdAt)}</td>
          <td data-label="Actions" class="order-actions">
            <a href="/order-detail.html?slug=${encodeURIComponent(slug)}&id=${encodeURIComponent(o.id)}" class="btn btn-small btn-primary">View</a>
        </td>
      </tr>
    `,
      )
      .join("");

    renderPagination(total);
  } catch (err) {
    error.textContent = err.message || "Failed to load orders.";
    error.hidden = false;
    showToast(err.message || "Failed to load orders", "error");
  }
}

function renderPagination(total) {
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

window.prevPage = () => {
  offset = Math.max(0, offset - limit);
  loadOrders();
};
window.nextPage = () => {
  offset += limit;
  loadOrders();
};

statusFilter.addEventListener("change", () => {
  offset = 0;
  loadOrders();
});
paymentFilter.addEventListener("change", () => {
  offset = 0;
  loadOrders();
});
limitInput.addEventListener("change", () => {
  offset = 0;
  limit = Number(limitInput.value) || 25;
  loadOrders();
});

// ---------- Real-time SSE stream ----------
const realtimeIndicator = document.getElementById("realtimeIndicator");
let eventSource = null;

function connectStream() {
  if (eventSource) return;
  eventSource = new EventSource(
    `/api/v1/restaurants/${encodeURIComponent(slug)}/orders/stream`,
  );
  eventSource.onopen = () => {
    realtimeIndicator.classList.add("is-connected");
    realtimeIndicator.querySelector("span:last-child").textContent =
      "Live updates";
  };
  eventSource.onmessage = (ev) => {
    try {
      const data = JSON.parse(ev.data);
      if (data.type === "order_created") {
        showToast("New order received!", "success");
        offset = 0;
        loadOrders();
      } else if (data.type === "order_updated") {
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
    realtimeIndicator.classList.remove("is-connected");
    realtimeIndicator.querySelector("span:last-child").textContent =
      "Reconnecting…";
    // Retry after 5 seconds
    setTimeout(connectStream, 5000);
  };
}

connectStream();

loadOrders();

document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-call]");
  if (el) window[el.dataset.call](el.dataset.arg);
});

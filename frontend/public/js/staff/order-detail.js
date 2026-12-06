import { api } from "/js/core/api.js";
import {
  statusBadge,
  formatMoney,
  formatDate,
  escapeHtml,
  showToast,
} from "/js/core/ui.js";
import { applyRestaurantTheme } from "/js/core/restaurantTheme.js";
import { applyRestaurantBranding } from "/js/core/restaurantBranding.js";

const params = new URLSearchParams(location.search);
const slug = params.get("slug") || "";
const orderId = params.get("id") || "";
const container = document.getElementById("orderContainer");
const error = document.getElementById("error");
document.getElementById("backToOrders").href =
  `/orders.html?slug=${encodeURIComponent(slug)}`;
const ACTION_LABELS = {
  accept: "Accept",
  reject: "Reject",
  prepare: "Start preparing",
  ready: "Mark ready",
  complete: "Complete",
  cancel: "Cancel",
};
const ACTION_CLASSES = {
  accept: "kitchen",
  reject: "owner-manager",
  prepare: "kitchen",
  ready: "kitchen",
  complete: "owner-manager",
  cancel: "danger",
};
let role = "";

function getAvailableActions(status) {
  const transitions = {
    pending: ["accept", "reject", "cancel"],
    accepted: ["prepare", "cancel"],
    preparing: ["ready", "cancel"],
    ready: ["complete"],
  };
  const allowedByRole = {
    owner: ["accept", "reject", "prepare", "ready", "complete", "cancel"],
    manager: ["accept", "reject", "prepare", "ready", "complete", "cancel"],
    staff: ["accept", "reject", "prepare", "ready", "complete"],
    kitchen: ["accept", "prepare", "ready"],
  };
  const allowed = allowedByRole[role] ?? [];
  return (transitions[status] ?? []).filter((action) =>
    allowed.includes(action),
  );
}

function buildItemsHtml(items) {
  if (!items?.length) return '<div class="empty-state">No items.</div>';
  return `
    <div class="table-wrap">
      <table>
        <thead><tr><th>Item</th><th>Qty</th><th>Unit</th><th>Total</th><th>Options</th><th>Notes</th></tr></thead>
        <tbody>${items
          .map(
            (item) => `
          <tr>
            <td class="item-name">${escapeHtml(item.name)}</td>
            <td class="item-qty">${item.quantity}</td>
            <td class="item-price">${formatMoney(item.unitPrice)}</td>
            <td class="item-price">${formatMoney(item.lineTotal)}</td>
            <td>${item.options?.length ? item.options.map((option) => `${escapeHtml(option.group)}: ${escapeHtml(option.name)} (+${formatMoney(option.priceDelta)})`).join("<br>") : "—"}</td>
            <td>${escapeHtml(item.notes) || "—"}</td>
          </tr>`,
          )
          .join("")}
        </tbody>
      </table>
    </div>`;
}

function buildEventsHtml(events) {
  if (!events?.length) return '<div class="empty-state">No events.</div>';
  return `<div class="order-timeline">${events
    .map(
      (event) => `
    <div class="event">
      <span class="event-type">${escapeHtml(event.type)}</span>
      ${event.toStatus ? ` → <strong>${escapeHtml(event.toStatus)}</strong>` : ""}
      <span class="muted"> · ${formatDate(event.createdAt)}</span>
      ${event.note ? `<br><span>${escapeHtml(event.note)}</span>` : ""}
    </div>`,
    )
    .join("")}</div>`;
}

function buildPaymentFormHtml(total) {
  return `
    <form id="paymentForm" class="payment-form">
      <div class="payment-field">
        <label for="paymentMethod">Payment method</label>
        <select id="paymentMethod">
          <option value="cash">Cash</option>
          <option value="card">Card terminal</option>
          <option value="other">Other</option>
        </select>
      </div>
      <div class="payment-field">
        <label for="paymentAmount">Amount (TND)</label>
        <input type="number" id="paymentAmount" step="0.001" min="0" required value="${escapeHtml(total)}">
      </div>
      <div class="payment-field payment-note-field">
        <label for="paymentNote">Note <span>(optional)</span></label>
        <input type="text" id="paymentNote" maxlength="500">
      </div>
      <button type="submit" class="btn btn-primary">Record payment</button>
    </form>`;
}

function buildVoidFormHtml() {
  return `
    <form id="voidForm" class="payment-form">
      <div class="payment-field payment-note-field">
        <label for="voidNote">Reason <span>(optional)</span></label>
        <input type="text" id="voidNote" maxlength="500">
      </div>
      <button type="submit" class="btn btn-danger">Void payment</button>
    </form>`;
}

function buildOrderHtml(order, actions, canPay, canVoid) {
  return `
    <div class="order-detail-content">
      <section class="order-overview" aria-labelledby="orderTitle">
        <div class="order-overview-main">
          <p class="detail-eyebrow">Order details</p>
          <h1 id="orderTitle" class="page-title">Order #${escapeHtml(order.orderNumber)}</h1>
          <div class="order-badges">
            ${statusBadge(order.status)}
            <span class="badge badge-${escapeHtml(order.paymentStatus)}">${escapeHtml(order.paymentStatus)}</span>
          </div>
        </div>
        <div class="order-total-panel">
          <span>Total amount</span>
          <strong>${formatMoney(order.total)} <small>TND</small></strong>
          <span class="order-created">${formatDate(order.createdAt)}</span>
        </div>
        <dl class="order-facts">
          <div><dt>Table</dt><dd>${escapeHtml(order.tableLabel || "—")}</dd></div>
          <div><dt>Order type</dt><dd>${escapeHtml(order.orderType || "—")}</dd></div>
          <div><dt>Customer</dt><dd>${escapeHtml(order.customerName || "—")}</dd></div>
          <div><dt>Phone</dt><dd>${escapeHtml(order.customerPhone || "—")}</dd></div>
        </dl>
        ${
          order.notes
            ? `<div class="customer-note"><strong>Customer note</strong><p>${escapeHtml(order.notes)}</p></div>`
            : ""
        }
      </section>
      ${
        actions.length
          ? `<section class="order-actions-panel" aria-label="Order actions">
              <div><h2>Next step</h2><p>Update the order status as your team progresses.</p></div>
              <div class="actions-group">${actions
                .map(
                  (action) => `
      <button class="action-btn ${ACTION_CLASSES[action] || ""}" data-action="${action}">${ACTION_LABELS[action]}</button>`,
                )
                .join("")}</div>
            </section>`
          : ""
      }
      <section class="detail-card items-card">
        <div class="section-heading">
          <div><p class="detail-eyebrow">Order summary</p><h2>Items</h2></div>
          <span class="item-count">${order.items?.length ?? 0} ${order.items?.length === 1 ? "item" : "items"}</span>
        </div>
        ${buildItemsHtml(order.items)}
        <div class="total-breakdown">
          <div><span>Subtotal</span><strong>${formatMoney(order.subtotal)} TND</strong></div>
          <div><span>Service charge</span><strong>${formatMoney(order.serviceCharge)} TND</strong></div>
          <div><span>Tax</span><strong>${formatMoney(order.taxTotal)} TND</strong></div>
          <div class="grand-total"><span>Total</span><strong>${formatMoney(order.total)} TND</strong></div>
        </div>
      </section>
      ${
        canPay || canVoid || order.paymentStatus === "paid"
          ? `<section class="detail-card payment-card">
              <div class="section-heading">
                <div><p class="detail-eyebrow">Settlement</p><h2>Payment</h2></div>
                <span class="badge badge-${escapeHtml(order.paymentStatus)}">${escapeHtml(order.paymentStatus)}${order.paymentMethod ? ` · ${escapeHtml(order.paymentMethod)}` : ""}</span>
              </div>
              ${canPay ? `<p class="section-description">Record the payment received at the restaurant. Online payment is not enabled.</p>${buildPaymentFormHtml(order.total)}` : ""}
              ${canVoid ? buildVoidFormHtml() : ""}
            </section>`
          : ""
      }
      <section class="detail-card history-card">
        <div class="section-heading"><div><p class="detail-eyebrow">Activity</p><h2>Order history</h2></div></div>
        ${buildEventsHtml(order.events)}
      </section>
    </div>`;
}

async function loadOrder() {
  error.hidden = true;
  try {
    const { order } = await api.get(
      `/restaurants/${encodeURIComponent(slug)}/orders/${encodeURIComponent(orderId)}`,
    );
    if (!order) {
      container.innerHTML = '<div class="empty-state">Order not found.</div>';
      return;
    }

    const actions = getAvailableActions(order.status);
    const canPay =
      ["owner", "manager", "staff"].includes(role) &&
      order.paymentStatus === "unpaid" &&
      !["completed", "rejected", "cancelled"].includes(order.status);
    const canVoid =
      ["owner", "manager"].includes(role) && order.paymentStatus === "paid";
    container.innerHTML = buildOrderHtml(order, actions, canPay, canVoid);
    actions.forEach((action) => {
      container
        .querySelector(`[data-action="${action}"]`)
        .addEventListener("click", () => transition(action));
    });
    if (canPay) wirePaymentForm();
    if (canVoid) wireVoidForm();
  } catch (err) {
    error.textContent = err.message || "Failed to load order.";
    error.hidden = false;
    showToast(err.message || "Failed to load order", "error");
  }
}

async function transition(action) {
  const note = prompt(`Add a note for "${ACTION_LABELS[action]}" (optional):`);
  if (note === null) return;
  try {
    await api.post(
      `/restaurants/${encodeURIComponent(slug)}/orders/${encodeURIComponent(orderId)}/${action}`,
      { note },
    );
    showToast(`Order ${ACTION_LABELS[action].toLowerCase()}`, "success");
    await loadOrder();
  } catch (err) {
    showToast(err.message || `Failed to ${action} order`, "error");
  }
}

function wirePaymentForm() {
  document
    .getElementById("paymentForm")
    .addEventListener("submit", async (event) => {
      event.preventDefault();
      const amount = document.getElementById("paymentAmount").value;
      const method = document.getElementById("paymentMethod").value;
      const note = document.getElementById("paymentNote").value || null;
      try {
        await api.post(
          `/restaurants/${encodeURIComponent(slug)}/orders/${encodeURIComponent(orderId)}/payment`,
          { method, amount, note },
        );
        showToast("Payment recorded", "success");
        await loadOrder();
      } catch (err) {
        showToast(err.message || "Failed to record payment", "error");
      }
    });
}

function wireVoidForm() {
  document
    .getElementById("voidForm")
    .addEventListener("submit", async (event) => {
      event.preventDefault();
      const note = document.getElementById("voidNote").value || null;
      try {
        await api.post(
          `/restaurants/${encodeURIComponent(slug)}/orders/${encodeURIComponent(orderId)}/payment/void`,
          { note },
        );
        showToast("Payment voided", "success");
        await loadOrder();
      } catch (err) {
        showToast(err.message || "Failed to void payment", "error");
      }
    });
}

document
  .getElementById("logoutBtn")
  .addEventListener("click", async (event) => {
    event.preventDefault();
    await api.post("/auth/logout");
    window.location.href = "/login.html";
  });

async function start() {
  applyRestaurantBranding(null);
  try {
    const { restaurants } = await api.get("/restaurants");
    const restaurant = restaurants.find((entry) => entry.slug === slug);
    role = restaurant?.role ?? "";
    if (!role) {
      container.innerHTML =
        '<div class="empty-state">Restaurant not found.</div>';
      return;
    }
    applyRestaurantTheme(restaurant.theme);
    applyRestaurantBranding(restaurant);
    await loadOrder();
  } catch (err) {
    error.textContent = err.message || "Failed to load order.";
    error.hidden = false;
    showToast(err.message || "Failed to load order", "error");
  }
}

start();

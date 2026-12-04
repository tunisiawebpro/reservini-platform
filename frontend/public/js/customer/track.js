// Order tracking: show the saved order and poll until it reaches a final status.
import { initLocale, getLocale, t } from "../core/i18n.js";
import { enableRipples } from "../core/motion.js";
import { escapeHtml } from "../core/ui.js";
import { formatMoney, toMillimes } from "../core/money.js";
import { applyRestaurantTheme } from "../core/restaurantTheme.js";

const token = new URLSearchParams(location.search).get("token") || "";
const FLOW = ["pending", "accepted", "preparing", "ready", "completed"];
const FINAL = new Set(["completed", "rejected", "cancelled"]);
const BADGE = {
  pending: "pending",
  accepted: "info",
  preparing: "info",
  ready: "ok",
  completed: "ok",
  rejected: "bad",
  cancelled: "bad",
};
const track = document.getElementById("track");
const liveStatus = document.getElementById("liveStatus");
let order = null;
let timer = null;
let lastRendered = "";

const money = (value) =>
  formatMoney(toMillimes(value), order.currency, getLocale());

function renderUnavailable() {
  document.title = t("track.title");
  liveStatus.textContent = t("track.notFound");
  track.innerHTML = `<section class="tracking-error" role="alert">
    <span class="tracking-error-icon" aria-hidden="true">!</span>
    <h1>${escapeHtml(t("track.notFound"))}</h1>
  </section>`;
}

function renderConnectionFailure() {
  document.title = t("track.title");
  track.innerHTML = `<section class="tracking-error" role="status">
    <span class="tracking-error-icon" aria-hidden="true">!</span>
    <h1>${escapeHtml(t("track.connectionLost"))}</h1>
  </section>`;
}

function render() {
  if (!order) return;
  liveStatus.textContent = t("track.autoUpdate");
  liveStatus.classList.remove("is-offline");
  const theme = applyRestaurantTheme(order.restaurant.theme);
  const signature = `${order.status}:${theme}`;
  if (signature === lastRendered) return;
  lastRendered = signature;

  const status = order.status;
  const statusIndex = FLOW.indexOf(status);
  const table = order.tableLabel
    ? t("track.table").replace("{table}", escapeHtml(order.tableLabel))
    : t("track.takeaway");
  const steps =
    statusIndex < 0
      ? ""
      : `<section class="tracking-progress" aria-labelledby="progressTitle">
          <h2 id="progressTitle">${escapeHtml(t("track.progress"))}</h2>
          <ol class="tracking-steps">
            ${FLOW.map((step, index) => {
              const isDone = index < statusIndex || status === "completed";
              const isCurrent = index === statusIndex && !FINAL.has(status);
              const state = isDone ? "is-done" : isCurrent ? "is-current" : "";
              const marker = isDone ? "✓" : index + 1;
              return `<li class="tracking-step ${state}"${isCurrent ? ' aria-current="step"' : ""}>
                <span class="tracking-step-marker" aria-hidden="true">${marker}</span>
                <span class="tracking-step-label">${escapeHtml(t(`status.${step}`))}</span>
              </li>`;
            }).join("")}
          </ol>
        </section>`;
  const outcome = {
    completed: t("track.completed"),
    rejected: t("track.rejected"),
    cancelled: t("track.cancelled"),
  }[status];
  const orderItems = Array.isArray(order.items) ? order.items : [];
  const items = orderItems
    .map((item) => {
      const options = item.options
        .map((option) =>
          [option.group, option.name]
            .filter(Boolean)
            .map(escapeHtml)
            .join(" : "),
        )
        .join(" · ");
      return `<li class="tracking-item">
        <div class="tracking-item-copy">
          <strong><span>${escapeHtml(item.quantity)}</span> × ${escapeHtml(item.name)}</strong>
          ${options ? `<small>${options}</small>` : ""}
        </div>
        <strong class="tracking-item-price">${money(item.lineTotal)}</strong>
      </li>`;
    })
    .join("");
  const charges = [
    { label: t("track.subtotal"), value: order.subtotal, always: true },
    { label: t("track.serviceCharge"), value: order.serviceCharge },
    { label: t("track.tax"), value: order.taxTotal },
  ]
    .filter((charge) => charge.always || toMillimes(charge.value) > 0n)
    .map(
      (charge) => `<div class="tracking-total-row">
        <span>${escapeHtml(charge.label)}</span><span>${money(charge.value)}</span>
      </div>`,
    )
    .join("");
  const createdAt = order.createdAt
    ? new Date(order.createdAt).toLocaleString(getLocale(), {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "";
  const placedAt = createdAt
    ? t("track.placedAt").replace("{date}", escapeHtml(createdAt))
    : "";

  document.title = `${t("track.title")} — #${order.orderNumber}`;
  track.innerHTML = `<article class="tracking-card">
    <header class="tracking-order-heading">
      <div>
        <p class="tracking-eyebrow">${escapeHtml(order.restaurant.name)}</p>
        <h1>${escapeHtml(t("track.order"))} <span>#${escapeHtml(order.orderNumber)}</span></h1>
        <p class="tracking-order-meta">${table}${placedAt ? ` <span aria-hidden="true">·</span> ${placedAt}` : ""}</p>
      </div>
      <span class="tracking-badge badge-${BADGE[status] ?? "info"}">${escapeHtml(t(`status.${status}`))}</span>
    </header>
    ${outcome ? `<p class="tracking-outcome tracking-outcome-${status}" role="status">${escapeHtml(outcome)}</p>` : ""}
    ${steps}
    <section class="tracking-summary" aria-labelledby="summaryTitle">
      <h2 id="summaryTitle">${escapeHtml(t("track.summary"))}</h2>
      <ul class="tracking-items">${items}</ul>
      <div class="tracking-totals">${charges}
        <div class="tracking-total-row tracking-grand-total">
          <strong>${escapeHtml(t("cart.total"))}</strong><strong>${money(order.total)}</strong>
        </div>
      </div>
    </section>
  </article>`;
}

async function refresh() {
  try {
    const res = await fetch(
      `/api/v1/public/orders/${encodeURIComponent(token)}`,
      { cache: "no-store" },
    );
    if (!res.ok) {
      const error = new Error(`Tracking request failed (${res.status}).`);
      error.status = res.status;
      throw error;
    }
    order = (await res.json()).order;
    if (!order || !order.restaurant || !Array.isArray(order.items)) {
      throw new Error("The tracking response is incomplete.");
    }
    render();
    if (FINAL.has(order.status)) return;
  } catch (error) {
    if (!order && error.status === 404) {
      renderUnavailable();
      return;
    }
    liveStatus.textContent = t("track.connectionLost");
    liveStatus.classList.add("is-offline");
    if (!order) renderConnectionFailure();
    console.error("Could not refresh the customer order status.", error);
  }
  timer = setTimeout(refresh, document.hidden ? 15000 : 4000);
}

document.addEventListener("visibilitychange", () => {
  if (!document.hidden && order && !FINAL.has(order.status)) {
    clearTimeout(timer);
    refresh();
  }
});

initLocale("fr");
enableRipples();
if (token) refresh();
else renderUnavailable();

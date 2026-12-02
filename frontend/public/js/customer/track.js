// Order tracking: polls the public order endpoint until the order reaches a final status.
import { initLocale, setLocale, getLocale, t } from "/js/core/i18n.js";
import { enableRipples } from "/js/core/motion.js";
import { escapeHtml } from "/js/core/ui.js";
import { formatMoney, toMillimes } from "/js/core/money.js";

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
let order = null;
let timer = null;

const money = (v) => formatMoney(toMillimes(v), order.currency, getLocale());

function render() {
  if (!order) return;
  document.title = `#${order.orderNumber} — ${order.restaurant.name}`;
  document.getElementById("venueName").textContent = order.restaurant.name;
  const idx = FLOW.indexOf(order.status);
  const steps =
    idx < 0
      ? ""
      : `<div class="steps">${FLOW.map(
          (s, i) =>
            `<div class="${i <= idx ? "done" : ""} ${i === idx && !FINAL.has(s) ? "now" : ""}"><div class="dot">${i < idx || (s === "completed" && i === idx) ? "✓" : i + 1}</div>${escapeHtml(t(`status.${s}`))}</div>`,
        ).join("")}</div>`;
  document.getElementById("track").innerHTML = `<div class="card stack">
    <div class="row" style="justify-content:space-between"><span class="muted">${order.tableLabel ? `Table ${escapeHtml(order.tableLabel)}` : escapeHtml(order.orderType)}</span>
      <span class="badge badge-${BADGE[order.status] ?? "info"}">${escapeHtml(t(`status.${order.status}`))}</span></div>
    <div class="big">#${order.orderNumber}</div>${steps}
    ${order.items.map((i) => `<div class="row" style="justify-content:space-between"><span>${i.quantity} × ${escapeHtml(i.name)}${i.options.length ? ` <span class="muted">(${i.options.map((o) => escapeHtml(o.name)).join(", ")})</span>` : ""}</span><span>${money(i.lineTotal)}</span></div>`).join("")}
    <div class="row" style="justify-content:space-between"><strong>${escapeHtml(t("cart.total"))}</strong><strong>${money(order.total)}</strong></div></div>`;
}

async function refresh() {
  try {
    const res = await fetch(
      `/api/v1/public/orders/${encodeURIComponent(token)}`,
      { cache: "no-store" },
    );
    if (!res.ok) throw new Error(String(res.status));
    order = (await res.json()).order;
    render();
    if (FINAL.has(order.status)) return;
  } catch {
    if (!order) {
      document.getElementById("track").innerHTML =
        `<div class="empty"><span class="icon">😕</span>${escapeHtml(t("menu.unavailable"))}</div>`;
      return;
    }
  }
  timer = setTimeout(refresh, document.hidden ? 15000 : 4000);
}

document.querySelectorAll("[data-lang]").forEach((b) =>
  b.addEventListener("click", () => {
    setLocale(b.dataset.lang);
    render();
  }),
);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && order && !FINAL.has(order.status)) {
    clearTimeout(timer);
    refresh();
  }
});
initLocale();
enableRipples();
refresh();

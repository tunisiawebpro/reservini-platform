// Order tracking: show the saved order and poll until it reaches a final status.
import { initLocale, getLocale, t } from "../core/i18n.js";
import { enableRipples } from "../core/motion.js";
import { escapeHtml } from "../core/ui.js";
import { formatMoney, toMillimes } from "../core/money.js";
import { applyRestaurantTheme } from "../core/restaurantTheme.js";
import {
  applyRestaurantBranding,
  renderPlatformCredit,
} from "../core/restaurantBranding.js";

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
renderPlatformCredit();
let order = null;
let timer = null;
let lastRendered = "";
let pushState = "checking";
let vapidPublicKey = "";
let pushInitialized = false;
let pushBusy = false;

const money = (value) =>
  formatMoney(toMillimes(value), order.currency, getLocale());

function pushPanel() {
  if (FINAL.has(order.status) || pushState === "checking") return "";
  const message = {
    active: t("track.pushEnabled"),
    denied: t("track.pushDenied"),
    disabled: t("track.pushUnavailable"),
    unavailable: t("track.pushUnavailable"),
    unsupported: t("track.pushUnsupported"),
    install_required: t("track.pushInstall"),
    error: t("track.pushError"),
    ready: t("track.pushDescription"),
    subscribing: t("track.pushWorking"),
  }[pushState];
  const canEnable = ["ready", "subscribing", "error"].includes(pushState);
  return `<section class="tracking-notifications" aria-labelledby="notificationsTitle">
    <div>
      <h2 id="notificationsTitle">${escapeHtml(t("track.pushTitle"))}</h2>
      <p>${escapeHtml(message || t("track.pushUnavailable"))}</p>
    </div>
    ${canEnable ? `<button class="tracking-notifications-button" type="button" data-enable-notifications ${pushState === "subscribing" ? "disabled" : ""}>${escapeHtml(pushState === "subscribing" ? t("track.pushWorking") : t("track.pushEnable"))}</button>` : ""}
  </section>`;
}

function base64UrlToBytes(value) {
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
}

async function savePushSubscription(subscription) {
  const res = await fetch(
    `/api/v1/public/orders/${encodeURIComponent(token)}/push-subscriptions`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ subscription: subscription.toJSON() }),
    },
  );
  if (!res.ok) {
    throw new Error(
      `Could not save notification subscription (${res.status}).`,
    );
  }
}

async function initializePush() {
  if (pushInitialized) return;
  pushInitialized = true;

  const isAppleMobile =
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isStandalone =
    navigator.standalone ||
    window.matchMedia?.("(display-mode: standalone)").matches;
  if (isAppleMobile && !isStandalone) {
    pushState = "install_required";
    render();
    return;
  }
  if (
    !("serviceWorker" in navigator) ||
    !("PushManager" in window) ||
    !("Notification" in window)
  ) {
    pushState = "unsupported";
    render();
    return;
  }

  try {
    const res = await fetch("/api/v1/public/push/vapid-public-key", {
      cache: "no-store",
    });
    if (!res.ok)
      throw new Error(`Push configuration request failed (${res.status}).`);
    const config = await res.json();
    if (!config.enabled || !config.publicKey) {
      pushState = "disabled";
      render();
      return;
    }

    vapidPublicKey = config.publicKey;
    const registration =
      await navigator.serviceWorker.register("/service-worker.js");
    const subscription = await registration.pushManager.getSubscription();
    if (subscription) {
      await savePushSubscription(subscription);
      pushState = "active";
    } else {
      pushState = Notification.permission === "denied" ? "denied" : "ready";
    }
  } catch (error) {
    console.error("Could not initialize customer push notifications.", error);
    pushState = vapidPublicKey ? "error" : "unavailable";
  }
  render();
}

async function enableOrderNotifications() {
  if (pushBusy || !vapidPublicKey) return;
  pushBusy = true;
  pushState = "subscribing";
  render();
  try {
    let permission = Notification.permission;
    if (permission !== "granted")
      permission = await Notification.requestPermission();
    if (permission !== "granted") {
      pushState = "denied";
      return;
    }

    const registration =
      (await navigator.serviceWorker.getRegistration("/")) ??
      (await navigator.serviceWorker.register("/service-worker.js"));
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: base64UrlToBytes(vapidPublicKey),
      });
    }
    await savePushSubscription(subscription);
    pushState = "active";
  } catch (error) {
    console.error("Could not enable customer push notifications.", error);
    pushState = "error";
  } finally {
    pushBusy = false;
    render();
  }
}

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
  const signature = `${order.status}:${theme}:${pushState}`;
  if (signature === lastRendered) return;
  lastRendered = signature;
  applyRestaurantBranding(order.restaurant);

  const status = order.status;
  document.querySelector(".tracking-brand").href =
    `/r/${encodeURIComponent(order.restaurant.slug)}`;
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
    ${pushPanel()}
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

track.addEventListener("click", (event) => {
  if (event.target.closest("[data-enable-notifications]")) {
    void enableOrderNotifications();
  }
});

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
    if (!FINAL.has(order.status)) void initializePush();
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
renderPlatformCredit();
enableRipples();
if (token) refresh();
else renderUnavailable();

// Customer order page — checkout and place order.
import { applyRestaurantBranding } from "../core/restaurantBranding.js";
import { showToast, escapeHtml } from "../core/ui.js";
import { formatMoney, lineTotal } from "../core/money.js";

const tableContext = document.getElementById("tableContext");
const customerNameInput = document.getElementById("customerName");
const customerPhoneInput = document.getElementById("customerPhone");
const notesInput = document.getElementById("notes");
const checkoutForm = document.getElementById("checkoutForm");

const placeOrderBtn = document.getElementById("placeOrderBtn");
const placeOrderLabel = document.getElementById("placeOrderLabel");
const errorEl = document.getElementById("error");
const restaurantNameEl = document.getElementById("restaurantName");
const cartItemsList = document.getElementById("cartItemsList");
const cartItemCount = document.getElementById("cartItemCount");
const orderTotalEl = document.getElementById("orderTotal");
const backToMenu = document.getElementById("backToMenu");

const slug = sessionStorage.getItem("restaurantSlug") || "";
const restaurantName = sessionStorage.getItem("restaurantName") || slug;
const restaurantLogoUrl = sessionStorage.getItem("restaurantLogoUrl") || "";
const savedTable = sessionStorage.getItem("tableToken") || "";
let tableVerified = false;
const cart = (() => {
  try {
    const parsed = JSON.parse(sessionStorage.getItem("cart") || "[]");
    return Array.isArray(parsed)
      ? parsed.map((item) => ({
          ...item,
          options: Array.isArray(item?.options) ? item.options : [],
        }))
      : [];
  } catch {
    return [];
  }
})();

if (!slug || !cart.length) {
  window.location.href = slug ? `/r/${encodeURIComponent(slug)}` : "/";
}

const menuUrl = `/r/${encodeURIComponent(slug)}${
  savedTable ? `?table=${encodeURIComponent(savedTable)}` : ""
}`;
backToMenu.href = menuUrl;
const checkoutBrand = document.querySelector(".checkout-brand");
if (checkoutBrand) checkoutBrand.href = menuUrl;
restaurantNameEl.textContent = `Commande chez ${restaurantName}`;
applyRestaurantBranding({ name: restaurantName, logoUrl: restaurantLogoUrl });
document.title = `Votre commande — ${restaurantName}`;
placeOrderBtn.disabled = true;

let grandTotal = 0n;
cartItemsList.innerHTML = cart
  .map((c) => {
    const itemTotal = lineTotal(c);
    grandTotal += itemTotal;
    const options = Array.isArray(c.options) ? c.options : [];
    const optionNames = options
      .map((option) => escapeHtml(option.optionName))
      .join(", ");
    return `<li class="checkout-item">
      <div class="checkout-item-copy">
        <p class="checkout-item-name">${escapeHtml(c.productName)}</p>
        <p class="checkout-item-meta">Quantité : ${escapeHtml(c.quantity)}</p>
        ${optionNames ? `<p class="checkout-item-options">${optionNames}</p>` : ""}
        ${c.notes ? `<p class="checkout-item-note">${escapeHtml(c.notes)}</p>` : ""}
      </div>
      <strong class="checkout-item-price">${formatMoney(itemTotal)}</strong>
    </li>`;
  })
  .join("");
orderTotalEl.textContent = formatMoney(grandTotal);
const totalQuantity = cart.reduce(
  (total, item) => total + Number(item.quantity || 0),
  0,
);
cartItemCount.textContent = `${totalQuantity} ${
  totalQuantity === 1 ? "article" : "articles"
}`;

async function verifyTable() {
  if (!savedTable) {
    tableContext.textContent =
      "Pour commander, scannez le QR code ou la puce NFC de votre table.";
    return;
  }
  try {
    const response = await fetch(
      `/api/v1/public/restaurants/${encodeURIComponent(slug)}/tables/${encodeURIComponent(savedTable)}`,
    );
    if (!response.ok) throw new Error("Cette table n’est plus valide.");
    const data = await response.json();
    if (typeof data?.table?.label !== "string")
      throw new Error("La table n’a pas pu être vérifiée.");
    tableContext.textContent = `Commande pour ${data.table.label} · à consommer sur place.`;
    tableVerified = true;
    sessionStorage.setItem("tableLabel", data.table.label);
  } catch (err) {
    tableContext.textContent =
      err.message || "Impossible de vérifier votre table.";
    sessionStorage.removeItem("tableToken");
    sessionStorage.removeItem("tableLabel");
  } finally {
    placeOrderBtn.disabled = !tableVerified;
  }
}
verifyTable();

checkoutForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  errorEl.hidden = true;
  setLoading(placeOrderBtn, true);

  if (!tableVerified) {
    errorEl.textContent =
      "Scannez à nouveau le QR code ou la puce NFC de votre table pour commander.";
    errorEl.hidden = false;
    setLoading(placeOrderBtn, false);
    return;
  }

  const customerName = customerNameInput.value.trim();
  const customerPhone = customerPhoneInput.value.trim();
  const notes = notesInput.value.trim() || null;

  const idempotencyKey = crypto.randomUUID();

  try {
    const res = await fetch(
      `/api/v1/public/restaurants/${encodeURIComponent(slug)}/orders`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({
          orderType: "dine_in",
          tableToken: savedTable,
          customerName: customerName || null,
          customerPhone: customerPhone || null,
          notes,
          items: cart.map((c) => ({
            productId: c.productId,
            quantity: c.quantity,
            optionIds: (Array.isArray(c.options) ? c.options : []).map(
              (o) => o.optionId,
            ),
            notes: c.notes || null,
          })),
        }),
      },
    );

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error?.message || "Failed to place order");
    }

    sessionStorage.removeItem("cart");
    sessionStorage.removeItem("restaurantSlug");
    window.location.href = `/customer/track.html?token=${encodeURIComponent(data.order.publicToken)}`;
  } catch (err) {
    errorEl.textContent =
      err.message || "Impossible d’envoyer la commande. Veuillez réessayer.";
    errorEl.hidden = false;
    showToast(err.message || "Impossible d’envoyer la commande.", "error");
  } finally {
    setLoading(placeOrderBtn, false);
  }
});

function setLoading(el, loading) {
  if (!el) return;
  el.disabled = loading || !tableVerified;
  el.setAttribute("aria-busy", String(loading));
  if (placeOrderLabel)
    placeOrderLabel.textContent = loading
      ? "Envoi de la commande…"
      : "Confirmer la commande";
}

// Customer order page — checkout and place order.
import { showToast, escapeHtml } from "../core/ui.js";
import { formatMoney, lineTotal } from "../core/money.js";

const orderTypeRadios = document.querySelectorAll('input[name="orderType"]');
const tableTokenGroup = document.getElementById("tableTokenGroup");
const tableTokenInput = document.getElementById("tableToken");
const customerNameInput = document.getElementById("customerName");
const customerPhoneInput = document.getElementById("customerPhone");
const notesInput = document.getElementById("notes");
const placeOrderBtn = document.getElementById("placeOrderBtn");
const errorEl = document.getElementById("error");
const restaurantNameEl = document.getElementById("restaurantName");
const cartItemsList = document.getElementById("cartItemsList");
const orderTotalEl = document.getElementById("orderTotal");

const slug = sessionStorage.getItem("restaurantSlug") || "";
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
  window.location.href =
    "/customer/menu.html?slug=" + encodeURIComponent(slug || "");
}

// Show restaurant name
restaurantNameEl.textContent = `Ordering at ${slug}`;

// Render cart summary
let grandTotal = 0n;
cartItemsList.innerHTML = cart
  .map((c) => {
    const itemTotal = lineTotal(c);
    grandTotal += itemTotal;
    const options = Array.isArray(c.options) ? c.options : [];
    const optText = options.length
      ? ` (${options.map((o) => `${escapeHtml(o.optionName)}`).join(", ")})`
      : "";
    return `<div style="display:flex; justify-content:space-between; gap:0.5rem; margin-bottom:0.25rem; font-size:0.9rem;">
    <span>${escapeHtml(c.productName)} × ${c.quantity}${optText}</span>
    <span>${formatMoney(itemTotal)}</span>
  </div>`;
  })
  .join("");
orderTotalEl.textContent = formatMoney(grandTotal);

// Toggle table token field for dine_in
orderTypeRadios.forEach((radio) => {
  radio.addEventListener("change", () => {
    tableTokenGroup.style.display =
      radio.value === "dine_in" ? "block" : "none";
  });
});
const savedTable = sessionStorage.getItem("tableToken");
if (savedTable) {
  tableTokenInput.value = savedTable;
  const dineIn = document.querySelector(
    'input[name="orderType"][value="dine_in"]',
  );
  if (dineIn) dineIn.checked = true;
}
const wantsDineIn =
  document.querySelector('input[name="orderType"]:checked')?.value ===
  "dine_in";
tableTokenGroup.style.display = wantsDineIn && !savedTable ? "block" : "none";

placeOrderBtn.addEventListener("click", async () => {
  errorEl.style.display = "none";
  setLoading(placeOrderBtn, true);

  const orderType = document.querySelector(
    'input[name="orderType"]:checked',
  ).value;
  const tableToken =
    orderType === "dine_in" ? tableTokenInput.value.trim() : null;
  const customerName = customerNameInput.value.trim();
  const customerPhone = customerPhoneInput.value.trim();
  const notes = notesInput.value.trim() || null;

  // Basic validation
  if (orderType === "dine_in" && !tableToken) {
    errorEl.textContent = "Table token is required for dine-in orders.";
    errorEl.style.display = "block";
    setLoading(placeOrderBtn, false);
    return;
  }
  if (orderType === "takeaway" && !customerName) {
    errorEl.textContent = "Name is required for takeaway orders.";
    errorEl.style.display = "block";
    setLoading(placeOrderBtn, false);
    return;
  }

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
          orderType,
          tableToken,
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
      err.message || "Failed to place order. Please try again.";
    errorEl.style.display = "block";
    showToast(err.message || "Failed to place order", "error");
  } finally {
    setLoading(placeOrderBtn, false);
  }
});

function setLoading(el, loading) {
  if (!el) return;
  if (loading) {
    el.disabled = true;
    el.textContent = "Placing order…";
  } else {
    el.disabled = false;
    el.textContent = "Place Order";
  }
}

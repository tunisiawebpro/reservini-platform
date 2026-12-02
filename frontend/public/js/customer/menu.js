// Customer menu: browse, search, pick options, fill the cart, go to checkout.
import { initLocale, setLocale, getLocale, t } from "../core/i18n.js";
import { enableRipples, reveal, toast } from "../core/motion.js";
import { escapeHtml } from "../core/ui.js";
import { venueFromLocation } from "./venue.js";
import { formatMoney, lineTotal, toMillimes } from "../core/money.js";

const params = new URLSearchParams(location.search);
const slug = venueFromLocation(location.pathname, location.search);
const $ = (id) => document.getElementById(id);
const normalizeOptions = (value) => (Array.isArray(value) ? value : []);
const normalizeSearch = (value) =>
  String(value ?? "")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase();
const normalizeCart = (value) => {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item) => item && typeof item === "object")
    .map((item) => ({
      ...item,
      quantity: Number.isFinite(Number(item.quantity))
        ? Math.max(1, Math.min(99, Math.floor(Number(item.quantity))))
        : 1,
      options: normalizeOptions(item.options),
    }));
};

let venue = null;
let categories = [];
let cart = [];
let problemKind = null;
let tableInfo = null;
let tableStatus = "missing";
const previousRestaurantSlug = sessionStorage.getItem("restaurantSlug");
if (previousRestaurantSlug && previousRestaurantSlug !== slug) {
  sessionStorage.removeItem("cart");
  sessionStorage.removeItem("restaurantSlug");
  sessionStorage.removeItem("tableToken");
  sessionStorage.removeItem("tableLabel");
  sessionStorage.removeItem("restaurantName");
}
try {
  cart = normalizeCart(JSON.parse(sessionStorage.getItem("cart") || "[]"));
} catch {
  cart = [];
}
if (params.get("table")) {
  const token = params.get("table");
  if (sessionStorage.getItem("tableToken") !== token)
    sessionStorage.removeItem("tableLabel");
  sessionStorage.setItem("tableToken", token);
}

const money = (m) => formatMoney(m, venue?.currency ?? "TND", getLocale());
const optionIds = (item) =>
  normalizeOptions(item?.options)
    .map((o) => o.optionId)
    .sort()
    .join(",");

function saveCart() {
  sessionStorage.setItem("cart", JSON.stringify(normalizeCart(cart)));
  sessionStorage.setItem("restaurantSlug", slug);
}

function updateLocaleControls() {
  $("search").placeholder = t("menu.search");
  document
    .querySelector(".language-switch")
    .setAttribute("aria-label", t("menu.language"));
  document
    .querySelector(".venue-section")
    .setAttribute("aria-label", t("menu.venue"));
  $("brandLink").setAttribute(
    "aria-label",
    $("brandName").textContent || t("menu.venue"),
  );
  $("categoryNav").setAttribute("aria-label", t("menu.categories"));
  $("cartBtn").setAttribute("aria-label", t("cart.open"));
  $("mobileCartBar").setAttribute("aria-label", t("cart.open"));
  $("closeCart").setAttribute("aria-label", t("cart.close"));
  $("scrim").setAttribute("aria-label", t("cart.close"));
  document
    .querySelectorAll("[data-lang]")
    .forEach((button) =>
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.lang === getLocale()),
      ),
    );
}

function applyBrand(v) {
  sessionStorage.setItem("restaurantName", v.name);
  if (/^#[0-9a-fA-F]{6}$/.test(v.brandColor ?? ""))
    document.documentElement.style.setProperty("--venue", v.brandColor);
  document.title = `${v.name} — Menu`;
  $("brandName").textContent = v.name;
  $("brandLogo").outerHTML = /^https:\/\//.test(v.logoUrl ?? "")
    ? `<img id="brandLogo" class="brand-logo-image" src="${escapeHtml(v.logoUrl)}" alt="">`
    : '<span id="brandLogo" class="brand-logo" aria-hidden="true">🍽️</span>';
  const cover = /^https:\/\//.test(v.coverUrl ?? "")
    ? `<img class="venue-cover-image" src="${escapeHtml(v.coverUrl)}" alt="" fetchpriority="high">`
    : "";
  const logo = /^https:\/\//.test(v.logoUrl ?? "")
    ? `<img class="venue-logo" alt="" src="${escapeHtml(v.logoUrl)}">`
    : "";
  const business = v.businessType ? t(`venue.${v.businessType}`) : "";
  const description = [business, v.tagline]
    .filter(Boolean)
    .map(escapeHtml)
    .join(" · ");
  const details = [
    v.address
      ? `<span class="venue-detail"><span aria-hidden="true">⌖</span>${escapeHtml(v.address)}</span>`
      : "",
    v.phone
      ? `<a class="venue-detail" href="tel:${escapeHtml(v.phone)}"><span aria-hidden="true">☎</span>${escapeHtml(v.phone)}</a>`
      : "",
  ]
    .filter(Boolean)
    .join("");
  $("venueHead").innerHTML =
    `${cover}<div class="venue-copy">${logo}<p class="venue-eyebrow">${escapeHtml(t("menu.welcome"))}</p>
    <h1 id="venueName" class="venue-title">${escapeHtml(v.name)}</h1>${description ? `<p id="venueTagline" class="venue-subtitle">${description}</p>` : ""}
    ${details ? `<div class="venue-details">${details}</div>` : ""}</div>`;
  $("venueHead").setAttribute("aria-busy", "false");
  const unavailable = v.acceptingOrders === false || v.dineInEnabled === false;
  $("closedBanner").hidden = !unavailable;
  $("closedBanner").textContent = t(
    v.acceptingOrders === false ? "menu.closed" : "menu.dineInDisabled",
  );
  renderTableStatus();
  updateLocaleControls();
}

function canOrder() {
  return Boolean(
    tableInfo &&
    venue?.acceptingOrders !== false &&
    venue?.dineInEnabled !== false,
  );
}

function renderTableStatus() {
  const notice = $("tableNotice");
  notice.hidden = false;
  const message = tableInfo
    ? t("menu.tableVerified").replace("{table}", tableInfo.label)
    : t(
        tableStatus === "invalid"
          ? "menu.invalidTable"
          : tableStatus === "error"
            ? "menu.tableCheckError"
            : "menu.scanTable",
      );
  notice.classList.toggle("is-ready", Boolean(tableInfo));
  notice.textContent = message;
}

function renderMenu() {
  const q = normalizeSearch($("search").value.trim());
  const cats = categories
    .map((c) => ({
      ...c,
      products: c.products.filter(
        (p) =>
          !q || normalizeSearch(`${p.name} ${p.description ?? ""}`).includes(q),
      ),
    }))
    .filter((c) => c.products.length);
  const productCount = cats.reduce(
    (count, category) => count + category.products.length,
    0,
  );
  $("menuCount").textContent =
    `${new Intl.NumberFormat(getLocale()).format(productCount)} ${t(productCount === 1 ? "menu.item" : "menu.items")}`;
  $("categoryNav").hidden = !cats.length;
  $("chips").innerHTML = cats
    .map(
      (c, i) =>
        `<button class="chip" type="button" data-cat="${escapeHtml(c.id)}" aria-current="${i === 0 ? "true" : "false"}">${escapeHtml(c.name)}</button>`,
    )
    .join("");
  $("menu").innerHTML = cats.length
    ? cats
        .map(
          (
            c,
          ) => `<section class="category-section" id="cat-${escapeHtml(c.id)}" aria-labelledby="heading-${escapeHtml(c.id)}">
      <div class="category-heading"><h3 id="heading-${escapeHtml(c.id)}">${escapeHtml(c.name)}</h3><span class="category-count">${c.products.length} ${t(c.products.length === 1 ? "menu.item" : "menu.category")}</span></div>
      <div class="product-grid">${c.products.map((p) => card(p)).join("")}</div></section>`,
        )
        .join("")
    : `<div class="empty-state"><span class="empty-state-icon" aria-hidden="true">${q ? "⌕" : "🍽️"}</span>
      <h3>${escapeHtml(t(q ? "menu.noResults" : "menu.emptyMenu"))}</h3>
      <p>${escapeHtml(t(q ? "menu.noResultsDescription" : "menu.emptyMenuDescription"))}</p></div>`;
  $("menu").setAttribute("aria-busy", "false");
  reveal($("menu"));
}

function card(p) {
  const closed = venue.acceptingOrders === false;
  const dineInDisabled = venue.dineInEnabled === false;
  const tableMissing = !tableInfo;
  const unavailable = closed || dineInDisabled || tableMissing;
  const off = !p.available || unavailable;
  const disabledLabel = !p.available
    ? "menu.unavailable"
    : closed
      ? "menu.closedBadge"
      : dineInDisabled
        ? "menu.dineInDisabledBadge"
        : "menu.scanToOrder";
  const optionGroups = Array.isArray(p.optionGroups) ? p.optionGroups : [];
  const image = p.imageUrl
    ? `<img class="product-image" src="${escapeHtml(p.imageUrl)}" alt="${escapeHtml(p.name)}" loading="lazy" width="480" height="270">`
    : '<div class="product-image product-image-fallback" aria-hidden="true">✦</div>';
  const addLabel = off
    ? t(disabledLabel)
    : optionGroups.length
      ? t("menu.chooseOptions")
      : t("cart.add");
  return `<article class="product-card${off ? " is-unavailable" : ""}">
    ${image}<div class="product-copy"><h4 class="product-name">${escapeHtml(p.name)}</h4>
    ${p.description ? `<p class="product-description">${escapeHtml(p.description)}</p>` : '<p class="product-description"></p>'}
    <div class="product-meta"><span class="product-price">${money(toMillimes(p.price))}</span>${off ? `<span class="product-badge">${escapeHtml(t(disabledLabel))}</span>` : ""}</div>
    <button class="btn product-add" type="button" data-add="${escapeHtml(p.id)}" ${off ? "disabled" : ""}>${escapeHtml(addLabel)}</button></div></article>`;
}

const findProduct = (id) =>
  categories.flatMap((c) => c.products).find((p) => p.id === id);

function addItem(p, options) {
  if (!canOrder()) return;
  const item = {
    productId: p.id,
    productName: p.name,
    price: p.price,
    quantity: 1,
    options,
  };
  const same = cart.find(
    (c) => c.productId === p.id && optionIds(c) === optionIds(item),
  );
  if (same) same.quantity = Math.min(99, same.quantity + 1);
  else cart.push(item);
  saveCart();
  renderCart();
  const badge = $("cartCount");
  badge.classList.remove("bump");
  void badge.offsetWidth;
  badge.classList.add("bump");
  toast(`${p.name} ✓`, "ok");
}

function pickOptions(p) {
  const dlg = Object.assign(document.createElement("dialog"), {
    className: "dlg menu-options-dialog",
  });
  const groups = p.optionGroups
    .map(
      (
        g,
      ) => `<fieldset class="option-group" data-g="${escapeHtml(g.id)}" aria-required="${g.minSelect > 0}">
    <legend><strong>${escapeHtml(g.name)}</strong>${g.minSelect ? ` <span class="muted">· ${escapeHtml(t("opt.required"))}</span>` : ""}</legend>
    ${g.options
      .map(
        (
          o,
        ) => `<div class="option-row"><label><input type="${g.maxSelect > 1 ? "checkbox" : "radio"}" name="g-${escapeHtml(g.id)}" value="${escapeHtml(o.id)}" ${o.available ? "" : "disabled"}>
      ${escapeHtml(o.name)}${o.available ? "" : ` <span class="muted">(${escapeHtml(t("menu.unavailable"))})</span>`}</label><span class="option-price">${toMillimes(o.priceDelta) ? "+" + money(toMillimes(o.priceDelta)) : ""}</span></div>`,
      )
      .join("")}
    <p class="option-error" role="alert"></p></fieldset>`,
    )
    .join("");
  dlg.innerHTML = `<div class="option-dialog-header"><div><p class="section-eyebrow">${escapeHtml(t("menu.optionTitle"))}</p><h2 class="option-dialog-title"></h2></div>
    <button class="btn btn-ghost close-cart" type="button" data-cancel aria-label="${escapeHtml(t("common.close"))}">✕</button></div>
    <div class="option-groups">${groups}</div><div class="option-actions"><button class="btn btn-ghost" type="button" value="x">${escapeHtml(t("common.cancel"))}</button><button class="btn" type="button" value="ok">${escapeHtml(t("menu.addChoice"))}</button></div>`;
  dlg.setAttribute("aria-labelledby", "optionDialogTitle");
  dlg.querySelector(".option-dialog-title").id = "optionDialogTitle";
  dlg.addEventListener("change", (e) => {
    const fs = e.target.closest("fieldset");
    if (!fs) return;
    const g = p.optionGroups.find((x) => x.id === fs.dataset.g);
    if (
      e.target.type === "checkbox" &&
      fs.querySelectorAll("input:checked").length > g.maxSelect
    )
      e.target.checked = false;
    fs.querySelector(".option-error").textContent = "";
  });
  dlg.addEventListener("click", (e) => {
    if (e.target === dlg) return dlg.close();
    const b = e.target.closest("button");
    if (!b) return;
    if (b.hasAttribute("data-cancel") || b.value !== "ok") return dlg.close();
    const chosen = [];
    let valid = true;
    for (const g of p.optionGroups) {
      const fs = dlg.querySelector(`[data-g="${CSS.escape(g.id)}"]`);
      const picks = [...fs.querySelectorAll("input:checked")];
      fs.querySelector(".option-error").textContent =
        picks.length < g.minSelect ? t("opt.required") : "";
      if (picks.length < g.minSelect) valid = false;
      picks.forEach((i) => {
        const o = g.options.find((x) => x.id === i.value);
        chosen.push({
          optionId: o.id,
          groupName: g.name,
          optionName: o.name,
          priceDelta: o.priceDelta,
        });
      });
    }
    if (valid) {
      addItem(p, chosen);
      dlg.close();
    }
  });
  dlg.addEventListener("close", () => dlg.remove());
  dlg.querySelector(".option-dialog-title").textContent = p.name;
  document.body.append(dlg);
  dlg.showModal();
}

function renderCart() {
  const safeCart = normalizeCart(cart);
  $("cartCount").textContent = String(
    safeCart.reduce((s, c) => s + c.quantity, 0),
  );
  const total = safeCart.reduce((s, c) => s + lineTotal(c), 0n);
  $("cartTotal").textContent = money(total);
  $("mobileCartCount").textContent = String(
    safeCart.reduce((sum, item) => sum + item.quantity, 0),
  );
  $("mobileCartTotal").textContent = money(total);
  $("mobileCartBar").hidden = !safeCart.length;
  $("checkout").disabled = !safeCart.length || !canOrder();
  $("cartItems").innerHTML = safeCart.length
    ? safeCart
        .map(
          (c, i) => `<article class="cart-line">
    <div><div class="cart-line-name">${escapeHtml(c.productName)}</div>
    ${
      normalizeOptions(c.options).length
        ? `<div class="cart-line-options">${normalizeOptions(c.options)
            .map((o) => escapeHtml(o.optionName))
            .join(", ")}</div>`
        : ""
    }</div>
    <strong class="cart-line-price">${money(lineTotal(c))}</strong>
    <div class="cart-line-actions"><div class="qty-control">
      <button type="button" data-q="${i}" data-d="-1" aria-label="${escapeHtml(t("cart.decrease"))} ${escapeHtml(c.productName)}">−</button>
      <span aria-label="${c.quantity}">${c.quantity}</span>
      <button type="button" data-q="${i}" data-d="1" aria-label="${escapeHtml(t("cart.increase"))} ${escapeHtml(c.productName)}">+</button>
    </div><button class="remove-line" type="button" data-rm="${i}" aria-label="${escapeHtml(t("cart.remove"))}: ${escapeHtml(c.productName)}">✕</button></div>
    </article>`,
        )
        .join("")
    : `<div class="empty-state cart-empty"><span class="empty-state-icon" aria-hidden="true">🛒</span><p>${escapeHtml(t("cart.empty"))}</p></div>`;
  cart = safeCart;
}

let cartReturnFocus = null;
function toggleDrawer(open) {
  const drawer = $("drawer");
  if (open && drawer.hidden) cartReturnFocus = document.activeElement;
  drawer.hidden = !open;
  drawer.setAttribute("aria-hidden", String(!open));
  $("cartBtn").setAttribute("aria-expanded", String(open));
  $("mobileCartBar").setAttribute("aria-expanded", String(open));
  $("scrim").hidden = !open;
  document.body.classList.toggle("cart-open", open);
  if (open) $("closeCart").focus();
  else if (cartReturnFocus instanceof HTMLElement) cartReturnFocus.focus();
}

document.addEventListener("click", (e) => {
  const add = e.target.closest("[data-add]");
  const chip = e.target.closest("[data-cat]");
  const q = e.target.closest("[data-q]");
  const rm = e.target.closest("[data-rm]");
  if (add) {
    const p = findProduct(add.dataset.add);
    if (p?.optionGroups?.length) pickOptions(p);
    else if (p) addItem(p, []);
  } else if (chip) {
    document
      .getElementById(`cat-${chip.dataset.cat}`)
      ?.scrollIntoView({ behavior: "smooth" });
    document
      .querySelectorAll(".chip")
      .forEach((c) => c.setAttribute("aria-current", String(c === chip)));
  } else if (q) {
    const c = cart[Number(q.dataset.q)];
    if (c) {
      c.quantity = Math.max(1, Math.min(99, c.quantity + Number(q.dataset.d)));
      saveCart();
      renderCart();
    }
  } else if (rm && cart[Number(rm.dataset.rm)]) {
    cart.splice(Number(rm.dataset.rm), 1);
    saveCart();
    renderCart();
  }
});
$("cartBtn").addEventListener("click", () => toggleDrawer(true));
$("mobileCartBar").addEventListener("click", () => toggleDrawer(true));
$("closeCart").addEventListener("click", () => toggleDrawer(false));
$("scrim").addEventListener("click", () => toggleDrawer(false));
document.addEventListener("keydown", (e) => {
  if ($("drawer").hidden) return;
  if (e.key === "Escape") {
    e.preventDefault();
    toggleDrawer(false);
  }
  if (e.key === "Tab") {
    const focusable = [
      ...$("drawer").querySelectorAll("button:not([disabled]), a[href]"),
    ].filter((el) => el !== $("scrim"));
    if (e.shiftKey && document.activeElement === focusable[0]) {
      e.preventDefault();
      focusable.at(-1)?.focus();
    } else if (!e.shiftKey && document.activeElement === focusable.at(-1)) {
      e.preventDefault();
      focusable[0]?.focus();
    }
  }
});
$("checkout").addEventListener("click", () => {
  if (cart.length && canOrder()) {
    saveCart();
    location.href = "/customer/order.html";
  }
});
$("search").addEventListener("input", renderMenu);
$("menu").addEventListener(
  "error",
  (e) => {
    if (!e.target.matches("img.product-image")) return;
    const placeholder = document.createElement("div");
    placeholder.className = "product-image product-image-fallback";
    placeholder.setAttribute("aria-hidden", "true");
    placeholder.textContent = "✦";
    e.target.replaceWith(placeholder);
  },
  true,
);
document.querySelectorAll("[data-lang]").forEach((b) =>
  b.addEventListener("click", () => {
    if (!setLocale(b.dataset.lang)) return;
    updateLocaleControls();
    if (venue) {
      applyBrand(venue);
      renderMenu();
      renderCart();
    } else if (problemKind) showProblem(problemKind);
  }),
);

function showProblem(kind) {
  const missing = kind === "missing";
  problemKind = kind;
  $("venueHead").setAttribute("aria-busy", "false");
  $("venueName").textContent = t(
    missing ? "menu.missingTitle" : "menu.loadError",
  );
  const tagline = $("venueTagline");
  if (tagline)
    tagline.textContent = t(
      missing ? "menu.missingDescription" : "menu.loadError",
    );
  $("menu").innerHTML =
    `<div class="empty-state"><span class="empty-state-icon" aria-hidden="true">😕</span>
    <h3>${escapeHtml(t(missing ? "menu.missingTitle" : "menu.loadError"))}</h3>
    <p>${escapeHtml(t(missing ? "menu.missingDescription" : "menu.loadError"))}</p>
    ${missing ? `<a class="btn btn-soft" href="/">${escapeHtml(t("menu.home"))}</a>` : `<button class="btn btn-soft" id="retryMenu" type="button">${escapeHtml(t("menu.retry"))}</button>`}</div>`;
  $("menu").setAttribute("aria-busy", "false");
  $("menuCount").textContent = "";
  $("categoryNav").hidden = true;
  $("retryMenu")?.addEventListener("click", load);
}

async function load() {
  // A short link with a wrong code says so; a page opened with no code at all goes to the home page.
  if (!slug) {
    if (location.pathname.startsWith("/r/")) showProblem("missing");
    else location.replace("/");
    return;
  }
  initLocale();
  enableRipples();
  updateLocaleControls();
  try {
    const tableToken = sessionStorage.getItem("tableToken") || "";
    const [res, verifiedTable] = await Promise.all([
      fetch(`/api/v1/public/restaurants/${encodeURIComponent(slug)}/menu`),
      verifyTable(tableToken),
    ]);
    if (!res.ok) throw new Error(String(res.status));
    const data = await res.json();
    venue = data.restaurant;
    categories = data.categories;
    tableInfo = verifiedTable.table;
    tableStatus = verifiedTable.status;
    if (tableInfo) {
      sessionStorage.setItem("tableLabel", tableInfo.label);
    } else {
      sessionStorage.removeItem("tableLabel");
      if (tableStatus === "invalid") sessionStorage.removeItem("tableToken");
    }
    if (!setLocale(params.get("lang"))) initLocale(venue.locale || "fr");
    applyBrand(venue);
    renderMenu();
    renderCart();
    reveal();
  } catch (err) {
    showProblem(err.message === "404" ? "missing" : "error");
  }
}

async function verifyTable(token) {
  if (!token) return { status: "missing", table: null };
  try {
    const response = await fetch(
      `/api/v1/public/restaurants/${encodeURIComponent(slug)}/tables/${encodeURIComponent(token)}`,
    );
    if (response.status === 404) return { status: "invalid", table: null };
    if (!response.ok) return { status: "error", table: null };
    const data = await response.json();
    if (typeof data?.table?.label !== "string")
      return { status: "error", table: null };
    return { status: "verified", table: data.table };
  } catch {
    return { status: "error", table: null };
  }
}
load();

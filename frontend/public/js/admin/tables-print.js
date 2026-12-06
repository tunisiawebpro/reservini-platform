// Printable face for one combined QR + NFC card per table.
import { api } from "/js/core/api.js";
import { escapeHtml } from "/js/core/ui.js";
import { toast } from "/js/core/motion.js";
import { applyRestaurantTheme } from "/js/core/restaurantTheme.js";
import {
  applyRestaurantBranding,
  normalizeRestaurantLogoUrl,
  renderPlatformCredit,
} from "/js/core/restaurantBranding.js";

const params = new URLSearchParams(location.search);
const slug = params.get("slug") || "";
const only = params.get("id");
const base = `/restaurants/${encodeURIComponent(slug)}`;
renderPlatformCredit();

document
  .getElementById("print")
  .addEventListener("click", () => window.print());
document.getElementById("back").href =
  `/admin/tables.html?slug=${encodeURIComponent(slug)}`;

(async function start() {
  try {
    const [{ restaurants }, { tables }] = await Promise.all([
      api.get("/restaurants"),
      api.get(`${base}/tables`),
    ]);
    const restaurant = restaurants.find((r) => r.slug === slug);
    const venue = restaurant?.name ?? "";
    const logoUrl = normalizeRestaurantLogoUrl(restaurant?.logoUrl);
    if (restaurant) {
      applyRestaurantTheme(restaurant.theme);
      applyRestaurantBranding(restaurant);
    } else {
      applyRestaurantBranding(null);
    }
    const list = only ? tables.filter((t) => t.id === only) : tables;
    document.title = `Cartes QR + NFC — ${venue}`;
    document.getElementById("sheet").innerHTML = list.length
      ? list
          .map(
            (
              t,
            ) => `<section class="qrcard"><div class="venue">${logoUrl ? `<img class="venue-logo" src="${escapeHtml(logoUrl)}" alt="">` : ""}<span>${escapeHtml(venue)}</span></div><div class="cta">Votre carte QR + NFC</div>
          <img src="/api/v1${base}/tables/${encodeURIComponent(t.id)}/qr.svg?v=${encodeURIComponent(t.tokenRotatedAt ?? "0")}" alt="QR de la table ${escapeHtml(t.label)}">
          <div class="label">${escapeHtml(t.label)}</div><div class="card-actions"><span class="card-action"><span aria-hidden="true">▦</span> Scannez le QR</span><span class="card-action nfc-action"><span aria-hidden="true">)))</span> Approchez le téléphone du symbole NFC</span></div></section>`,
          )
          .join("")
      : '<p class="muted" style="padding:24px">Aucune table à imprimer.</p>';
  } catch (err) {
    if (err.status !== 401) toast(err.message, "bad");
  }
})();

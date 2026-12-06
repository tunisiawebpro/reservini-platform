import { api } from "../core/api.js";
import { myRestaurants, logout } from "../core/auth.js";
import { applyRestaurantTheme } from "../core/restaurantTheme.js";
import {
  applyRestaurantBranding,
  renderPlatformCredit,
} from "../core/restaurantBranding.js";

renderPlatformCredit();

document
  .getElementById("logoutBtn")
  .addEventListener("click", async (event) => {
    event.preventDefault();
    await logout();
    window.location.href = "/login.html";
  });

const container = document.getElementById("restaurants");
const error = document.getElementById("error");
const restaurantCount = document.getElementById("restaurantCount");
const restaurantCards = [];

try {
  const me = await api.get("/auth/me");
  if (me.user?.isPlatformAdmin) {
    restaurantCards.push(`
      <article class="dashboard-admin-card">
        <div class="dashboard-card-icon dashboard-admin-icon" aria-hidden="true">A</div>
        <div class="dashboard-card-copy">
          <p class="dashboard-card-kicker">Administration</p>
          <h3>Administration de la plateforme</h3>
          <p>Gérez les restaurants et les accès de la plateforme.</p>
        </div>
        <a href="/admin/platform.html" class="dashboard-action dashboard-action-admin">
          Ouvrir l’administration
          <span aria-hidden="true">→</span>
        </a>
      </article>
    `);
  }
} catch {
  // Continue to load restaurant memberships; the API handles missing sessions.
}

container.innerHTML = restaurantCards.join("");

try {
  const data = await myRestaurants();
  const restaurants = data.restaurants || [];
  if (restaurants.length === 1) {
    applyRestaurantBranding(restaurants[0], "[data-account-brand]");
  }
  restaurantCount.textContent = `${restaurants.length} ${restaurants.length === 1 ? "restaurant" : "restaurants"}`;

  if (!restaurants.length && !restaurantCards.length) {
    container.innerHTML = `
      <div class="dashboard-empty">
        <span class="dashboard-empty-icon" aria-hidden="true">R</span>
        <h3>Aucun restaurant pour le moment</h3>
        <p>Demandez à un propriétaire de vous envoyer une invitation pour rejoindre son équipe.</p>
      </div>
    `;
  } else {
    container.innerHTML =
      restaurantCards.join("") +
      restaurants
        .map(
          (restaurant) => `
            <article class="dashboard-restaurant-card">
              <div class="dashboard-card-heading">
                <div class="dashboard-card-icon" aria-hidden="true">${escapeHtml(
                  restaurant.name.trim().charAt(0).toUpperCase() || "R",
                )}</div>
                <span class="dashboard-role">${escapeHtml(formatRole(restaurant.role))}</span>
              </div>
              <div class="dashboard-card-copy">
                <p class="dashboard-card-kicker">Restaurant</p>
                <h3>${escapeHtml(restaurant.name)}</h3>
                <p>Gérez les commandes et les informations de votre établissement.</p>
              </div>
              <div class="dashboard-card-actions" aria-label="Actions pour ce restaurant">
                <a href="/kitchen.html?slug=${encodeURIComponent(
                  restaurant.slug,
                )}" class="dashboard-action dashboard-action-primary">
                  Cuisine
                  <span aria-hidden="true">→</span>
                </a>
                <a href="/orders.html?slug=${encodeURIComponent(
                  restaurant.slug,
                )}" class="dashboard-action">
                  Commandes
                </a>
                <a href="/admin/menu.html?slug=${encodeURIComponent(
                  restaurant.slug,
                )}" class="dashboard-action">
                  Menu
                </a>
                <a href="/admin/tables.html?slug=${encodeURIComponent(
                  restaurant.slug,
                )}" class="dashboard-action">
                  Cartes QR + NFC
                </a>
              </div>
            </article>
          `,
        )
        .join("");
    container
      .querySelectorAll(".dashboard-restaurant-card")
      .forEach((card, index) =>
        applyRestaurantTheme(restaurants[index].theme, card),
      );
  }
} catch (err) {
  restaurantCount.hidden = true;
  error.textContent = err.message || "Impossible de charger vos restaurants.";
  error.hidden = false;
}

function formatRole(role) {
  const roles = {
    owner: "Propriétaire",
    manager: "Responsable",
    staff: "Équipe",
  };
  return roles[role] || role || "Membre";
}

function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text ?? "";
  return div.innerHTML;
}

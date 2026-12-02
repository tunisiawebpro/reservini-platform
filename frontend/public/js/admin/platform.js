import { api } from "/js/core/api.js";
import { showToast, escapeHtml } from "/js/core/ui.js";

const container = document.getElementById("restaurantsContainer");
const error = document.getElementById("error");
const createForm = document.getElementById("createRestaurantForm");
const createResult = document.getElementById("createResult");
let restaurants = [];

function showMessage(element, message, isError = false) {
  element.textContent = message;
  element.classList.toggle("error", isError);
  element.hidden = false;
}

function renderRestaurants() {
  if (!restaurants.length) {
    container.innerHTML =
      '<div class="card muted">No restaurants yet. Create one to begin onboarding.</div>';
    return;
  }

  container.innerHTML = restaurants
    .map(
      (restaurant) => `
        <article class="card platform-restaurant" data-id="${escapeHtml(restaurant.id)}">
          <div class="platform-restaurant-summary">
            <div>
              <h3>${escapeHtml(restaurant.name)}</h3>
              <p class="muted">/${escapeHtml(restaurant.slug)} · ${escapeHtml(restaurant.business_type)}</p>
              <p class="muted">Status: ${escapeHtml(restaurant.status)} · Active members: ${escapeHtml(restaurant.member_count)}</p>
            </div>
            <div class="field">
              <label for="status-${escapeHtml(restaurant.id)}">Restaurant status</label>
              <select class="input status-select" id="status-${escapeHtml(restaurant.id)}" data-id="${escapeHtml(restaurant.id)}">
                <option value="onboarding" ${restaurant.status === "onboarding" ? "selected" : ""}>Onboarding</option>
                <option value="active" ${restaurant.status === "active" ? "selected" : ""}>Active</option>
                <option value="suspended" ${restaurant.status === "suspended" ? "selected" : ""}>Suspended</option>
              </select>
            </div>
          </div>
          ${
            restaurant.status === "suspended"
              ? '<p class="muted">Activate this restaurant before inviting an owner.</p>'
              : `
                <form class="platform-owner-form" data-id="${escapeHtml(restaurant.id)}">
                  <div class="field">
                    <label for="owner-${escapeHtml(restaurant.id)}">Owner email</label>
                    <input class="input" id="owner-${escapeHtml(restaurant.id)}" type="email" name="email" maxlength="254" autocomplete="email" required />
                  </div>
                  <button class="btn btn-soft" type="submit">Invite owner</button>
                </form>
                <p class="platform-feedback owner-result" data-id="${escapeHtml(restaurant.id)}" role="status" hidden></p>
              `
          }
        </article>`,
    )
    .join("");
}

async function loadRestaurants() {
  error.hidden = true;
  try {
    const data = await api.get("/admin/restaurants");
    restaurants = data.restaurants || [];
    renderRestaurants();
  } catch (err) {
    showMessage(error, err.message || "Failed to load restaurants.", true);
    showToast(err.message || "Failed to load restaurants", "error");
  }
}

async function updateRestaurantStatus(id, status) {
  try {
    await api.patch(`/admin/restaurants/${encodeURIComponent(id)}`, { status });
    showToast(`Restaurant status updated to ${status}`, "success");
    await loadRestaurants();
  } catch (err) {
    showToast(err.message || "Failed to update status", "error");
    await loadRestaurants();
  }
}

function showOwnerInvitation(resultElement, restaurant, result) {
  resultElement.replaceChildren();
  if (!result.invited) {
    showMessage(resultElement, "The existing account was added as an owner.");
    return;
  }

  const message = document.createElement("span");
  message.textContent = "Share this one-time invitation link with the owner: ";
  const link = document.createElement("a");
  link.href = `/invite.html?slug=${encodeURIComponent(restaurant.slug)}&token=${encodeURIComponent(result.invitation.token)}`;
  link.textContent = "Open owner invitation";
  link.rel = "noreferrer";
  resultElement.append(message, link);
  resultElement.hidden = false;
}

createForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = document.getElementById("createRestaurantBtn");
  button.disabled = true;
  createResult.hidden = true;
  const form = new FormData(createForm);
  try {
    await api.post("/admin/restaurants", {
      name: form.get("name"),
      slug: form.get("slug"),
      businessType: form.get("businessType"),
    });
    createForm.reset();
    showMessage(
      createResult,
      "Restaurant created in onboarding. Invite its owner below.",
    );
    showToast("Restaurant created", "success");
    await loadRestaurants();
  } catch (err) {
    showMessage(
      createResult,
      err.message || "Failed to create restaurant.",
      true,
    );
    showToast(err.message || "Failed to create restaurant", "error");
  } finally {
    button.disabled = false;
  }
});

container.addEventListener("change", (event) => {
  const select = event.target.closest(".status-select");
  if (select) updateRestaurantStatus(select.dataset.id, select.value);
});

container.addEventListener("submit", async (event) => {
  const form = event.target.closest(".platform-owner-form");
  if (!form) return;
  event.preventDefault();
  const button = form.querySelector('button[type="submit"]');
  const resultElement = container.querySelector(
    `.owner-result[data-id="${CSS.escape(form.dataset.id)}"]`,
  );
  const restaurant = restaurants.find((item) => item.id === form.dataset.id);
  if (!restaurant || !resultElement) return;

  button.disabled = true;
  resultElement.hidden = true;
  try {
    const result = await api.post(
      `/admin/restaurants/${encodeURIComponent(restaurant.id)}/owner-invitation`,
      { email: new FormData(form).get("email") },
    );
    showOwnerInvitation(resultElement, restaurant, result);
    form.reset();
  } catch (err) {
    showMessage(resultElement, err.message || "Failed to invite owner.", true);
    showToast(err.message || "Failed to invite owner", "error");
  } finally {
    button.disabled = false;
  }
});

document
  .getElementById("refreshRestaurants")
  .addEventListener("click", loadRestaurants);
document
  .getElementById("logoutBtn")
  .addEventListener("click", async (event) => {
    event.preventDefault();
    try {
      await api.post("/auth/logout");
      window.location.href = "/login.html";
    } catch (err) {
      showToast(err.message || "Sign out failed", "error");
    }
  });

loadRestaurants();

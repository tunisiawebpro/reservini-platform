import { api } from "/js/core/api.js";
import { showToast, escapeHtml } from "/js/core/ui.js";
import { confirmDialog } from "/js/core/motion.js";
import { renderPlatformCredit } from "/js/core/restaurantBranding.js";

renderPlatformCredit();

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
            <div class="platform-restaurant-actions">
              <div class="field">
                <label for="status-${escapeHtml(restaurant.id)}">Restaurant status</label>
                <select class="input status-select" id="status-${escapeHtml(restaurant.id)}" data-id="${escapeHtml(restaurant.id)}">
                  <option value="onboarding" ${restaurant.status === "onboarding" ? "selected" : ""}>Onboarding</option>
                  <option value="active" ${restaurant.status === "active" ? "selected" : ""}>Active</option>
                  <option value="suspended" ${restaurant.status === "suspended" ? "selected" : ""}>Suspended</option>
                </select>
              </div>
              ${
                restaurant.status === "suspended"
                  ? `<p class="muted">Archived; data and order history are preserved. Set status to Active to restore access.</p>
                     <button class="btn btn-danger delete-restaurant" type="button" data-id="${escapeHtml(restaurant.id)}">Delete permanently</button>`
                  : `<button class="btn btn-danger archive-restaurant" type="button" data-id="${escapeHtml(restaurant.id)}">Archive restaurant</button>`
              }
            </div>
          </div>
          <section class="platform-owner-list" aria-label="Owner access">
            <h4>Owners with access</h4>
            ${
              Array.isArray(restaurant.owners) && restaurant.owners.length
                ? `<ul>${restaurant.owners
                    .map(
                      (owner) => `
                        <li>
                          <span>${escapeHtml(owner.fullName)} · ${escapeHtml(owner.email)}</span>
                          <button
                            class="btn btn-danger remove-owner-access"
                            type="button"
                            data-id="${escapeHtml(restaurant.id)}"
                            data-membership-id="${escapeHtml(owner.membershipId)}"
                            aria-label="Remove ${escapeHtml(owner.email)} from ${escapeHtml(restaurant.name)}"
                          >Remove access</button>
                        </li>`,
                    )
                    .join("")}</ul>`
                : '<p class="muted">No active owner access.</p>'
            }
          </section>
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
    showMessage(
      resultElement,
      "This email already has an account and was added as an owner. They can sign in now.",
    );
    return;
  }

  const message = document.createElement("span");
  message.textContent = result.emailSent
    ? `Invitation email sent to ${result.invitation.email}. Backup link: `
    : result.emailIssue === "delivery_failed"
      ? `Invitation created, but email delivery failed for ${result.invitation.email}. Check Gmail SMTP settings or share this link manually: `
      : `Gmail SMTP is not configured. Invitation created for ${result.invitation.email}; share this link manually: `;
  resultElement.classList.toggle("error", !result.emailSent);
  const link = document.createElement("a");
  link.href = `/invite.html?slug=${encodeURIComponent(restaurant.slug)}&token=${encodeURIComponent(result.invitation.token)}`;
  link.textContent = result.emailSent
    ? "Open backup invitation link"
    : "Open invitation link";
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

container.addEventListener("click", async (event) => {
  const deleteButton = event.target.closest(".delete-restaurant");
  if (deleteButton) {
    const restaurant = restaurants.find(
      (item) => item.id === deleteButton.dataset.id,
    );
    if (!restaurant) return;

    const confirmed = await confirmDialog({
      title: `Permanently delete ${restaurant.name}?`,
      message:
        "This permanently deletes the café, menu, tables, invitations, memberships and all order/payment history. Owner and staff Reservini accounts remain, but lose access to this café. This cannot be undone.",
      danger: true,
    });
    if (!confirmed) return;

    deleteButton.disabled = true;
    try {
      await api.del(`/admin/restaurants/${encodeURIComponent(restaurant.id)}`);
      showToast(
        `${restaurant.name} and its data were permanently deleted`,
        "success",
      );
      await loadRestaurants();
    } catch (err) {
      showToast(err.message || "Failed to delete restaurant", "error");
      await loadRestaurants();
    }
    return;
  }

  const removeOwnerButton = event.target.closest(".remove-owner-access");
  if (removeOwnerButton) {
    const restaurant = restaurants.find(
      (item) => item.id === removeOwnerButton.dataset.id,
    );
    const owner = restaurant?.owners?.find(
      (item) => item.membershipId === removeOwnerButton.dataset.membershipId,
    );
    if (!restaurant || !owner) return;

    const confirmed = await confirmDialog({
      title: `Remove ${owner.email} from ${restaurant.name}?`,
      message:
        "They will lose access to this café only. Their Reservini account and order history stay. The last active owner cannot be removed; invite another owner first.",
      danger: true,
    });
    if (!confirmed) return;

    removeOwnerButton.disabled = true;
    try {
      await api.patch(
        `/admin/restaurants/${encodeURIComponent(restaurant.id)}/owners/${encodeURIComponent(owner.membershipId)}`,
        { active: false },
      );
      showToast(
        `${owner.email} no longer has access to ${restaurant.name}`,
        "success",
      );
      await loadRestaurants();
    } catch (err) {
      showToast(err.message || "Failed to remove owner access", "error");
      await loadRestaurants();
    }
    return;
  }

  const button = event.target.closest(".archive-restaurant");
  if (!button) return;
  const restaurant = restaurants.find((item) => item.id === button.dataset.id);
  if (!restaurant) return;

  const confirmed = await confirmDialog({
    title: `Archive ${restaurant.name}?`,
    message:
      "This suspends the restaurant and hides it from its owner's dashboard. Existing menu, members and order history are preserved. You can reactivate it later from Restaurant status.",
    danger: true,
  });
  if (!confirmed) return;

  button.disabled = true;
  try {
    await api.patch(`/admin/restaurants/${encodeURIComponent(restaurant.id)}`, {
      status: "suspended",
    });
    showToast("Restaurant archived; data preserved", "success");
    await loadRestaurants();
  } catch (err) {
    showToast(err.message || "Failed to archive restaurant", "error");
    await loadRestaurants();
  }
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

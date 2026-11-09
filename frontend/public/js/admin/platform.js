// Platform admin dashboard — list and manage all restaurants.
import { api } from '/js/core/api.js';
import { showToast } from '/js/core/ui.js';

const container = document.getElementById('restaurantsContainer');
const error = document.getElementById('error');

async function loadRestaurants() {
  try {
    const data = await api.get('/admin/restaurants');
    const restaurants = data.restaurants || [];

    if (!restaurants.length) {
      container.innerHTML = '<div class="empty-state">No restaurants found.</div>';
      return;
    }

    container.innerHTML = restaurants.map((r) => `
      <div class="restaurant-card">
        <div class="member-info">
          <div class="member-name">${escapeHtml(r.name)}</div>
          <div class="member-role">${r.slug}</div>
          <div style="font-size:0.8rem; color:#6b7280;">Status: ${r.status} · Members: ${r.member_count || 0}</div>
        </div>
        <div class="member-actions">
          <select class="status-select" data-id="${r.id}" data-status="${r.status}">
            <option value="active" ${r.status === 'active' ? 'selected' : ''}>Active</option>
            <option value="suspended" ${r.status === 'suspended' ? 'selected' : ''}>Suspended</option>
            <option value="onboarding" ${r.status === 'onboarding' ? 'selected' : ''}>Onboarding</option>
          </select>
        </div>
      </div>
    `).join('');

    document.querySelectorAll('.status-select').forEach((select) => {
      select.addEventListener('change', (e) => {
        const id = e.target.dataset.id;
        const status = e.target.value;
        updateRestaurantStatus(id, status);
      });
    });
  } catch (err) {
    error.textContent = err.message || 'Failed to load restaurants.';
    error.style.display = 'block';
    showToast(err.message || 'Failed to load restaurants', 'error');
  }
}

async function updateRestaurantStatus(id, status) {
  try {
    await api.patch(`/admin/restaurants/${id}`, { status });
    showToast(`Restaurant status updated to ${status}`, 'success');
    loadRestaurants();
  } catch (err) {
    showToast(err.message || 'Failed to update status', 'error');
    loadRestaurants();
  }
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text ?? '';
  return div.innerHTML;
}

document.getElementById('logoutBtn').addEventListener('click', async (e) => {
  e.preventDefault();
  await api.post('/auth/logout');
  window.location.href = '/login.html';
});

loadRestaurants();

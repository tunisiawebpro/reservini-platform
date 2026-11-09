import { api } from '/js/core/api.js';
import { myRestaurants, logout } from '/js/core/auth.js';
import { showToast } from '/js/core/ui.js';

document.getElementById('logoutBtn').addEventListener('click', async (e) => {
  e.preventDefault();
  await logout();
  window.location.href = '/login.html';
});

const container = document.getElementById('restaurants');
const error = document.getElementById('error');

// Check if the user is a platform admin
try {
  const me = await api.get('/auth/me');
  if (me.user?.isPlatformAdmin) {
    container.innerHTML = `
      <div class="restaurant-card">
        <div class="restaurant-info">
          <h3>Platform Administration</h3>
          <p>Manage all restaurants on the platform</p>
        </div>
        <a href="/admin/platform.html" class="btn btn-primary">Go to Admin</a>
      </div>
    `;
  }
} catch {
  // Not authenticated or error, fall through to regular restaurant list
}

try {
  const data = await myRestaurants();
  const restaurants = data.restaurants || [];
  if (!restaurants.length && !container.innerHTML.includes('Platform Administration')) {
    container.innerHTML = '<div class="empty-state">No restaurants found. Ask an owner to invite you.</div>';
  } else if (restaurants.length) {
    const existing = container.innerHTML;
    container.innerHTML = existing + restaurants.map((r) => `
      <div class="restaurant-card">
        <div class="restaurant-info">
          <h3>${escapeHtml(r.name)}</h3>
          <p>Slug: ${r.slug} &nbsp;•&nbsp; Role: ${r.role}</p>
        </div>
        <a href="/kitchen.html?slug=${encodeURIComponent(r.slug)}" class="btn btn-primary">Cuisine / commandes</a> <a href="/history.html?slug=${encodeURIComponent(r.slug)}" class="btn btn-ghost">Historique</a> <a href="/admin/menu.html?slug=${encodeURIComponent(r.slug)}" class="btn btn-ghost">Menu</a> <a href="/admin/tables.html?slug=${encodeURIComponent(r.slug)}" class="btn btn-ghost">Tables et QR</a> <a href="/orders.html?slug=${encodeURIComponent(r.slug)}" class="btn btn-ghost">Open orders</a>
      </div>
    `).join('');
  }
} catch (err) {
  error.textContent = err.message || 'Failed to load restaurants.';
  error.style.display = 'block';
  showToast(err.message || 'Failed to load restaurants', 'error');
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text ?? '';
  return div.innerHTML;
}
  

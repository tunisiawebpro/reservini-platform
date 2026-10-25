// Customer menu page — browse menu, add to cart, checkout.
import { api } from '/js/core/api.js';
import { formatMoney, showToast, escapeHtml } from '/js/core/ui.js';

const params = new URLSearchParams(location.search);
const slug = params.get('slug') || '';

const menuContainer = document.getElementById('menuContainer');
const restaurantHeader = document.getElementById('restaurantHeader');
const cartCountEl = document.getElementById('cartCount');
const cartTotalEl = document.getElementById('cartTotal');
const cartItemsEl = document.getElementById('cartItems');
const cartDrawer = document.getElementById('cartDrawer');
const checkoutBtn = document.getElementById('checkoutBtn');
const closeCartBtn = document.getElementById('closeCart');
const cartLink = document.getElementById('cartLink');

let cart = [];

async function loadMenu() {
  try {
    const data = await api.get(`/public/restaurants/${encodeURIComponent(slug)}/menu`);
    const { restaurant, categories } = data;

    restaurantHeader.innerHTML = `
      <div style="display:flex; align-items:center; gap:1rem; margin-bottom:1.5rem;">
        <div style="font-size:1.5rem;">🍽️</div>
        <div>
          <h1 style="margin:0; font-size:1.5rem;">${escapeHtml(restaurant.name)}</h1>
          <p style="margin:0; color:#6b7280; font-size:0.9rem;">Slug: ${escapeHtml(restaurant.slug)}</p>
        </div>
      </div>
    `;

    if (!categories || !categories.length) {
      menuContainer.innerHTML = '<div class="empty-state">No menu items available.</div>';
      return;
    }

    menuContainer.innerHTML = categories.map((cat) => `
      <div class="category-section">
        <h2 class="category-title">${escapeHtml(cat.name)}</h2>
        <div class="menu-grid">
          ${cat.products.map((p) => buildProductCard(cat.id, p)).join('')}
        </div>
function buildProductCard(catId, p) {
  const optionGroupsHtml = p.optionGroups && p.optionGroups.length
    ? `
      <div class="option-group">
        ${p.optionGroups.map((g) => `
          <div>
            <span class="option-group-label">${escapeHtml(g.name)}</span>
            <div class="option-list">
              ${g.options.map((o) => `
                <label class="option-item">
                  <input type="${g.maxSelect > 1 ? 'checkbox' : 'radio'}" name="opts-${p.id}-${g.id}" value="${escapeHtml(o.id)}" data-price-delta="${escapeHtml(o.price_delta)}" data-option-name="${escapeHtml(o.name)}" data-group-name="${escapeHtml(g.name)}" ${(g.minSelect || 0) >= 1 && g.maxSelect === 1 ? 'checked' : ''} ${!o.available ? 'disabled' : ''}>
                  <span class="option-name">${escapeHtml(o.name)}</span>
                  <span class="option-price">${o.available ? '+' + formatMoney(o.price_delta) : 'Unavailable'}</span>
                </label>
              `).join('')}
            </div>
          </div>
        `).join('')}
      </div>
    `
    : '';

  return `
    <div class="product-card" data-product-id="${escapeHtml(p.id)}" data-product-name="${escapeHtml(p.name)}" data-price="${escapeHtml(p.price)}">
      <div class="product-name">${escapeHtml(p.name)}</div>
      ${p.description ? `<div class="product-desc">${escapeHtml(p.description)}</div>` : ''}
      <div class="product-price">${formatMoney(p.price)}</div>
      ${optionGroupsHtml}
      <button class="btn btn-primary btn-add" data-product-id="${escapeHtml(p.id)}">Add to cart</button>
    </div>
  `;
}

function wireAddButtons() {
  document.querySelectorAll('.btn-add').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      const card = e.target.closest('.product-card');
      const productId = card.dataset.productId;
      const productName = card.dataset.productName;
      const price = card.dataset.price;

      const options = [];
      card.querySelectorAll('input:checked').forEach((input) => {
        if (!input.disabled) {
          options.push({
            optionId: input.value,
            groupName: input.dataset.groupName,
            optionName: input.dataset.optionName,
            priceDelta: input.dataset.priceDelta,
          });
        }
      });

      addToCart({ productId, productName, price, quantity: 1, options });
    });
function removeFromCart(index) {
  cart.splice(index, 1);
  updateCartUI();
}

function changeQuantity(index, delta) {
  cart[index].quantity += delta;
  if (cart[index].quantity < 1) cart[index].quantity = 1;
  updateCartUI();
}

function updateCartUI() {
  cartCountEl.textContent = cart.reduce((sum, c) => sum + c.quantity, 0);

  let total = 0n;
  cartItemsEl.innerHTML = cart.map((c, i) => {
    const optionsDelta = c.options.reduce((sum, o) => sum + BigInt(o.priceDelta || 0), 0n);
    const itemTotal = (BigInt(c.price) + optionsDelta) * BigInt(c.quantity);
    total += itemTotal;
    return `
      <div class="cart-item">
        <div class="cart-item-info">
          <div class="cart-item-name">${escapeHtml(c.productName)} × ${c.quantity}</div>
          ${c.options.length ? `<div class="cart-item-options">${c.options.map((o) => `${escapeHtml(o.groupName)}: ${escapeHtml(o.optionName)}`).join(', ')}</div>` : ''}
        </div>
        <div style="display:flex; align-items:center; gap:0.5rem;">
          <div class="cart-item-qty">
            <button onclick="changeQuantity(${i}, -1)">−</button>
            <span>${c.quantity}</span>
            <button onclick="changeQuantity(${i}, 1)">+</button>
          </div>
          <button class="cart-item-remove" onclick="removeFromCart(${i})">✕</button>
        </div>
        <div class="cart-item-price">${formatMoney(itemTotal)}</div>
      </div>
    `;
  }).join('');

  cartTotalEl.textContent = formatMoney(total);
  checkoutBtn.disabled = cart.length === 0;
}

function openCart() {
  cartDrawer.classList.add('open');
}

function closeCart() {
  cartDrawer.classList.remove('open');
}

window.changeQuantity = changeQuantity;
window.removeFromCart = removeFromCart;

closeCartBtn.addEventListener('click', closeCart);
cartLink.addEventListener('click', (e) => {
  e.preventDefault();
  if (cart.length > 0) openCart();
});

checkoutBtn.addEventListener('click', () => {
  if (cart.length === 0) return;
  sessionStorage.setItem('cart', JSON.stringify(cart));
  sessionStorage.setItem('restaurantSlug', slug);
  window.location.href = '/customer/order.html';
});

loadMenu();

  });
}

function addToCart(item) {
  const existing = cart.find((c) => c.productId === item.productId && JSON.stringify(c.options) === JSON.stringify(item.options));
  if (existing) {
    existing.quantity += 1;
  } else {
    cart.push(item);
  }
  updateCartUI();
  showToast(`${escapeHtml(item.productName)} added to cart`, 'success');
  openCart();
}

      </div>
    `).join('');

    wireAddButtons();
  } catch (err) {
    menuContainer.innerHTML = '<div class="empty-state">Failed to load menu.</div>';
    showToast(err.message || 'Failed to load menu', 'error');
  }
}

// Customer menu: browse, search, pick options, fill the cart, go to checkout.
import { initLocale, setLocale, getLocale, t } from '/js/core/i18n.js';
import { enableRipples, reveal, toast } from '/js/core/motion.js';
import { escapeHtml } from '/js/core/ui.js';
import { venueFromLocation } from '/js/customer/venue.js';
import { formatMoney, fromMillimes, lineTotal, toMillimes } from '/js/core/money.js';

const params = new URLSearchParams(location.search);
const slug = venueFromLocation(location.pathname, location.search);
const $ = (id) => document.getElementById(id);
const BUSINESS = { restaurant: 'Restaurant', cafe: 'Café', lounge: 'Lounge', snack: 'Snack', bakery: 'Boulangerie', other: '' };

let venue = null;
let categories = [];
let cart = [];
try { cart = JSON.parse(sessionStorage.getItem('cart') || '[]'); } catch { cart = []; }
if (params.get('table')) sessionStorage.setItem('tableToken', params.get('table'));

const money = (m) => formatMoney(m, venue?.currency ?? 'TND', getLocale());
const optionIds = (item) => item.options.map((o) => o.optionId).sort().join(',');

function saveCart() {
  sessionStorage.setItem('cart', JSON.stringify(cart));
  sessionStorage.setItem('restaurantSlug', slug);
}

function applyBrand(v) {
  if (/^#[0-9a-fA-F]{6}$/.test(v.brandColor ?? '')) document.documentElement.style.setProperty('--venue', v.brandColor);
  document.title = `${v.name} — Menu`;
  $('venueName').textContent = v.name;
  const cover = $('cover');
  if (/^https:\/\//.test(v.coverUrl ?? '')) { cover.style.backgroundImage = `linear-gradient(rgb(0 0 0 / .35), rgb(0 0 0 / .5)), url("${encodeURI(v.coverUrl)}")`; cover.classList.add('has-img'); }
  const logo = /^https:\/\//.test(v.logoUrl ?? '') ? `<img class="logo" alt="" src="${escapeHtml(v.logoUrl)}">` : '';
  $('venueHead').innerHTML = `<div class="venue reveal">${logo}<div><h1 style="margin:0">${escapeHtml(v.name)}</h1>
    <p style="margin:4px 0 0">${[BUSINESS[v.businessType], v.tagline].filter(Boolean).map(escapeHtml).join(' · ')}</p></div></div>`;
  if (v.acceptingOrders === false) { const b = $('closedBanner'); b.hidden = false; b.innerHTML = `<div class="banner">${escapeHtml(t('menu.closed'))}</div>`; }
}

function renderMenu() {
  const q = $('search').value.trim().toLowerCase();
  const cats = categories
    .map((c) => ({ ...c, products: c.products.filter((p) => !q || `${p.name} ${p.description ?? ''}`.toLowerCase().includes(q)) }))
    .filter((c) => c.products.length);
  $('chips').innerHTML = cats.map((c) => `<button class="chip" data-cat="${escapeHtml(c.id)}">${escapeHtml(c.name)}</button>`).join('');
  $('menu').innerHTML = cats.length
    ? cats.map((c) => `<section class="cat" id="cat-${escapeHtml(c.id)}"><h2 class="reveal">${escapeHtml(c.name)}</h2><div class="grid">${c.products.map((p) => card(p)).join('')}</div></section>`).join('')
    : `<div class="empty"><span class="icon">🔎</span>${escapeHtml(t('cart.empty'))}</div>`;
  reveal($('menu'));
}

function card(p) {
  const off = !p.available || venue.acceptingOrders === false;
  return `<article class="card lift pcard reveal ${off ? 'off' : ''}">${p.imageUrl ? `<img class="pimg" src="${escapeHtml(p.imageUrl)}" alt="" loading="lazy" width="400" height="300">` : ''}<h3 style="margin:0">${escapeHtml(p.name)}</h3>
    ${p.description ? `<p class="desc">${escapeHtml(p.description)}</p>` : ''}
    <div class="price">${money(toMillimes(p.price))}</div>
    <button class="btn" data-add="${escapeHtml(p.id)}" ${off ? 'disabled' : ''}>${escapeHtml(p.available ? t('cart.add') : t('menu.unavailable'))}</button></article>`;
}

const findProduct = (id) => categories.flatMap((c) => c.products).find((p) => p.id === id);

function addItem(p, options) {
  const item = { productId: p.id, productName: p.name, price: p.price, quantity: 1, options };
  const same = cart.find((c) => c.productId === p.id && optionIds(c) === optionIds(item));
  if (same) same.quantity = Math.min(99, same.quantity + 1); else cart.push(item);
  saveCart(); renderCart();
  const badge = $('cartCount'); badge.classList.remove('bump'); void badge.offsetWidth; badge.classList.add('bump');
  toast(`${p.name} ✓`, 'ok');
}

function pickOptions(p) {
  const dlg = Object.assign(document.createElement('dialog'), { className: 'dlg' });
  const groups = p.optionGroups.map((g) => `<fieldset style="border:0;padding:0;margin:0 0 12px" data-g="${escapeHtml(g.id)}">
    <legend><strong>${escapeHtml(g.name)}</strong>${g.minSelect ? ` <span class="muted">· ${escapeHtml(t('opt.required'))}</span>` : ''}</legend>
    ${g.options.map((o) => `<div class="opt"><label><input type="${g.maxSelect > 1 ? 'checkbox' : 'radio'}" name="g-${escapeHtml(g.id)}" value="${escapeHtml(o.id)}" ${o.available ? '' : 'disabled'}>
      ${escapeHtml(o.name)}${o.available ? '' : ` <span class="muted">(${escapeHtml(t('menu.unavailable'))})</span>`}</label><span class="muted">${toMillimes(o.priceDelta) ? '+' + money(toMillimes(o.priceDelta)) : ''}</span></div>`).join('')}
    <div class="gerr"></div></fieldset>`).join('');
  dlg.innerHTML = `<h3></h3>${groups}<div class="row" style="justify-content:flex-end"><button class="btn btn-ghost" value="x">${escapeHtml(t('common.cancel'))}</button><button class="btn" value="ok">${escapeHtml(t('opt.add'))}</button></div>`;
  dlg.querySelector('h3').textContent = p.name;
  dlg.addEventListener('change', (e) => {
    const fs = e.target.closest('fieldset'); const g = p.optionGroups.find((x) => x.id === fs.dataset.g);
    if (e.target.type === 'checkbox' && fs.querySelectorAll('input:checked').length > g.maxSelect) e.target.checked = false;
  });
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg) return dlg.close();
    const b = e.target.closest('button'); if (!b) return;
    if (b.value !== 'ok') return dlg.close();
    const chosen = []; let valid = true;
    for (const g of p.optionGroups) {
      const fs = dlg.querySelector(`[data-g="${CSS.escape(g.id)}"]`);
      const picks = [...fs.querySelectorAll('input:checked')];
      fs.querySelector('.gerr').textContent = picks.length < g.minSelect ? t('opt.required') : '';
      if (picks.length < g.minSelect) valid = false;
      picks.forEach((i) => { const o = g.options.find((x) => x.id === i.value); chosen.push({ optionId: o.id, groupName: g.name, optionName: o.name, priceDelta: o.priceDelta }); });
    }
    if (valid) { addItem(p, chosen); dlg.close(); }
  });
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg); dlg.showModal();
}

function renderCart() {
  $('cartCount').textContent = String(cart.reduce((s, c) => s + c.quantity, 0));
  const total = cart.reduce((s, c) => s + lineTotal(c), 0n);
  $('cartTotal').textContent = money(total);
  $('checkout').disabled = !cart.length || venue?.acceptingOrders === false;
  $('cartItems').innerHTML = cart.length ? cart.map((c, i) => `<div class="line"><div><strong>${escapeHtml(c.productName)}</strong>
    ${c.options.length ? `<div class="muted" style="font-size:.85rem">${c.options.map((o) => escapeHtml(o.optionName)).join(', ')}</div>` : ''}</div>
    <strong>${money(lineTotal(c))}</strong>
    <div class="qty"><button data-q="${i}" data-d="-1" aria-label="-">−</button><span>${c.quantity}</span><button data-q="${i}" data-d="1" aria-label="+">+</button></div>
    <button class="btn btn-ghost sm" data-rm="${i}" style="justify-self:end">✕</button></div>`).join('')
    : `<div class="empty"><span class="icon">☕</span>${escapeHtml(t('cart.empty'))}</div>`;
}

function toggleDrawer(open) {
  $('drawer').classList.toggle('open', open); $('drawer').setAttribute('aria-hidden', String(!open)); $('scrim').hidden = !open;
}

document.addEventListener('click', (e) => {
  const add = e.target.closest('[data-add]'); const chip = e.target.closest('[data-cat]');
  const q = e.target.closest('[data-q]'); const rm = e.target.closest('[data-rm]');
  if (add) { const p = findProduct(add.dataset.add); if (p.optionGroups.length) pickOptions(p); else addItem(p, []); }
  else if (chip) { document.getElementById(`cat-${chip.dataset.cat}`)?.scrollIntoView({ behavior: 'smooth' }); document.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c === chip)); }
  else if (q) { const c = cart[Number(q.dataset.q)]; c.quantity = Math.max(1, Math.min(99, c.quantity + Number(q.dataset.d))); saveCart(); renderCart(); }
  else if (rm) { cart.splice(Number(rm.dataset.rm), 1); saveCart(); renderCart(); }
});
$('cartBtn').addEventListener('click', () => toggleDrawer(true));
$('closeCart').addEventListener('click', () => toggleDrawer(false));
$('scrim').addEventListener('click', () => toggleDrawer(false));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') toggleDrawer(false); });
$('checkout').addEventListener('click', () => { if (cart.length) { saveCart(); location.href = '/customer/order.html'; } });
$('search').addEventListener('input', renderMenu);
document.querySelectorAll('[data-lang]').forEach((b) => b.addEventListener('click', () => {
  setLocale(b.dataset.lang); $('search').placeholder = t('menu.search'); if (venue) { renderMenu(); renderCart(); }
}));

function showProblem(missing) {
  $('menu').innerHTML = `<div class="empty"><span class="icon">😕</span>${missing ? 'Cet établissement n’existe pas ou n’est pas encore ouvert.<br>Vérifiez le lien ou rescannez le QR.' : escapeHtml(t('menu.unavailable'))}<p><a class="btn btn-soft" href="/">Retour à l’accueil</a></p></div>`;
}

async function load() {
  // A short link with a wrong code says so; a page opened with no code at all goes to the home page.
  if (!slug) { if (location.pathname.startsWith('/r/')) showProblem(true); else location.replace('/'); return; }
  initLocale(); enableRipples(); $('search').placeholder = t('menu.search');
  try {
    const res = await fetch(`/api/v1/public/restaurants/${encodeURIComponent(slug)}/menu`);
    if (!res.ok) throw new Error(String(res.status));
    const data = await res.json();
    venue = data.restaurant; categories = data.categories;
    if (!params.get('lang') && venue.locale) { /* keep the visitor's saved language; venue locale is only the default */ }
    applyBrand(venue); renderMenu(); renderCart(); reveal();
  } catch (err) {
    showProblem(err.message === '404');
  }
}
load();

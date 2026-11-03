// Printable sheet: one card per table with a QR code to stick on it.
import { api } from '/js/core/api.js';
import { escapeHtml } from '/js/core/ui.js';
import { toast } from '/js/core/motion.js';

const params = new URLSearchParams(location.search);
const slug = params.get('slug') || '';
const only = params.get('id');
const base = `/restaurants/${encodeURIComponent(slug)}`;

document.getElementById('print').addEventListener('click', () => window.print());
document.getElementById('back').href = `/admin/tables.html?slug=${encodeURIComponent(slug)}`;

(async function start() {
  try {
    const [{ restaurants }, { tables }] = await Promise.all([api.get('/restaurants'), api.get(`${base}/tables`)]);
    const venue = restaurants.find((r) => r.slug === slug)?.name ?? '';
    const list = only ? tables.filter((t) => t.id === only) : tables;
    document.title = `QR des tables — ${venue}`;
    document.getElementById('sheet').innerHTML = list.length
      ? list.map((t) => `<section class="qrcard"><div class="venue">${escapeHtml(venue)}</div><div class="cta">Scannez pour commander</div>
          <img src="/api/v1${base}/tables/${encodeURIComponent(t.id)}/qr.svg?v=${encodeURIComponent(t.tokenRotatedAt ?? '0')}" alt="QR de la table ${escapeHtml(t.label)}">
          <div class="label">${escapeHtml(t.label)}</div><div class="sub">Ouvrez l’appareil photo de votre téléphone</div></section>`).join('')
      : '<p class="muted" style="padding:24px">Aucune table à imprimer.</p>';
  } catch (err) { if (err.status !== 401) toast(err.message, 'bad'); }
})();

// Landing page: a customer without a QR code can type the venue code to open its menu.
import { enableRipples, reveal } from '/js/core/motion.js';

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
enableRipples();
reveal();
document.getElementById('venueForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const code = document.getElementById('code').value.trim().toLowerCase();
  const err = document.getElementById('codeError');
  if (!code || code.length > 60 || !SLUG.test(code)) {
    err.textContent = 'Entrez le code de l’établissement (lettres, chiffres et tirets).';
    document.getElementById('code').setAttribute('aria-invalid', 'true');
    return;
  }
  location.href = `/r/${encodeURIComponent(code)}`;
});

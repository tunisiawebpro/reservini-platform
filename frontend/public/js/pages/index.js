import { api } from '/js/core/api.js';
import { showToast } from '/js/core/ui.js';

const form = document.getElementById('loginForm');
const error = document.getElementById('error');
const btn = document.getElementById('loginBtn');

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  error.style.display = 'none';
  setLoading(btn, true);
  try {
    await api.post('/auth/login', {
      email: document.getElementById('email').value,
      password: document.getElementById('password').value,
    });
    window.location.href = '/dashboard.html';
  } catch (err) {
    error.textContent = err.message || 'Login failed. Please try again.';
    error.style.display = 'block';
    showToast(err.message || 'Login failed', 'error');
  } finally {
    setLoading(btn, false);
  }
});

function setLoading(el, loading) {
  if (!el) return;
  if (loading) {
    el.disabled = true;
    el.textContent = 'Signing in…';
  } else {
    el.disabled = false;
    el.textContent = 'Sign in';
  }
}
  

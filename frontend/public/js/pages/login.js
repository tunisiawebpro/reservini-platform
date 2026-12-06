import { api } from "/js/core/api.js";
import { enableRipples } from "/js/core/motion.js";
import { renderPlatformCredit } from "/js/core/restaurantBranding.js";

const form = document.getElementById("loginForm");
const error = document.getElementById("error");
const btn = document.getElementById("loginBtn");
enableRipples();
renderPlatformCredit();

api
  .get("/auth/me")
  .then(() => location.replace("/dashboard.html"))
  .catch((err) => {
    if (err.status !== 401) {
      error.textContent =
        "Impossible de vérifier la session. Vous pouvez tout de même vous connecter.";
      error.style.display = "block";
    }
  });

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  error.style.display = "none";
  btn.classList.add("is-loading");
  btn.disabled = true;
  try {
    await api.post("/auth/login", {
      email: document.getElementById("email").value,
      password: document.getElementById("password").value,
      rememberMe: document.getElementById("rememberMe").checked,
    });
    location.href = "/dashboard.html";
  } catch (err) {
    error.textContent =
      err.status === 429
        ? "Trop de tentatives. Réessayez dans quelques minutes."
        : err.status === 401
          ? "Email ou mot de passe incorrect."
          : err.message || "Connexion impossible.";
    error.style.display = "block";
  } finally {
    btn.classList.remove("is-loading");
    btn.disabled = false;
  }
});

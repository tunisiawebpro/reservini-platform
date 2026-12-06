import { api } from "/js/core/api.js";
import { renderPlatformCredit } from "/js/core/restaurantBranding.js";

renderPlatformCredit();

const params = new URLSearchParams(location.search);
const slug = params.get("slug") || "";
const token = params.get("token") || "";
const message = document.getElementById("message");
const error = document.getElementById("error");
const registerForm = document.getElementById("registerForm");
const loginForm = document.getElementById("loginForm");
const registerTab = document.getElementById("registerTab");
const loginTab = document.getElementById("loginTab");

document.getElementById("invitationVenue").textContent = slug
  ? `Invitation pour ${slug}`
  : "";

function showMessage(element, text) {
  element.textContent = text;
  element.hidden = false;
}

function setMode(mode) {
  const registering = mode === "register";
  registerForm.hidden = !registering;
  loginForm.hidden = registering;
  registerTab.classList.toggle("btn-ghost", !registering);
  loginTab.classList.toggle("btn-ghost", registering);
  error.hidden = true;
  message.hidden = true;
}

function ensureInvitation() {
  if (slug && token.length >= 32 && token.length <= 100) return true;
  showMessage(error, "Ce lien d’invitation est incomplet ou invalide.");
  registerTab.disabled = true;
  loginTab.disabled = true;
  registerForm.hidden = true;
  loginForm.hidden = true;
  return false;
}

async function signIn(email, password, rememberMe) {
  try {
    await api.post("/auth/login", { email, password, rememberMe });
    return true;
  } catch (err) {
    if (err.status === 401) {
      showMessage(error, "Adresse e-mail ou mot de passe incorrect.");
      return false;
    }
    throw err;
  }
}

registerTab.addEventListener("click", () => setMode("register"));
loginTab.addEventListener("click", () => setMode("login"));

registerForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!ensureInvitation()) return;
  const button = document.getElementById("registerBtn");
  const form = new FormData(registerForm);
  const email = String(form.get("email")).trim();
  const password = String(form.get("password"));
  const rememberMe = form.get("rememberMe") === "on";
  let accountCreated = false;
  button.disabled = true;
  error.hidden = true;
  message.hidden = true;
  try {
    await api.post(
      `/restaurants/${encodeURIComponent(slug)}/team/invitations/register`,
      {
        token,
        email,
        fullName: String(form.get("fullName")).trim(),
        password,
      },
    );
    accountCreated = true;
    if (!(await signIn(email, password, rememberMe))) {
      setMode("login");
      document.getElementById("loginEmail").value = email;
      showMessage(
        message,
        "Votre compte est créé. Connectez-vous pour continuer.",
      );
      return;
    }
    window.location.href = `/dashboard.html?slug=${encodeURIComponent(slug)}`;
  } catch (err) {
    if (err.code === "account_exists") {
      setMode("login");
      document.getElementById("loginEmail").value = email;
      showMessage(
        message,
        "Cette adresse a déjà un compte. Connectez-vous pour accepter l’invitation.",
      );
    } else {
      if (accountCreated) {
        setMode("login");
        document.getElementById("loginEmail").value = email;
        showMessage(
          error,
          "Votre compte est créé, mais la connexion automatique a échoué. Connectez-vous pour continuer.",
        );
      } else {
        showMessage(error, err.message || "Impossible de créer votre compte.");
      }
    }
  } finally {
    button.disabled = false;
  }
});

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!ensureInvitation()) return;
  const button = document.getElementById("acceptBtn");
  const form = new FormData(loginForm);
  const email = String(form.get("email")).trim();
  const password = String(form.get("password"));
  const rememberMe = form.get("rememberMe") === "on";
  button.disabled = true;
  error.hidden = true;
  message.hidden = true;
  try {
    if (!(await signIn(email, password, rememberMe))) return;
    await api.post(
      `/restaurants/${encodeURIComponent(slug)}/team/invitations/accept`,
      { token },
    );
    window.location.href = `/dashboard.html?slug=${encodeURIComponent(slug)}`;
  } catch (err) {
    showMessage(
      error,
      err.message || "Impossible d’accepter cette invitation.",
    );
  } finally {
    button.disabled = false;
  }
});

ensureInvitation();

// Session helpers built on top of the API client.
import { api } from "./api.js";

export async function login(email, password) {
  return api.post("/auth/login", { email, password });
}

export async function logout() {
  try {
    await api.post("/auth/logout");
  } catch {
    // Ignore errors; we clear local state regardless.
  }
}

export async function me() {
  return api.get("/auth/me");
}

export async function myRestaurants() {
  return api.get("/restaurants");
}

export function isAuthenticated() {
  return !!document.cookie
    .split("; ")
    .find((c) => c.startsWith("session_token="));
}

export function requireAuth() {
  if (!isAuthenticated()) {
    window.location.href = "/login.html";
  }
}

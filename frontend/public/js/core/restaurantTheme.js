import { api } from "./api.js";
import {
  applyRestaurantBranding,
  renderPlatformCredit,
} from "./restaurantBranding.js";

const preset = (
  label,
  description,
  brand,
  brandStrong,
  brandSoft,
  background,
  surface,
  line,
  ink,
  muted,
  subtle,
) => ({
  label,
  description,
  brand,
  tokens: {
    "--brand": brand,
    "--brand-strong": brandStrong,
    "--brand-soft": brandSoft,
    "--venue": brand,
    "--bg": background,
    "--surface": surface,
    "--line": line,
    "--ink": ink,
    "--ink-2": muted,
    "--ink-3": subtle,
  },
});

export const RESTAURANT_THEMES = Object.freeze({
  classic: preset(
    "Classique",
    "Chaleureux et naturel",
    "#e8590c",
    "#c2410c",
    "#fff1e8",
    "#faf7f3",
    "#fffefa",
    "#ece6df",
    "#1d1b1a",
    "#5c5753",
    "#8b857f",
  ),
  sage: preset(
    "Sauge",
    "Calme et végétal",
    "#47724f",
    "#31583a",
    "#e9f2e8",
    "#f4f7f1",
    "#fffefa",
    "#e2e9dd",
    "#1e2920",
    "#59665a",
    "#849085",
  ),
  ocean: preset(
    "Océan",
    "Frais et contemporain",
    "#2f66a2",
    "#214b7d",
    "#e8f1fb",
    "#f3f7fc",
    "#ffffff",
    "#e0e8f1",
    "#1b2735",
    "#58697b",
    "#8593a2",
  ),
  berry: preset(
    "Bordeaux",
    "Élégant et affirmé",
    "#8c3d56",
    "#68283e",
    "#f7eaf0",
    "#faf4f6",
    "#fffdfd",
    "#eee1e6",
    "#2b2025",
    "#695a61",
    "#92858b",
  ),
});

export function normalizeRestaurantTheme(theme) {
  return Object.prototype.hasOwnProperty.call(RESTAURANT_THEMES, theme)
    ? theme
    : "classic";
}

export function applyRestaurantTheme(theme, target = document.documentElement) {
  const key = normalizeRestaurantTheme(theme);
  const selected = RESTAURANT_THEMES[key];
  for (const [property, value] of Object.entries(selected.tokens)) {
    target.style.setProperty(property, value);
  }
  target.dataset.restaurantTheme = key;
  if (target === document.documentElement && document.body) {
    document.body.classList.add("restaurant-themed");
  }
  return key;
}

export async function loadRestaurantTheme(slug) {
  renderPlatformCredit();
  if (!slug) throw new Error("A restaurant is required to load its theme.");
  const { restaurant, settings } = await api.get(
    `/restaurants/${encodeURIComponent(slug)}/settings`,
  );
  if (!settings || typeof settings.theme !== "string") {
    throw new Error("The restaurant theme could not be loaded.");
  }
  applyRestaurantBranding({
    name: restaurant?.name,
    logoUrl: settings.logoUrl,
  });
  return applyRestaurantTheme(settings.theme);
}

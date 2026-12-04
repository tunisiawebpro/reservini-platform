import { afterEach, describe, expect, it } from "vitest";
import {
  applyRestaurantTheme,
  normalizeRestaurantTheme,
  RESTAURANT_THEMES,
} from "../public/js/core/restaurantTheme.js";

describe("restaurant themes", () => {
  afterEach(() => {
    document.documentElement.style.cssText = "";
    delete document.documentElement.dataset.restaurantTheme;
    document.body.classList.remove("restaurant-themed");
  });

  it("applies a valid preset and safely defaults unknown keys", () => {
    expect(Object.keys(RESTAURANT_THEMES)).toEqual([
      "classic",
      "sage",
      "ocean",
      "berry",
    ]);
    expect(applyRestaurantTheme("sage")).toBe("sage");
    expect(document.documentElement.dataset.restaurantTheme).toBe("sage");
    expect(document.documentElement.style.getPropertyValue("--brand")).toBe(
      "#47724f",
    );
    expect(document.body.classList.contains("restaurant-themed")).toBe(true);

    expect(normalizeRestaurantTheme("neon")).toBe("classic");
    expect(applyRestaurantTheme("neon")).toBe("classic");
    expect(document.documentElement.style.getPropertyValue("--brand")).toBe(
      "#e8590c",
    );
  });

  it("applies a restaurant palette to a single dashboard card", () => {
    const card = document.createElement("article");
    expect(applyRestaurantTheme("ocean", card)).toBe("ocean");
    expect(card.dataset.restaurantTheme).toBe("ocean");
    expect(card.style.getPropertyValue("--brand")).toBe("#2f66a2");
    expect(document.body.classList.contains("restaurant-themed")).toBe(false);
  });
});

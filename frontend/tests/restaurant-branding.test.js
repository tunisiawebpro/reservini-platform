import { afterEach, describe, expect, it } from "vitest";
import {
  applyRestaurantBranding,
  normalizeRestaurantLogoUrl,
  renderPlatformCredit,
} from "../public/js/core/restaurantBranding.js";

describe("restaurant branding", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("uses text nodes for restaurant names and ignores unsafe logo URLs", () => {
    const brand = document.createElement("a");
    brand.dataset.restaurantBrand = "";
    document.body.append(brand);

    applyRestaurantBranding({
      name: "<script>alert(1)</script>",
      logoUrl: "javascript:alert(1)",
    });

    expect(brand.querySelector(".restaurant-brand-name").textContent).toBe(
      "<script>alert(1)</script>",
    );
    expect(brand.querySelector("img")).toBeNull();
    expect(brand.querySelector(".restaurant-brand-mark").textContent).toBe("<");
    expect(document.querySelectorAll("[data-platform-credit]")).toHaveLength(1);
  });

  it("accepts the platform's local logo URL and renders one credit footer", () => {
    const brand = document.createElement("a");
    brand.dataset.restaurantBrand = "";
    document.body.append(brand);

    const logoUrl = `/uploads/${"a".repeat(32)}.webp`;
    applyRestaurantBranding({ name: "Café du Port", logoUrl });
    renderPlatformCredit();

    expect(brand.querySelector("img").getAttribute("src")).toBe(logoUrl);
    expect(document.querySelectorAll("[data-platform-credit]")).toHaveLength(1);
  });

  it("only accepts HTTPS or managed local logo URLs", () => {
    expect(normalizeRestaurantLogoUrl("https://cdn.example/logo.png")).toBe(
      "https://cdn.example/logo.png",
    );
    expect(normalizeRestaurantLogoUrl("javascript:alert(1)")).toBe("");
  });
});

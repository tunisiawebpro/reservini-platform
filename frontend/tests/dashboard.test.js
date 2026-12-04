import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../public/js/core/api.js", () => ({
  api: {
    get: vi.fn(),
  },
}));

vi.mock("../public/js/core/auth.js", () => ({
  myRestaurants: vi.fn(),
  logout: vi.fn(),
}));

import { api } from "../public/js/core/api.js";
import { myRestaurants } from "../public/js/core/auth.js";

describe("dashboard page", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
    document.body.innerHTML = "";
  });

  it("shows a clear restaurant workspace with escaped labels and expected destinations", async () => {
    document.body.innerHTML = `
      <a id="logoutBtn"></a>
      <div id="restaurants"></div>
      <p id="restaurantCount"></p>
      <p id="error" hidden></p>
    `;
    api.get.mockResolvedValue({ user: { isPlatformAdmin: true } });
    myRestaurants.mockResolvedValue({
      restaurants: [
        {
          name: "Cafe <Central>",
          slug: "cafe-central",
          role: "owner",
          theme: "sage",
        },
      ],
    });

    await import("../public/js/pages/dashboard.js");

    const container = document.getElementById("restaurants");
    expect(container.textContent).toContain("Cafe <Central>");
    expect(container.innerHTML).toContain("Cafe &lt;Central&gt;");
    expect(
      container.querySelector(".dashboard-admin-card a").getAttribute("href"),
    ).toBe("/admin/platform.html");
    expect(
      container.querySelector(".dashboard-action-primary").getAttribute("href"),
    ).toBe("/kitchen.html?slug=cafe-central");
    expect(container.textContent).toContain("Cartes QR + NFC");
    expect(container.textContent).toContain("Propriétaire");
    expect(
      container.querySelector(".dashboard-restaurant-card").dataset
        .restaurantTheme,
    ).toBe("sage");
    expect(
      container
        .querySelector(".dashboard-restaurant-card")
        .style.getPropertyValue("--brand"),
    ).toBe("#47724f");
    expect(document.getElementById("restaurantCount").textContent).toBe(
      "1 restaurant",
    );
  });
});

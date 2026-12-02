import { afterEach, describe, expect, it, vi } from "vitest";

const tableToken = "demo-table-token-0123456789abcdef0123456789";

function setupMenu() {
  document.body.innerHTML = `
    <header>
      <a id="brandLink"><span id="brandLogo"></span><span id="brandName"></span></a>
      <div class="header-actions">
        <label><input id="search" /></label>
        <div class="language-switch"></div>
        <button id="cartBtn"></button>
      </div>
    </header>
    <main>
      <section class="venue-section">
        <div id="venueHead"><h1 id="venueName"></h1><p id="venueTagline"></p></div>
        <div id="closedBanner" hidden></div>
        <p id="tableNotice"></p>
      </section>
      <section>
        <p id="menuCount"></p>
        <nav id="categoryNav"><div id="chips"></div></nav>
        <div id="menu"></div>
      </section>
    </main>
    <div id="drawer" hidden>
      <button id="scrim"></button>
      <button id="closeCart"></button>
      <div id="cartItems"></div>
      <span id="cartCount"></span>
      <strong id="cartTotal"></strong>
      <button id="checkout"></button>
    </div>
    <button id="mobileCartBar" hidden>
      <span id="mobileCartLabel"></span>
      <span id="mobileCartCount"></span>
      <strong id="mobileCartTotal"></strong>
    </button>
  `;
}

function menuResponse() {
  return {
    restaurant: {
      name: "Café Démo",
      currency: "TND",
      locale: "fr",
      acceptingOrders: true,
      dineInEnabled: true,
    },
    categories: [
      {
        id: "drinks",
        name: "Boissons",
        products: [
          {
            id: "5de4c981-c5fd-4df4-ac9d-e401e158ac9d",
            name: "Café",
            price: "3.000",
            available: true,
            optionGroups: [],
          },
        ],
      },
    ],
  };
}

function response(ok, data, status = 200) {
  return { ok, status, json: async () => data };
}

describe("customer menu table ordering", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
    vi.unstubAllGlobals();
    sessionStorage.clear();
    localStorage.clear();
    document.body.innerHTML = "";
    history.replaceState(null, "", "/");
  });

  it("keeps the menu browsable but disables ordering without a table link", async () => {
    setupMenu();
    history.replaceState(null, "", "/r/cafe-demo");
    const fetch = vi.fn().mockResolvedValue(response(true, menuResponse()));
    vi.stubGlobal("fetch", fetch);

    await import("../public/js/customer/menu.js");

    await vi.waitFor(() =>
      expect(document.querySelector("[data-add]")).not.toBeNull(),
    );
    expect(document.getElementById("tableNotice").textContent).toContain(
      "scannez le QR code",
    );
    expect(document.querySelector("[data-add]").disabled).toBe(true);
    expect(document.getElementById("checkout").disabled).toBe(true);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("enables dine-in cart actions only after verifying a valid QR/NFC table", async () => {
    setupMenu();
    history.replaceState(
      null,
      "",
      `/r/cafe-demo?table=${encodeURIComponent(tableToken)}`,
    );
    const fetch = vi.fn((url) =>
      Promise.resolve(
        url.endsWith("/menu")
          ? response(true, menuResponse())
          : response(true, { table: { label: "T3" } }),
      ),
    );
    vi.stubGlobal("fetch", fetch);

    await import("../public/js/customer/menu.js");

    await vi.waitFor(() =>
      expect(document.querySelector("[data-add]")?.disabled).toBe(false),
    );
    expect(document.getElementById("tableNotice").textContent).toContain("T3");
    expect(sessionStorage.getItem("tableLabel")).toBe("T3");

    document.querySelector("[data-add]").click();

    expect(document.getElementById("cartCount").textContent).toBe("1");
    expect(document.getElementById("mobileCartBar").hidden).toBe(false);
    expect(document.getElementById("checkout").disabled).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("blocks ordering and clears a stale table token", async () => {
    setupMenu();
    history.replaceState(
      null,
      "",
      `/r/cafe-demo?table=${encodeURIComponent(tableToken)}`,
    );
    const fetch = vi.fn((url) =>
      Promise.resolve(
        url.endsWith("/menu")
          ? response(true, menuResponse())
          : response(false, {}, 404),
      ),
    );
    vi.stubGlobal("fetch", fetch);

    await import("../public/js/customer/menu.js");

    await vi.waitFor(() =>
      expect(document.getElementById("tableNotice").textContent).toContain(
        "Lien de table non valide",
      ),
    );
    expect(document.querySelector("[data-add]").disabled).toBe(true);
    expect(sessionStorage.getItem("tableToken")).toBeNull();
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";

const trackedOrder = {
  orderNumber: 23,
  status: "preparing",
  paymentStatus: "unpaid",
  orderType: "dine_in",
  tableLabel: "Table 2",
  currency: "TND",
  subtotal: "5.000",
  serviceCharge: "0.000",
  taxTotal: "0.000",
  total: "5.000",
  createdAt: "2026-12-04T10:30:00.000Z",
  restaurant: {
    slug: "cafe-demo",
    name: "Café Démo",
    theme: "ocean",
  },
  items: [
    {
      name: "Café crème",
      quantity: 1,
      lineTotal: "5.000",
      options: [{ group: "Taille", name: "Grand" }],
    },
  ],
};

describe("customer order tracking", () => {
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.resetModules();
    vi.unstubAllGlobals();
    localStorage.clear();
    document.body.innerHTML = "";
    document.body.classList.remove("restaurant-themed");
    document.documentElement.style.cssText = "";
    document.documentElement.removeAttribute("data-restaurant-theme");
    delete document.hidden;
    history.replaceState(null, "", "/");
  });

  it("shows a clear progress timeline, summary and tenant theme", async () => {
    vi.useFakeTimers();
    document.body.innerHTML = `
      <header><p id="liveStatus"></p></header>
      <main id="track"></main>
    `;
    history.replaceState(
      null,
      "",
      "/customer/track.html?token=public-order-token",
    );
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ order: trackedOrder }),
      }),
    );

    await import("../public/js/customer/track.js");
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    const track = document.getElementById("track");
    expect(track.textContent).toContain("Café Démo");
    expect(track.textContent).toContain("#23");
    expect(track.textContent).toContain("En préparation");
    expect(track.textContent).toContain("Récapitulatif");
    expect(track.textContent).toContain("Café crème");
    expect(track.textContent).toContain("Taille : Grand");
    expect(track.querySelectorAll(".tracking-step")).toHaveLength(5);
    expect(track.querySelector('[aria-current="step"]').textContent).toContain(
      "En préparation",
    );
    expect(document.documentElement.dataset.restaurantTheme).toBe("ocean");
    expect(document.getElementById("liveStatus").textContent).toContain(
      "automatiquement",
    );
  });

  it("stops showing progress and explains a rejected order", async () => {
    vi.useFakeTimers();
    document.body.innerHTML = `
      <header><p id="liveStatus"></p></header>
      <main id="track"></main>
    `;
    history.replaceState(
      null,
      "",
      "/customer/track.html?token=public-order-token",
    );
    const fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        order: { ...trackedOrder, status: "rejected" },
      }),
    });
    vi.stubGlobal("fetch", fetch);

    await import("../public/js/customer/track.js");
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(document.getElementById("track").textContent).toContain(
      "n’a pas pu accepter",
    );
    expect(document.querySelector(".tracking-steps")).toBeNull();
    await vi.advanceTimersByTimeAsync(5000);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("retries an initial connection failure and then displays the order", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => {});
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: false,
    });
    document.body.innerHTML = `
      <header><p id="liveStatus"></p></header>
      <main id="track"></main>
    `;
    history.replaceState(
      null,
      "",
      "/customer/track.html?token=public-order-token",
    );
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new Error("Temporary network failure"))
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ order: trackedOrder }),
      });
    vi.stubGlobal("fetch", fetch);

    await import("../public/js/customer/track.js");
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(fetch).toHaveBeenCalledOnce();
    expect(document.getElementById("liveStatus").textContent).toContain(
      "nouvelle tentative",
    );
    expect(document.getElementById("track").textContent).toContain(
      "Connexion interrompue",
    );

    await vi.advanceTimersByTimeAsync(4000);
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(document.getElementById("track").textContent).toContain("Café Démo");
  });

  it("clears the offline indicator after a successful poll", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => {});
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: false,
    });
    document.body.innerHTML = `
      <header><p id="liveStatus"></p></header>
      <main id="track"></main>
    `;
    history.replaceState(
      null,
      "",
      "/customer/track.html?token=public-order-token",
    );
    const fetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ order: trackedOrder }),
      })
      .mockRejectedValueOnce(new Error("Temporary network failure"))
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ order: trackedOrder }),
      });
    vi.stubGlobal("fetch", fetch);

    await import("../public/js/customer/track.js");
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    await vi.advanceTimersByTimeAsync(4000);
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(
      document.getElementById("liveStatus").classList.contains("is-offline"),
    ).toBe(true);

    await vi.advanceTimersByTimeAsync(4000);
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(document.getElementById("liveStatus").textContent).toContain(
      "automatiquement",
    );
    expect(
      document.getElementById("liveStatus").classList.contains("is-offline"),
    ).toBe(false);
  });
});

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
      <header><a class="tracking-brand"></a><p id="liveStatus"></p></header>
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
      <header><a class="tracking-brand"></a><p id="liveStatus"></p></header>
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
      <header><a class="tracking-brand"></a><p id="liveStatus"></p></header>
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
      <header><a class="tracking-brand"></a><p id="liveStatus"></p></header>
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

  it("subscribes to push only after the customer opts in", async () => {
    vi.useFakeTimers();
    const requestPermission = vi.fn().mockResolvedValue("granted");
    const subscription = {
      toJSON: () => ({
        endpoint: "https://fcm.googleapis.com/fcm/send/subscription-token",
        keys: { p256dh: "public-key", auth: "auth-key" },
      }),
    };
    const pushManager = {
      getSubscription: vi.fn().mockResolvedValue(null),
      subscribe: vi.fn().mockResolvedValue(subscription),
    };
    const registration = { pushManager };
    vi.stubGlobal("Notification", {
      permission: "default",
      requestPermission,
    });
    vi.stubGlobal("PushManager", function PushManager() {});
    vi.stubGlobal("navigator", {
      ...navigator,
      serviceWorker: {
        register: vi.fn().mockResolvedValue(registration),
        getRegistration: vi.fn().mockResolvedValue(registration),
      },
    });
    const publicKey = btoa(String.fromCharCode(...new Uint8Array(65)));
    const fetch = vi.fn((url, options = {}) => {
      if (String(url).includes("vapid-public-key")) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ enabled: true, publicKey }),
        });
      }
      if (options.method === "POST") {
        return Promise.resolve({
          ok: true,
          json: async () => ({ subscribed: true }),
        });
      }
      return Promise.resolve({
        ok: true,
        json: async () => ({ order: trackedOrder }),
      });
    });
    vi.stubGlobal("fetch", fetch);
    document.body.innerHTML = `
      <header><a class="tracking-brand"></a><p id="liveStatus"></p></header>
      <main id="track"></main>
    `;
    history.replaceState(
      null,
      "",
      "/customer/track.html?token=public-order-token",
    );

    await import("../public/js/customer/track.js");
    await vi.waitFor(() =>
      expect(
        document.querySelector("[data-enable-notifications]"),
      ).not.toBeNull(),
    );
    expect(requestPermission).not.toHaveBeenCalled();

    document.querySelector("[data-enable-notifications]").click();
    await vi.waitFor(() =>
      expect(document.getElementById("track").textContent).toContain(
        "activées sur cet appareil",
      ),
    );

    expect(requestPermission).toHaveBeenCalledOnce();
    expect(pushManager.subscribe).toHaveBeenCalledWith(
      expect.objectContaining({ userVisibleOnly: true }),
    );
    const saveRequest = fetch.mock.calls.find(
      ([, options]) => options?.method === "POST",
    );
    expect(saveRequest[0]).toContain("public-order-token/push-subscriptions");
    expect(JSON.parse(saveRequest[1].body).subscription.endpoint).toContain(
      "fcm.googleapis.com",
    );
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../public/js/core/api.js", () => ({
  api: {
    get: vi.fn(),
  },
}));

import { api } from "../public/js/core/api.js";

describe("orders page", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
    document.body.innerHTML = "";
    vi.unstubAllGlobals();
  });

  it("renders API camelCase fields and uses the total order count for pagination", async () => {
    document.body.innerHTML = `
      <a id="logoutBtn"></a>
      <span id="restaurantSlug"></span>
      <p id="ordersCount"></p>
      <select id="statusFilter"><option value=""></option></select>
      <select id="paymentFilter"><option value=""></option></select>
      <input id="limitInput" value="25" />
      <table id="ordersTable"><tbody id="ordersBody"></tbody></table>
      <div id="pagination"></div>
      <p id="error"></p>
      <p id="empty"></p>
      <div id="realtimeIndicator"></div>
    `;
    vi.stubGlobal(
      "location",
      new URL("http://localhost/orders.html?slug=demo-cafe-a"),
    );
    vi.stubGlobal(
      "EventSource",
      class {
        close() {}
      },
    );
    api.get.mockImplementation((path) =>
      path.endsWith("/settings")
        ? Promise.resolve({ settings: { theme: "ocean" } })
        : Promise.resolve({
            orders: [
              {
                id: "8a45fcd4-d9fb-4b6d-9f7d-5b2a1e2bfc75",
                orderNumber: 42,
                status: "completed",
                paymentStatus: "paid",
                paymentMethod: "cash",
                tableLabel: "Table 3",
                orderType: "dine_in",
                customerName: "<Test Customer>",
                total: "2.250",
                createdAt: "2026-11-11T20:00:00.000Z",
              },
            ],
            counts: { total: 31 },
            limit: 25,
            offset: 0,
          }),
    );

    await import("../public/js/pages/orders.js");
    await vi.waitFor(() => {
      expect(document.getElementById("ordersBody").textContent).toContain(
        "#42",
      );
    });

    const row = document.getElementById("ordersBody").innerHTML;
    expect(row).toContain("completed");
    expect(row).toContain("paid");
    expect(row).toContain("cash");
    expect(row).toContain("Table 3");
    expect(row).toContain("&lt;Test Customer&gt;");
    expect(row).not.toContain("undefined");
    expect(document.getElementById("pagination").textContent).toContain(
      "of 31",
    );
    expect(document.documentElement.dataset.restaurantTheme).toBe("ocean");
    expect(
      document
        .getElementById("pagination")
        .querySelector("[data-call='nextPage']"),
    ).not.toBeNull();
  });
});

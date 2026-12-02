import { afterEach, describe, expect, it, vi } from "vitest";

describe("customer checkout", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
    vi.unstubAllGlobals();
    sessionStorage.clear();
    document.body.innerHTML = "";
  });

  it("sends the entered name and phone with a dine-in order", async () => {
    document.body.innerHTML = `
      <input type="radio" name="orderType" value="dine_in" checked />
      <input type="radio" name="orderType" value="takeaway" />
      <div id="tableTokenGroup"><input id="tableToken" /></div>
      <input id="customerName" />
      <input id="customerPhone" />
      <textarea id="notes"></textarea>
      <button id="placeOrderBtn">Place Order</button>
      <p id="error"></p>
      <p id="restaurantName"></p>
      <div id="cartItemsList"></div>
      <span id="orderTotal"></span>
      <div id="toast"></div>
    `;
    sessionStorage.setItem("restaurantSlug", "demo-cafe-a");
    sessionStorage.setItem(
      "tableToken",
      "demo-table-token-0123456789abcdef0123456789",
    );
    sessionStorage.setItem(
      "cart",
      JSON.stringify([
        {
          productId: "5de4c981-c5fd-4df4-ac9d-e401e158ac9d",
          productName: "Croissant",
          unitPrice: 2250,
          quantity: 1,
          options: [],
        },
      ]),
    );
    document.getElementById("customerName").value = "Local UI customer";
    document.getElementById("customerPhone").value = "+216 20 123 456";
    document.getElementById("notes").value = "Test checkout";

    const navigation = { href: "" };
    vi.stubGlobal("window", { location: navigation });
    vi.stubGlobal("crypto", { randomUUID: () => "local-ui-order-1234" });
    const fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ order: { publicToken: "public-token" } }),
    });
    vi.stubGlobal("fetch", fetch);

    await import("../public/js/customer/order.js");
    document.getElementById("placeOrderBtn").click();

    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
    const request = fetch.mock.calls[0][1];
    expect(request.headers["Idempotency-Key"]).toBe("local-ui-order-1234");
    expect(JSON.parse(request.body)).toMatchObject({
      orderType: "dine_in",
      tableToken: "demo-table-token-0123456789abcdef0123456789",
      customerName: "Local UI customer",
      customerPhone: "+216 20 123 456",
    });
    await vi.waitFor(() =>
      expect(navigation.href).toBe("/customer/track.html?token=public-token"),
    );
  });
});

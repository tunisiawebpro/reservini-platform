import { afterEach, describe, expect, it, vi } from "vitest";

function setupCheckout() {
  document.body.innerHTML = `
    <a id="backToMenu"></a>
    <a class="checkout-brand"></a>
    <p id="restaurantName"></p>
    <form id="checkoutForm" novalidate>
    <p id="tableContext" role="status"></p>
    <input id="customerName" />
    <input id="customerPhone" />
    <textarea id="notes"></textarea>
    <p id="error" hidden></p>
    <button id="placeOrderBtn" type="submit"><span id="placeOrderLabel">Confirmer</span></button>
    </form>
    <div id="cartItemsList"></div>
    <span id="cartItemCount"></span>
    <span id="orderTotal"></span>
    <div id="toast"></div>
  `;
  sessionStorage.setItem("restaurantSlug", "demo-cafe-a");
  sessionStorage.setItem("restaurantName", "Café Démo");
  sessionStorage.setItem(
    "cart",
    JSON.stringify([
      {
        productId: "5de4c981-c5fd-4df4-ac9d-e401e158ac9d",
        productName: "Croissant",
        price: "2.250",
        quantity: 1,
        options: [],
      },
    ]),
  );
}

describe("customer checkout", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
    vi.unstubAllGlobals();
    sessionStorage.clear();
    document.body.innerHTML = "";
  });

  it("sends the entered name and phone with a dine-in order", async () => {
    setupCheckout();
    sessionStorage.setItem(
      "tableToken",
      "demo-table-token-0123456789abcdef0123456789",
    );
    sessionStorage.setItem("tableLabel", "Table 3");
    document.getElementById("customerName").value = "Local UI customer";
    document.getElementById("customerPhone").value = "+216 20 123 456";
    document.getElementById("notes").value = "Test checkout";

    const navigation = { href: "" };
    vi.stubGlobal("window", { location: navigation });
    vi.stubGlobal("crypto", { randomUUID: () => "local-ui-order-1234" });
    const fetch = vi.fn().mockImplementation((url, options = {}) =>
      options.method === "POST"
        ? Promise.resolve({
            ok: true,
            json: async () => ({ order: { publicToken: "public-token" } }),
          })
        : Promise.resolve({
            ok: true,
            json: async () => ({ table: { label: "Table 3" } }),
          }),
    );
    vi.stubGlobal("fetch", fetch);

    await import("../public/js/customer/order.js");
    await vi.waitFor(() =>
      expect(document.getElementById("placeOrderBtn").disabled).toBe(false),
    );
    expect(document.getElementById("backToMenu").href).toBe(
      "http://localhost:3000/r/demo-cafe-a?table=demo-table-token-0123456789abcdef0123456789",
    );
    expect(document.querySelector(".checkout-brand").href).toBe(
      document.getElementById("backToMenu").href,
    );
    expect(document.getElementById("restaurantName").textContent).toBe(
      "Commande chez Café Démo",
    );
    expect(document.getElementById("tableContext").textContent).toContain(
      "Table 3",
    );
    expect(
      document.querySelector('input[name="orderType"][value="takeaway"]'),
    ).toBeNull();
    expect(document.getElementById("cartItemCount").textContent).toBe(
      "1 article",
    );
    expect(document.getElementById("orderTotal").textContent).toContain(
      "2,250",
    );
    document.getElementById("checkoutForm").requestSubmit();

    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    const request = fetch.mock.calls.find(
      ([, options]) => options?.method === "POST",
    )[1];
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

  it("blocks direct checkout when no table QR/NFC link was scanned", async () => {
    setupCheckout();
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    await import("../public/js/customer/order.js");

    expect(document.getElementById("placeOrderBtn").disabled).toBe(true);
    document.getElementById("checkoutForm").requestSubmit();
    expect(document.getElementById("error").textContent).toContain("Scannez");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("rejects a stale table link before enabling order submission", async () => {
    setupCheckout();
    sessionStorage.setItem("tableToken", "stale-table-token-0123456789abcdef");
    const fetch = vi.fn().mockResolvedValue({ ok: false, status: 404 });
    vi.stubGlobal("fetch", fetch);
    await import("../public/js/customer/order.js");

    await vi.waitFor(() =>
      expect(document.getElementById("tableContext").textContent).toContain(
        "Cette table",
      ),
    );
    expect(document.getElementById("tableContext").textContent).toContain(
      "table",
    );
    expect(sessionStorage.getItem("tableToken")).toBeNull();
  });
});

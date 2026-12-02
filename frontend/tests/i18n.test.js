import { describe, it, expect, beforeEach } from "vitest";
import {
  LOCALES,
  dirOf,
  getLocale,
  setLocale,
  t,
} from "../public/js/core/i18n.js";

describe("i18n", () => {
  beforeEach(() => setLocale("fr"));

  it("supports French, Arabic and English", () => {
    expect([...LOCALES].sort()).toEqual(["ar", "en", "fr"]);
  });

  it("falls back to French, then to the key", () => {
    expect(t("nav.cart", "en")).toBe("Cart");
    expect(t("nav.cart", "xx")).toBe("Panier");
    expect(t("does.not.exist")).toBe("does.not.exist");
  });

  it("switching to Arabic sets lang and right-to-left direction", () => {
    expect(setLocale("ar")).toBe(true);
    expect(document.documentElement.lang).toBe("ar");
    expect(document.documentElement.dir).toBe("rtl");
    expect(dirOf("en")).toBe("ltr");
  });

  it("updates data-i18n elements and rejects unknown locales", () => {
    document.body.innerHTML = '<span data-i18n="status.ready"></span>';
    setLocale("en");
    expect(document.querySelector("span").textContent).toBe("Ready");
    expect(setLocale("de")).toBe(false);
    expect(getLocale()).toBe("en");
  });

  it("every locale defines the same keys", () => {
    const keys = (l) =>
      [
        "nav.menu",
        "nav.cart",
        "cart.add",
        "cart.empty",
        "order.send",
        "status.pending",
        "status.accepted",
        "status.preparing",
        "status.ready",
        "status.completed",
        "status.rejected",
        "status.cancelled",
        "common.close",
        "common.confirm",
        "common.cancel",
      ].map((k) => t(k, l));
    for (const l of ["ar", "en"])
      expect(keys(l).every((v) => v && !v.includes("."))).toBe(true);
  });

  it("provides customer menu labels in every supported language", () => {
    const keys = [
      "menu.title",
      "menu.search",
      "menu.noResults",
      "menu.closedBadge",
      "menu.retry",
      "cart.open",
      "cart.checkout",
      "cart.checkoutNote",
    ];
    for (const locale of LOCALES) {
      for (const key of keys)
        expect(t(key, locale), `${locale}:${key}`).not.toBe(key);
    }
    for (const key of keys) {
      expect(t(key, "en"), `en:${key}`).not.toBe(t(key, "fr"));
      expect(t(key, "ar"), `ar:${key}`).not.toBe(t(key, "fr"));
    }
  });
});

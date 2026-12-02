import { describe, it, expect } from "vitest";
import {
  formatMoney,
  fromMillimes,
  lineTotal,
  toMillimes,
} from "../public/js/core/money.js";

describe("money", () => {
  it("parses and formats exact amounts", () => {
    expect(toMillimes("12.345")).toBe(12345n);
    expect(toMillimes("5")).toBe(5000n);
    expect(fromMillimes(12345n)).toBe("12.345");
    expect(fromMillimes(5n)).toBe("0.005");
  });
  it("rejects invalid amounts instead of guessing", () => {
    for (const bad of ["1.2345", "-1", "abc"])
      expect(() => toMillimes(bad)).toThrow();
  });
  it("computes a cart line with options exactly", () => {
    const item = {
      price: "3.500",
      quantity: 2,
      options: [{ priceDelta: "1.250" }, { priceDelta: "0.300" }],
    };
    expect(lineTotal(item)).toBe(10100n);
  });
  it("treats missing option arrays as empty when calculating totals", () => {
    expect(lineTotal({ price: "1.250", quantity: 2, options: undefined })).toBe(
      2500n,
    );
    expect(lineTotal({ price: "1.250", quantity: 2 })).toBe(2500n);
  });
  it("shows three decimals for TND", () => {
    expect(formatMoney(12345n, "TND", "en")).toMatch(/12\.345/);
  });
});

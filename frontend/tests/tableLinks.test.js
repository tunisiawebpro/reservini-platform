import { describe, it, expect } from "vitest";
import { bulkLabels, isLocalLink } from "../public/js/admin/tableLinks.js";

describe("table links", () => {
  it("warns for addresses a customer phone cannot reach", () => {
    for (const l of [
      "http://localhost:3000/r/x?table=t",
      "http://127.0.0.1:3000/r/x",
      "http://192.168.1.20:3000/r/x",
      "http://10.0.0.5/r/x",
      "not a url",
    ]) {
      expect(isLocalLink(l), l).toBe(true);
    }
    for (const l of [
      "https://menu.example.tn/r/x?table=t",
      "https://172.15.0.1/r/x",
    ])
      expect(isLocalLink(l), l).toBe(false);
  });
  it("builds numbered table labels", () => {
    expect(bulkLabels("Table", 3)).toEqual(["Table 1", "Table 2", "Table 3"]);
    expect(bulkLabels("", 2)).toEqual(["1", "2"]);
    expect(bulkLabels("T-", 2, 5)).toEqual(["T-5", "T-6"]);
  });
  it("refuses a bad count or a label that is too long", () => {
    for (const bad of [0, 51, 1.5, "x"])
      expect(() => bulkLabels("T", bad)).toThrow();
    expect(() => bulkLabels("x".repeat(40), 1)).toThrow();
  });
});

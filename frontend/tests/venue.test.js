import { describe, it, expect } from "vitest";
import { venueFromLocation } from "../public/js/customer/venue.js";

describe("venueFromLocation", () => {
  it("reads the code from the short link, with or without the table", () => {
    expect(venueFromLocation("/r/demo-cafe-a", "")).toBe("demo-cafe-a");
    expect(venueFromLocation("/r/demo-cafe-a", "?table=abc")).toBe(
      "demo-cafe-a",
    );
    expect(venueFromLocation("/r/Demo-Cafe-A/", "")).toBe("demo-cafe-a");
  });
  it("still reads older links that use ?slug=", () => {
    expect(
      venueFromLocation("/customer/menu.html", "?slug=le-cafe&table=t"),
    ).toBe("le-cafe");
  });
  it("returns an empty code for anything that is not a venue code", () => {
    for (const [path, search] of [
      ["/customer/menu.html", ""],
      ["/r/bad slug", ""],
      ["/r/a/b", ""],
      ["/r/%E0%A4%A", ""],
      ["/r/Café", ""],
      [`/r/${"a".repeat(61)}`, ""],
      ["/", "?slug=x_y"],
    ]) {
      expect(venueFromLocation(path, search), `${path}${search}`).toBe("");
    }
  });
});

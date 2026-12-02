import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const root = join(process.cwd(), "public");
const pages = (dir) =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory())
      return n === "js" || n === "css" ? [] : pages(p);
    return n.endsWith(".html") ? [p] : [];
  });

describe("content security policy", () => {
  it("no page uses inline scripts or inline event handlers (helmet blocks them)", () => {
    for (const file of pages(root)) {
      const html = readFileSync(file, "utf8");
      const inline = [
        ...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g),
      ].filter((m) => m[1].trim());
      expect(inline.length, `${file} has an inline script`).toBe(0);
      expect(
        /\son(click|submit|change|input|load)=/i.test(html),
        `${file} has an inline handler`,
      ).toBe(false);
    }
  });
});

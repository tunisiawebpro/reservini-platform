import { describe, it, expect } from "vitest";
import {
  modeOf,
  rulesFromMode,
  ruleText,
} from "../public/js/admin/optionRules.js";

describe("option group rules", () => {
  it("maps each mode to min and max", () => {
    expect(rulesFromMode("single_required")).toEqual({
      minSelect: 1,
      maxSelect: 1,
    });
    expect(rulesFromMode("single_optional")).toEqual({
      minSelect: 0,
      maxSelect: 1,
    });
    expect(rulesFromMode("multi", "3")).toEqual({ minSelect: 0, maxSelect: 3 });
  });
  it("rejects a bad maximum or an unknown mode", () => {
    for (const bad of ["1", "0", "51", "x", ""])
      expect(() => rulesFromMode("multi", bad)).toThrow();
    expect(() => rulesFromMode("nope")).toThrow();
  });
  it("reads a stored group back to the same mode", () => {
    for (const [mode, max] of [
      ["single_required"],
      ["single_optional"],
      ["multi", 4],
    ]) {
      expect(modeOf(rulesFromMode(mode, max))).toBe(mode);
    }
  });
  it("describes a group in words", () => {
    expect(ruleText({ minSelect: 1, maxSelect: 1 })).toBe(
      "Choix unique, obligatoire",
    );
    expect(ruleText({ minSelect: 0, maxSelect: 3 })).toMatch(/3 choix/);
    expect(ruleText({ minSelect: 2, maxSelect: 3 })).toMatch(/minimum 2/);
  });
});

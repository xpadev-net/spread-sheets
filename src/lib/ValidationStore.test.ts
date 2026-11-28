import { describe, expect, it } from "vitest";
import { ValidationStore } from "./ValidationStore.ts";
import type { CellRange, ValidationRule } from "./types.ts";

const range = (r0: number, c0: number, r1: number, c1: number): CellRange => ({
  start: { row: r0, col: c0 },
  end: { row: r1, col: c1 },
});
const a: ValidationRule = { type: "checkbox" };
const b: ValidationRule = { type: "text", maxLength: 3 };

describe("ValidationStore", () => {
  it("returns the rule only inside its range", () => {
    const s = new ValidationStore();
    s.setValidation(range(1, 1, 3, 2), a);
    expect(s.getValidation(2, 2)).toBe(a);
    expect(s.getValidation(0, 1)).toBeNull();
    expect(s.getValidation(2, 3)).toBeNull();
  });

  it("lets the most recent call win on overlap", () => {
    const s = new ValidationStore();
    s.setValidation(range(0, 0, 9, 9), a);
    s.setValidation(range(2, 2, 4, 4), b);
    expect(s.getValidation(3, 3)).toBe(b);
    expect(s.getValidation(2, 5)).toBe(a);
    expect(s.getValidation(5, 3)).toBe(a);
    expect(s.getValidation(0, 0)).toBe(a);
  });

  it("clears only the given range with null", () => {
    const s = new ValidationStore();
    s.setValidation(range(0, 0, 9, 9), a);
    s.setValidation(range(3, 3, 5, 5), null);
    expect(s.getValidation(4, 4)).toBeNull();
    expect(s.getValidation(3, 6)).toBe(a);
    expect(s.getValidation(6, 4)).toBe(a);
  });

  it("handles a whole-column range on a huge sheet without expanding cells", () => {
    const s = new ValidationStore();
    s.setValidation(range(0, 2, 1_000_000, 2), a);
    expect(s.getValidation(999_999, 2)).toBe(a);
    s.clear();
    expect(s.getValidation(5, 2)).toBeNull();
  });
});

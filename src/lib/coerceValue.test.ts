import { describe, expect, it } from "vitest";
import { coerceValue } from "./coerceValue.ts";

describe("coerceValue", () => {
  it("converts numeric strings to numbers", () => {
    expect(coerceValue("42")).toBe(42);
    expect(coerceValue("-1.5")).toBe(-1.5);
  });

  it("converts an empty string to null", () => {
    expect(coerceValue("")).toBeNull();
  });

  it("keeps non-numeric text as a string", () => {
    expect(coerceValue("abc")).toBe("abc");
  });
});

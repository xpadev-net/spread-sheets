import { describe, expect, it } from "vitest";
import { coerceExistingEdit, coerceValue } from "./coerceValue.ts";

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

describe("coerceExistingEdit", () => {
  const coerce = (raw: string) => coerceValue(raw);
  it("keeps the original value when the text is unchanged", () => {
    expect(coerceExistingEdit(true, "true", coerce)).toBe(true);
    expect(coerceExistingEdit("123", "123", coerce)).toBe("123");
    expect(coerceExistingEdit(1e21, "1e+21", coerce)).toBe(1e21);
    expect(coerceExistingEdit(null, "", coerce)).toBe(null);
  });
  it("coerces changed text", () => {
    expect(coerceExistingEdit("123", "124", coerce)).toBe(124);
  });
});

describe("number rule coercion", () => {
  it("only accepts decimal literals", () => {
    const rule = { type: "number" } as const;
    expect(coerceValue("0x10", rule)).toBe("0x10");
    expect(coerceValue("0b11", rule)).toBe("0b11");
    expect(coerceValue("Infinity", rule)).toBe("Infinity");
    expect(coerceValue("1e3", rule)).toBe(1000);
    expect(coerceValue("1,000.5", rule)).toBe(1000.5);
    expect(coerceValue(".5", rule)).toBe(0.5);
  });
});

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

describe("column type and normalize", () => {
  it("type string keeps numeric-looking text", () => {
    expect(coerceValue("007", null, { type: "string" })).toBe("007");
    expect(coerceValue("1.0", null, { type: "string" })).toBe("1.0");
    expect(coerceValue("123", { type: "number" }, { type: "string" })).toBe("123");
    expect(coerceValue("true", { type: "checkbox" }, { type: "string" })).toBe(true);
  });
  it("type number parses without a rule", () => {
    expect(coerceValue("1,000", null, { type: "number" })).toBe(1000);
    expect(coerceValue("abc", null, { type: "number" })).toBe("abc");
  });
  it("normalize runs before coercion", () => {
    const n = (r: string) => r.normalize("NFKC").trim();
    expect(coerceValue(" １２３ ", null, { normalize: n })).toBe(123);
    expect(coerceValue("　ＡＢＣ ", null, { type: "string", normalize: n })).toBe("ABC");
  });
  it("number rule accepts full-width digits", () => {
    expect(coerceValue("１，２３４", { type: "number" })).toBe(1234);
    expect(coerceValue("−５", { type: "number" })).toBe(-5);
  });
});

describe("date normalization", () => {
  const rule = { type: "date" } as const;
  it.each([
    ["2024/1/5", "2024-01-05"],
    ["2024.01.05", "2024-01-05"],
    ["20240105", "2024-01-05"],
    ["２０２４年１月５日", "2024-01-05"],
    ["R6.1.5", "2024-01-05"],
    ["令和6年1月5日", "2024-01-05"],
    ["令和元年5月1日", "2019-05-01"],
    ["H31/4/30", "2019-04-30"],
    ["45296", "2024-01-05"],
    ["61", "1900-03-01"],
    ["1", "1900-01-01"],
    ["2024-01-05", "2024-01-05"],
  ])("%s -> %s", (input, out) => {
    expect(coerceValue(input, rule)).toBe(out);
  });
  it("leaves unrecognised or impossible dates as typed", () => {
    expect(coerceValue("2024/2/30", rule)).toBe("2024/2/30");
    expect(coerceValue("hello", rule)).toBe("hello");
    expect(coerceValue("60", rule)).toBe("60");
  });
});

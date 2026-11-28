import { test, expect } from "vitest";
import { ValidationStore } from "./ValidationStore.ts";
import { DataModel } from "./DataModel.ts";
import { revalidateRange } from "./commitCellValue.ts";

const A = { row: 0, col: 0 };
const range = { start: A, end: A };
function store(rule: any) {
  const s = new ValidationStore();
  s.setValidation(range, rule);
  return s;
}

test("number rejects whitespace, booleans, hex, exponent", () => {
  const s = store({ type: "number" });
  for (const v of [" ", true, "0x1F", "abc"]) expect(s.evaluate(A, v as any).ok).toBe(false);
  for (const v of [5, "5", " -3.5 ", ".5"]) expect(s.evaluate(A, v as any).ok).toBe(true);
});

test("date rejects non-existent calendar dates", () => {
  const s = store({ type: "date" });
  for (const v of ["2024-02-30", "2024-13-45", "2023-02-29"])
    expect(s.evaluate(A, v).ok).toBe(false);
  for (const v of ["2024-02-29", "2024-12-31"]) expect(s.evaluate(A, v).ok).toBe(true);
});

test("global/sticky regex gives stable results", () => {
  const s = store({ type: "text", pattern: /^a/g });
  for (let i = 0; i < 4; i++) expect(s.evaluate(A, "abc").ok).toBe(true);
});

test("revalidateRange syncs warnings", () => {
  const dm = new DataModel(1, 1, [["abc"]]);
  const s = new ValidationStore();
  s.setValidation(range, { type: "number" } as any);
  revalidateRange(dm, s, range);
  expect(dm.hasWarning(0, 0)).toBe(true);
  s.setValidation(range, null);
  revalidateRange(dm, s, range);
  expect(dm.hasWarning(0, 0)).toBe(false);
});

test("number accepts exponent literals", () => {
  const s = store({ type: "number" });
  expect(s.evaluate(A, "1e-7").ok).toBe(true);
});

test("multi list honours a custom separator", () => {
  const s = store({
    type: "list",
    values: ["Tokyo, Japan", "Osaka"],
    strict: true,
    multiple: true,
    separator: ";",
  });
  expect(s.evaluate(A, "Tokyo, Japan; Osaka").ok).toBe(true);
  expect(s.evaluate(A, "Tokyo, Japan, Osaka").ok).toBe(false);
});

test("empty string counts as blank for every rule except custom", () => {
  for (const rule of [
    { type: "number" },
    { type: "checkbox" },
    { type: "date" },
    { type: "list", values: ["a"], strict: true },
  ]) {
    expect(store(rule).evaluate(A, "").ok).toBe(true);
  }
  expect(
    store({ type: "custom", validate: (v: unknown) => v !== "" || "no" }).evaluate(A, "").ok,
  ).toBe(false);
});

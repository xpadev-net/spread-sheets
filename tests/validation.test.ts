import { test } from "node:test";
import assert from "node:assert/strict";
import { ValidationStore } from "../src/lib/ValidationStore.ts";
import { DataModel } from "../src/lib/DataModel.ts";
import { revalidateRange } from "../src/lib/commitCellValue.ts";

const A = { row: 0, col: 0 };
const range = { start: A, end: A };
function store(rule: any) {
  const s = new ValidationStore();
  s.setValidation(range, rule);
  return s;
}

test("number rejects whitespace, booleans, hex, exponent", () => {
  const s = store({ type: "number" });
  for (const v of [" ", true, "0x1F", "1e3", "abc"]) assert.equal(s.evaluate(A, v as any).ok, false, String(v));
  for (const v of [5, "5", " -3.5 ", ".5"]) assert.equal(s.evaluate(A, v as any).ok, true, String(v));
});

test("date rejects non-existent calendar dates", () => {
  const s = store({ type: "date" });
  for (const v of ["2024-02-30", "2024-13-45", "2023-02-29"]) assert.equal(s.evaluate(A, v).ok, false, v);
  for (const v of ["2024-02-29", "2024-12-31"]) assert.equal(s.evaluate(A, v).ok, true, v);
});

test("global/sticky regex gives stable results", () => {
  const s = store({ type: "text", pattern: /^a/g });
  for (let i = 0; i < 4; i++) assert.equal(s.evaluate(A, "abc").ok, true);
});

test("revalidateRange syncs warnings", () => {
  const dm = new DataModel(1, 1, [["abc"]]);
  const s = new ValidationStore();
  s.setValidation(range, { type: "number" } as any);
  revalidateRange(dm, s, range);
  assert.equal(dm.hasWarning(0, 0), true);
  s.setValidation(range, null);
  revalidateRange(dm, s, range);
  assert.equal(dm.hasWarning(0, 0), false);
});

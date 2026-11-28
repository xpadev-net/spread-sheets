import { describe, expect, it } from "vitest";
import { DataModel } from "./DataModel.ts";
import { ValidationStore } from "./ValidationStore.ts";

describe("DataModel.shiftAxis", () => {
  it("inserts and deletes rows, shifting cells", () => {
    const m = new DataModel(3, 2, [
      ["a", "b"],
      ["c", "d"],
      ["e", "f"],
    ]);
    m.shiftAxis("row", 1, 2);
    expect(m.rows).toBe(5);
    expect(m.getSnapshot()).toEqual([
      ["a", "b"],
      [null, null],
      [null, null],
      ["c", "d"],
      ["e", "f"],
    ]);
    m.shiftAxis("row", 0, -4);
    expect(m.getSnapshot()).toEqual([["e", "f"]]);
  });

  it("inserts and deletes columns", () => {
    const m = new DataModel(1, 3, [["a", "b", "c"]]);
    m.shiftAxis("col", 3, 1);
    expect(m.getSnapshot()).toEqual([["a", "b", "c", null]]);
    m.shiftAxis("col", 1, -1);
    expect(m.cols).toBe(3);
    expect(m.getSnapshot()).toEqual([["a", "c", null]]);
  });

  it("moves warnings with their cells", () => {
    const m = new DataModel(2, 1);
    m.setWarning(1, 0, true, "bad");
    m.shiftAxis("row", 0, 1);
    expect(m.hasWarning(2, 0)).toBe(true);
    expect(m.hasWarning(1, 0)).toBe(false);
  });
});

describe("ValidationStore.shiftAxis", () => {
  const rule = { type: "number" } as never;
  const range = (r0: number, c0: number, r1: number, c1: number) => ({
    start: { row: r0, col: c0 },
    end: { row: r1, col: c1 },
  });

  it("shifts, grows and shrinks rules", () => {
    const v = new ValidationStore();
    v.setValidation(range(2, 0, 4, 0), rule);
    v.shiftAxis("row", 0, 1);
    expect(v.getValidation(2, 0)).toBeNull();
    expect(v.getValidation(3, 0)).toBe(rule);
    expect(v.getValidation(5, 0)).toBe(rule);
    v.shiftAxis("row", 4, 2); // insert inside the rule: it grows
    expect(v.getValidation(7, 0)).toBe(rule);
    v.shiftAxis("row", 3, -2); // delete the top two rows of it
    expect(v.getValidation(3, 0)).toBe(rule);
    expect(v.getValidation(5, 0)).toBe(rule);
    expect(v.getValidation(6, 0)).toBeNull();
  });

  it("drops rules whose columns are deleted", () => {
    const v = new ValidationStore();
    v.setValidation(range(0, 1, 0, 1), rule);
    v.shiftAxis("col", 1, -1);
    expect(v.getValidation(0, 0)).toBeNull();
    expect(v.getValidation(0, 1)).toBeNull();
  });
});

describe("GridRenderer.shiftAxis bulk insert", () => {
  it("handles inserts larger than the engine's spread-argument limit", async () => {
    const { GridRenderer } = await import("./GridRenderer.ts");
    const m = new DataModel(1, 1);
    const g = new GridRenderer(m);
    m.shiftAxis("row", 0, 150_000);
    g.shiftAxis("row", 0, 150_000);
    expect(Number.isFinite(g.getRowY(m.rows - 1))).toBe(true);
  });
});

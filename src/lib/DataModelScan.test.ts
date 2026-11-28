import { describe, expect, it } from "vitest";
import { DataModel } from "./DataModel.ts";

describe("DataModel sparse scans", () => {
  it("lists populated cells in row-major order for both strategies", () => {
    const m = new DataModel(1000, 1000);
    m.setValue(5, 2, "a");
    m.setValue(1, 9, 3);
    m.setValue(5, 1, false);
    const all = { start: { row: 0, col: 0 }, end: { row: 999, col: 999 } };
    expect(m.getNonEmptyAddresses(all)).toEqual([
      { row: 1, col: 9 },
      { row: 5, col: 1 },
      { row: 5, col: 2 },
    ]);
    const small = { start: { row: 5, col: 0 }, end: { row: 5, col: 2 } };
    expect(m.getNonEmptyAddresses(small)).toEqual([
      { row: 5, col: 1 },
      { row: 5, col: 2 },
    ]);
  });

  it("computes the used extent, ignoring empty strings", () => {
    const m = new DataModel(100, 100);
    expect(m.getUsedExtent()).toBeNull();
    m.setValue(3, 50, "");
    expect(m.getUsedExtent()).toBeNull();
    m.setValue(3, 4, 1);
    m.setValue(10, 2, "x");
    expect(m.getUsedExtent()).toEqual({ row: 10, col: 4 });
  });
});

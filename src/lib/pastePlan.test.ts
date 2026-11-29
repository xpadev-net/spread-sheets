import { describe, expect, it } from "vitest";
import { planPaste } from "./pastePlan.ts";

const sel = (r: number, c: number, r2 = r, c2 = c) => ({
  start: { row: r, col: c },
  end: { row: r2, col: c2 },
});

describe("planPaste", () => {
  it("fits inside the sheet", () => {
    expect(planPaste(sel(0, 0), 3, 2, 10, 5, true)).toMatchObject({
      endRow: 2,
      endCol: 1,
      rowsToAdd: 0,
      overflowRows: 0,
      overflowCols: 0,
    });
  });

  it("appends rows when expanding", () => {
    expect(planPaste(sel(8, 0), 5, 2, 10, 5, true)).toMatchObject({
      endRow: 12,
      rowsToAdd: 3,
      overflowRows: 0,
    });
  });

  it("reports dropped rows when not expanding", () => {
    expect(planPaste(sel(8, 0), 5, 2, 10, 5, false)).toMatchObject({
      endRow: 9,
      rowsToAdd: 0,
      overflowRows: 3,
    });
  });

  it("reports dropped columns even when expanding rows", () => {
    expect(planPaste(sel(0, 3), 1, 4, 10, 5, true)).toMatchObject({
      endCol: 4,
      overflowCols: 2,
    });
  });

  it("tiles a small block over the selection without expanding", () => {
    expect(planPaste(sel(0, 0, 9, 0), 1, 1, 10, 5, true)).toMatchObject({
      endRow: 9,
      rowsToAdd: 0,
      overflowRows: 0,
    });
  });
});

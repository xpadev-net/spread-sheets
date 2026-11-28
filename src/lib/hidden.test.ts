import { describe, expect, it } from "vitest";
import { DataModel } from "./DataModel.ts";
import { GridRenderer, HEADER_HEIGHT, HEADER_WIDTH } from "./GridRenderer.ts";
import { SelectionManager } from "./SelectionManager.ts";

describe("hidden rows and columns", () => {
  it("collapses and restores columns, keeping later offsets consistent", () => {
    const g = new GridRenderer(new DataModel(2, 4), [{ width: 100 }, { width: 50 }, { width: 70 }]);
    const x3 = g.getColX(3);
    g.setColumnHidden(1, true);
    expect(g.getColWidth(1)).toBe(0);
    expect(g.getColX(3)).toBe(x3 - 50);
    // Hit-testing lands on the next visible column, never the hidden one.
    expect(g.hitTest(HEADER_WIDTH + 100, HEADER_HEIGHT + 1, 0, 0)?.col).toBe(2);
    g.setColumnHidden(1, false);
    expect(g.getColWidth(1)).toBe(50);
    expect(g.getColX(3)).toBe(x3);
  });

  it("starts hidden from ColumnDef.hidden and survives insert/delete", () => {
    const m = new DataModel(1, 3);
    const g = new GridRenderer(m, [{ width: 10 + 40 }, { hidden: true, width: 80 }]);
    expect(g.isColumnHidden(1)).toBe(true);
    m.shiftAxis("col", 0, 1);
    g.shiftAxis("col", 0, 1);
    expect(g.isColumnHidden(2)).toBe(true);
    expect(g.isColumnHidden(1)).toBe(false);
    g.setColumnHidden(2, false);
    expect(g.getColWidth(2)).toBe(80);
  });

  it("navigation skips hidden rows and columns", () => {
    const sel = new SelectionManager(5, 5);
    sel.setHiddenPredicate((axis, i) => (axis === "row" ? i === 1 || i === 2 : i === 1));
    sel.moveBy(1, 0, false);
    expect(sel.focus.row).toBe(3);
    sel.moveBy(-1, 0, false);
    expect(sel.focus.row).toBe(0);
    sel.moveBy(0, 1, false);
    expect(sel.focus.col).toBe(2);
    sel.moveTo({ row: 4, col: 0 }, false);
    sel.moveBy(1, 0, false);
    expect(sel.focus.row).toBe(4);
  });
});

import { describe, expect, it } from "vitest";
import { DataModel } from "./DataModel.ts";
import { GridRenderer, HEADER_HEIGHT, HEADER_WIDTH } from "./GridRenderer.ts";

function make() {
  const g = new GridRenderer(
    new DataModel(20, 10),
    Array.from({ length: 10 }, () => ({ width: 100 })),
  );
  g.setFrozen(2, 2);
  return g;
}

describe("frozen rows and columns", () => {
  it("keeps frozen cells fixed on screen and scrolls the rest", () => {
    const g = make();
    expect(g.cellRect({ row: 0, col: 1 }, 500, 300).x).toBe(HEADER_WIDTH + 100);
    expect(g.cellRect({ row: 0, col: 1 }, 500, 300).y).toBe(HEADER_HEIGHT);
    expect(g.cellRect({ row: 5, col: 5 }, 150, 0).x).toBe(HEADER_WIDTH + 500 - 150);
  });

  it("hit-tests the frozen strip without scroll and the rest with it", () => {
    const g = make();
    expect(g.hitTest(HEADER_WIDTH + 50, HEADER_HEIGHT + 5, 400, 0)?.col).toBe(0);
    // Just past the frozen strip (200px), scrolled by 400: content x = 400 + 10.
    expect(g.hitTest(HEADER_WIDTH + 210, HEADER_HEIGHT + 5, 400, 0)?.col).toBe(6);
  });

  it("starts the scrolled range after the frozen strip", () => {
    const g = make();
    const v = g.getVisibleRange(300, 0, 1000, 500);
    // Strip covers 200px of the viewport, so the first scrolled column is at 300 + 200 = 500 -> col 5.
    expect(v.startCol).toBe(5);
    expect(g.getFrozen()).toEqual({ rows: 2, cols: 2 });
  });

  it("clamps the frozen counts to the sheet", () => {
    const g = new GridRenderer(new DataModel(3, 3));
    g.setFrozen(99, 99);
    expect(g.getFrozen()).toEqual({ rows: 2, cols: 2 });
  });
});

describe("frozen strip limits and resize hit-testing", () => {
  it("never lets the frozen strip take the whole viewport", () => {
    const g = new GridRenderer(
      new DataModel(5, 10),
      Array.from({ length: 10 }, () => ({ width: 100 })),
    );
    g.setFrozen(0, 5);
    const ctx = {
      save() {},
      restore() {},
      clearRect() {},
      fillRect() {},
      strokeRect() {},
      beginPath() {},
      rect() {},
      clip() {},
      moveTo() {},
      lineTo() {},
      stroke() {},
      fill() {},
      closePath() {},
      fillText() {},
      measureText: () => ({ width: 10 }),
    } as unknown as CanvasRenderingContext2D;
    g.draw(ctx, {
      scrollLeft: 0,
      scrollTop: 0,
      viewportWidth: 320,
      viewportHeight: 200,
      selection: { start: { row: 0, col: 0 }, end: { row: 0, col: 0 } },
      activeCell: { row: 0, col: 0 },
    });
    // 320 - header - 48px minimum pane leaves room for two 100px columns only.
    expect(g.getEffectiveFrozen().cols).toBe(2);
    expect(g.getFrozen().cols).toBe(5);
  });

  it("resizes the frozen column at the divider, not a covered scrolled edge", () => {
    const g = make();
    // Frozen strip is 200px; scrolled by 100, column 2's right edge (300) sits at x=200 -> covered by the divider.
    expect(g.hitTestColumnBoundary(HEADER_WIDTH + 200, 5, 100)).toBe(1);
    // Past the divider, scrolled column 3's right edge (400 - 100 = 300).
    expect(g.hitTestColumnBoundary(HEADER_WIDTH + 300, 5, 100)).toBe(3);
  });
});

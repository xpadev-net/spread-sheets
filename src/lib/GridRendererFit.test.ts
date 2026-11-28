import { expect, it } from "vitest";
import { DataModel } from "./DataModel.ts";
import { GridRenderer } from "./GridRenderer.ts";
import { LINE_HEIGHT, WRAP_VERTICAL_PADDING } from "./textLayout.ts";

// 1px per character so wrapping is deterministic without a real canvas.
const ctx = {
  font: "",
  save() {},
  restore() {},
  measureText: (t: string) => ({ width: t.length * 10 }),
} as unknown as CanvasRenderingContext2D;

it("prefitRows settles total height for rows that were never drawn", () => {
  const rows = 200;
  const data = Array.from({ length: rows }, (_, r) => [r === 150 ? "x".repeat(40) : "a"]);
  const model = new DataModel(rows, 1, data);
  const g = new GridRenderer(model, [{ width: 100, overflow: "wrap" }]);
  const before = g.totalHeight();
  // Simulate a first draw so the renderer knows the font.
  expect(g.hasPendingRowFit()).toBe(false);
  g.draw(
    {
      ...ctx,
      clearRect() {}, fillRect() {}, beginPath() {}, rect() {}, clip() {}, fillText() {}, moveTo() {}, lineTo() {},
      stroke() {}, arcTo() {}, closePath() {}, fill() {}, strokeRect() {}, translate() {}, setLineDash() {},
    } as unknown as CanvasRenderingContext2D,
    { scrollLeft: 0, scrollTop: 0, viewportWidth: 100, viewportHeight: 50, selection: { start: { row: 0, col: 0 }, end: { row: 0, col: 0 } }, activeCell: { row: 0, col: 0 } },
  );
  expect(g.hasPendingRowFit()).toBe(true);
  while (g.hasPendingRowFit()) g.prefitRows(ctx, 5);
  // 40 chars at 10px in an 88px-wide text area => 5 lines.
  const lines = Math.ceil(400 / 88);
  expect(g.getRowHeight(150)).toBe(lines * LINE_HEIGHT + WRAP_VERTICAL_PADDING * 2);
  expect(g.totalHeight()).toBeGreaterThan(before);
  const sum = Array.from({ length: rows }, (_, r) => g.getRowHeight(r)).reduce((a, b) => a + b, 0);
  expect(g.totalHeight()).toBe(sum);
});

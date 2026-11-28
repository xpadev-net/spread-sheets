import { describe, expect, it } from "vitest";
import { DataModel } from "./DataModel.ts";
import { fillRange } from "./fillRange.ts";

describe("fillRange", () => {
  it("increments a single numeric cell downward", () => {
    const model = new DataModel(5, 1, [[1], [null], [null], [null], [null]]);
    const cells = fillRange(
      { start: { row: 0, col: 0 }, end: { row: 0, col: 0 } },
      { start: { row: 1, col: 0 }, end: { row: 2, col: 0 } },
      model,
    );
    expect(cells.map((c) => c.value)).toEqual([2, 3]);
  });

  const R = (r0: number, c0: number, r1: number, c1: number) => ({
    start: { row: r0, col: c0 },
    end: { row: r1, col: c1 },
  });
  const vals = (cells: { value: unknown }[]) => cells.map((c) => c.value);

  it("continues a 2-cell arithmetic series downward and upward", () => {
    const down = new DataModel(6, 1, [[1], [2], [null], [null], [null], [null]]);
    expect(vals(fillRange(R(0, 0, 1, 0), R(2, 0, 3, 0), down))).toEqual([3, 4]);
    const up = new DataModel(6, 1, [[null], [null], [null], [1], [2], [null]]);
    // Upward fill writes top-to-bottom: row 1 is two steps above the source.
    expect(vals(fillRange(R(3, 0, 4, 0), R(1, 0, 2, 0), up))).toEqual([-1, 0]);
  });

  it("fills leftward and tiles non-numeric sources backward", () => {
    const m = new DataModel(1, 6, [[null, null, null, "a", "b", "c"]]);
    expect(vals(fillRange(R(0, 3, 0, 5), R(0, 0, 0, 2), m))).toEqual(["a", "b", "c"]);
    const n = new DataModel(1, 5, [[null, null, null, 5, null]]);
    expect(vals(fillRange(R(0, 3, 0, 3), R(0, 1, 0, 2), n))).toEqual([3, 4]);
  });

  it("copies a single number when singleNumber is 'copy'", () => {
    const m = new DataModel(3, 1, [[7], [null], [null]]);
    expect(vals(fillRange(R(0, 0, 0, 0), R(1, 0, 2, 0), m, { singleNumber: "copy" }))).toEqual([
      7, 7,
    ]);
  });

  it("tiles non-arithmetic numeric sources", () => {
    const m = new DataModel(5, 1, [[1], [2], [4], [null], [null]]);
    expect(vals(fillRange(R(0, 0, 2, 0), R(3, 0, 4, 0), m))).toEqual([1, 2]);
  });

  it("does not corrupt integers longer than 12 digits", () => {
    const m = new DataModel(3, 1, [[1234567890123], [1234567890124], [null]]);
    expect(vals(fillRange(R(0, 0, 1, 0), R(2, 0, 2, 0), m))).toEqual([1234567890125]);
    const single = new DataModel(2, 1, [[1234567890123], [null]]);
    expect(vals(fillRange(R(0, 0, 0, 0), R(1, 0, 1, 0), single))).toEqual([1234567890124]);
  });

  it("still removes float noise from fractional series", () => {
    const m = new DataModel(4, 1, [[0.1], [0.2], [null], [null]]);
    expect(vals(fillRange(R(0, 0, 1, 0), R(2, 0, 3, 0), m))).toEqual([0.3, 0.4]);
  });

  it("continues decimal series whose steps differ only by float noise", () => {
    const m = new DataModel(5, 1, [[1.1], [1.2], [1.3], [null], [null]]);
    expect(vals(fillRange(R(0, 0, 2, 0), R(3, 0, 4, 0), m))).toEqual([1.4, 1.5]);
    const d = new DataModel(3, 1, [[1.1], [0.6], [null]]);
    expect(vals(fillRange(R(0, 0, 1, 0), R(2, 0, 2, 0), d))).toEqual([0.1]);
  });

  it("keeps 16-digit safe integers exact", () => {
    const m = new DataModel(3, 1, [[1234567890123455], [1234567890123456], [null]]);
    expect(vals(fillRange(R(0, 0, 1, 0), R(2, 0, 2, 0), m))).toEqual([1234567890123457]);
  });

  it("continues ISO dates", () => {
    const one = new DataModel(3, 1, [["2026-01-31"], [null], [null]]);
    const R = (r0: number, r1: number) => ({
      start: { row: r0, col: 0 },
      end: { row: r1, col: 0 },
    });
    expect(fillRange(R(0, 0), R(1, 2), one).map((c) => c.value)).toEqual([
      "2026-02-01",
      "2026-02-02",
    ]);
    const two = new DataModel(4, 1, [["2026-01-01"], ["2026-01-08"], [null], [null]]);
    expect(fillRange(R(0, 1), R(2, 3), two).map((c) => c.value)).toEqual([
      "2026-01-15",
      "2026-01-22",
    ]);
    expect(fillRange(R(0, 0), R(1, 2), one, { singleNumber: "copy" }).map((c) => c.value)).toEqual([
      "2026-01-31",
      "2026-01-31",
    ]);
  });
});

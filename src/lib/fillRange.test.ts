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
});

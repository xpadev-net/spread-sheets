import { describe, expect, it } from "vitest";
import { layoutTableCells } from "./parseClipboard.ts";

const c = (text: string, colspan = 1, rowspan = 1) => ({ text, colspan, rowspan });

describe("layoutTableCells", () => {
  it("lays out a plain table", () => {
    expect(
      layoutTableCells([
        [c("a"), c("b")],
        [c("c"), c("d")],
      ]),
    ).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
  });

  it("keeps columns aligned below a rowspan cell", () => {
    expect(layoutTableCells([[c("a", 1, 2), c("b")], [c("c")]])).toEqual([
      ["a", "b"],
      ["", "c"],
    ]);
  });

  it("handles colspan and rowspan together", () => {
    expect(layoutTableCells([[c("a", 2, 2), c("b")], [c("c")], [c("d"), c("e"), c("f")]])).toEqual([
      ["a", "", "b"],
      ["", "", "c"],
      ["d", "e", "f"],
    ]);
  });

  it("clamps a rowspan that runs past the last row", () => {
    expect(layoutTableCells([[c("a", 1, 5), c("b")]])).toEqual([["a", "b"]]);
  });
});

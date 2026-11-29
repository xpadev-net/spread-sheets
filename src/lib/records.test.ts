import { describe, expect, it } from "vitest";
import { buildRecords, columnKeys, toDelimitedText } from "./records.ts";
import { matchHeaderRow } from "./pasteHeader.ts";
import { ValidationStore } from "./ValidationStore.ts";

const columns = [{ key: "id", header: "ID" }, { header: "氏名" }, {}];

describe("records", () => {
  it("derives keys from key, then header, then index", () => {
    expect(columnKeys(columns, 3)).toEqual(["id", "氏名", "2"]);
  });

  it("builds records, unifying empties and skipping blank rows", () => {
    const data = [
      ["1", "a", null],
      [null, "", ""],
      ["3", null, 5],
      [null, null, null],
    ];
    const keys = columnKeys(columns, 3);
    expect(buildRecords(data, keys)[1]).toEqual({ id: null, 氏名: null, "2": null });
    expect(buildRecords(data, keys, { emptyValue: "" })[0]).toEqual({
      id: "1",
      氏名: "a",
      "2": "",
    });
    expect(buildRecords(data, keys, { skipEmptyRows: true })).toHaveLength(2);
    expect(buildRecords(data, keys, { skipEmptyRows: "trailing" })).toHaveLength(3);
  });

  it("exports TSV and CSV with quoting and an optional header", () => {
    const data = [
      ["a,b", 'q"x', "t\tab"],
      [1, true, null],
    ];
    expect(toDelimitedText(data, null)).toBe('a,b\t"q""x"\t"t\tab"\n1\ttrue\t');
    expect(toDelimitedText(data, ["A", "B", "C"], { format: "csv" })).toBe(
      'A,B,C\r\n"a,b","q""x",t\tab\r\n1,true,',
    );
  });
});

describe("matchHeaderRow", () => {
  it("maps pasted columns by name, ignoring case/width and skipping blanks", () => {
    const rows = [
      ["氏名", "", " id "],
      ["x", "y", "z"],
    ];
    expect(matchHeaderRow(rows, columns, 3)).toEqual([1, null, 0]);
  });
  it("rejects rows that are not all known names, or have no data below", () => {
    expect(
      matchHeaderRow(
        [
          ["氏名", "foo"],
          ["x", "y"],
        ],
        columns,
        3,
      ),
    ).toBeNull();
    expect(matchHeaderRow([["氏名"]], columns, 3)).toBeNull();
    expect(matchHeaderRow([["a"], ["b"]], undefined, 3)).toBeNull();
  });
  it("maps repeated names to successive columns", () => {
    const cols = [{ header: "x" }, { header: "x" }];
    expect(
      matchHeaderRow(
        [
          ["x", "x"],
          ["1", "2"],
        ],
        cols,
        2,
      ),
    ).toEqual([0, 1]);
  });
});

describe("ValidationStore.resizeAxis", () => {
  it("stretches rules reaching the end and clamps on shrink", () => {
    const rule = { type: "text" as const };
    const v = new ValidationStore();
    v.setValidation({ start: { row: 0, col: 0 }, end: { row: 9, col: 0 } }, rule);
    v.resizeAxis("row", 10, 20);
    expect(v.getValidation(19, 0)).toBe(rule);
    v.resizeAxis("row", 20, 5);
    expect(v.getValidation(4, 0)).toBe(rule);
    expect(v.getValidation(5, 0)).toBeNull();
  });
});

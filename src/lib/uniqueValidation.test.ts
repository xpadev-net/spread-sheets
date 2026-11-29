import { describe, expect, it } from "vitest";
import { DataModel } from "./DataModel.ts";
import {
  commitCellValue,
  revalidateAll,
  revalidateRange,
  revalidateUniquePeers,
} from "./commitCellValue.ts";
import { ValidationStore } from "./ValidationStore.ts";
import type { CellAddress, CellValue, ValidationRule } from "./types.ts";

function setup(data: CellValue[][]) {
  const dataModel = new DataModel(data.length, data[0].length, data);
  const validationStore = new ValidationStore();
  const set = (r0: number, c0: number, r1: number, c1: number, rule: ValidationRule | null) =>
    validationStore.setValidation({ start: { row: r0, col: c0 }, end: { row: r1, col: c1 } }, rule);
  const write = (row: number, col: number, value: CellValue) => {
    const address: CellAddress = { row, col };
    const ok = commitCellValue(address, value, "edit", { dataModel, validationStore });
    if (ok) revalidateUniquePeers(dataModel, validationStore, [address]);
    return ok;
  };
  return { dataModel, validationStore, set, write };
}

const flagged = (dm: DataModel) => dm.getWarnings().map((w) => `${w.address.row},${w.address.col}`);

describe("unique rule", () => {
  it("flags both duplicates and clears both when one is fixed", () => {
    const { dataModel, set, write, validationStore } = setup([["a"], ["b"], ["c"]]);
    set(0, 0, 2, 0, { type: "unique" });
    revalidateAll(dataModel, validationStore);
    expect(flagged(dataModel)).toEqual([]);

    write(2, 0, "a");
    expect(flagged(dataModel)).toEqual(["0,0", "2,0"]);
    expect(dataModel.getWarningMessage(0, 0)).toBe("Duplicate value");

    write(0, 0, "z");
    expect(flagged(dataModel)).toEqual([]);
  });

  it("ignores blanks, surrounding whitespace and optionally case", () => {
    const { dataModel, set, validationStore } = setup([[null], [""], [" x "], ["x"], ["X"]]);
    set(0, 0, 4, 0, { type: "unique" });
    revalidateAll(dataModel, validationStore);
    expect(flagged(dataModel)).toEqual(["2,0", "3,0"]);
    set(0, 0, 4, 0, { type: "unique", ignoreCase: true });
    revalidateAll(dataModel, validationStore);
    expect(flagged(dataModel)).toEqual(["2,0", "3,0", "4,0"]);
  });

  it("supports composite keys across columns", () => {
    const { dataModel, set, write, validationStore } = setup([
      ["Kato", "1990", "x"],
      ["Kato", "1991", "x"],
      ["Sato", "1990", "x"],
    ]);
    set(0, 0, 2, 1, { type: "unique", columns: [0, 1] });
    revalidateAll(dataModel, validationStore);
    expect(flagged(dataModel)).toEqual([]);
    write(1, 1, "1990");
    expect(flagged(dataModel)).toEqual(["0,0", "0,1", "1,0", "1,1"]);
    write(1, 0, "Ito");
    expect(flagged(dataModel)).toEqual([]);
  });

  it("rejects a duplicate in reject mode but not a self-overwrite", () => {
    const { dataModel, set, write } = setup([["a"], ["b"]]);
    set(0, 0, 1, 0, { type: "unique", mode: "reject" });
    expect(write(1, 0, "a")).toBe(false);
    expect(dataModel.getValue(1, 0)).toBe("b");
    expect(write(0, 0, "a ")).toBe(true);
  });

  it("only compares cells sharing the same rule object", () => {
    const { dataModel, set, validationStore } = setup([
      ["a", "a"],
      ["a", "q"],
    ]);
    set(0, 0, 1, 0, { type: "unique" });
    set(0, 1, 1, 1, { type: "unique" });
    revalidateAll(dataModel, validationStore);
    expect(flagged(dataModel)).toEqual(["0,0", "1,0"]);
  });

  it("follows column insert/delete in composite keys", () => {
    const { validationStore } = setup([["a", "b"]]);
    validationStore.setValidation(
      { start: { row: 0, col: 0 }, end: { row: 0, col: 1 } },
      { type: "unique", columns: [0, 1] },
    );
    validationStore.shiftAxis("col", 0, 1);
    const rule = validationStore.getValidation(0, 2);
    expect(rule).toMatchObject({ columns: [1, 2] });
  });
});

describe("required", () => {
  it("flags blank and whitespace-only cells on revalidation", () => {
    const { dataModel, set, write, validationStore } = setup([["a"], [null], ["  "]]);
    set(0, 0, 2, 0, { type: "text", required: true });
    revalidateRange(dataModel, validationStore, {
      start: { row: 0, col: 0 },
      end: { row: 2, col: 0 },
    });
    expect(flagged(dataModel)).toEqual(["1,0", "2,0"]);
    expect(dataModel.getWarningMessage(1, 0)).toBe("Value is required");
    write(1, 0, "b");
    expect(flagged(dataModel)).toEqual(["2,0"]);
  });

  it("lets custom validators read other cells", () => {
    const { dataModel, set, validationStore } = setup([["a", "a"]]);
    set(0, 1, 0, 1, {
      type: "custom",
      validate: (v, a, ctx) => (v === ctx.getValue(a.row, 0) ? true : "must match A"),
    });
    revalidateAll(dataModel, validationStore);
    expect(flagged(dataModel)).toEqual([]);
    dataModel.setValue(0, 0, "z");
    revalidateAll(dataModel, validationStore);
    expect(flagged(dataModel)).toEqual(["0,1"]);
  });
});

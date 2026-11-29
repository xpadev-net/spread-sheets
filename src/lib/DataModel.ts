import type { CellAddress, CellRange, CellValue } from "./types.ts";

function key(row: number, col: number): string {
  return `${row},${col}`;
}

export type DataModelChangeListener = (address: CellAddress | null) => void;

/**
 * Sparse in-memory cell store. Pure get/set — no file/network I/O.
 * Cells that were never written read as `null`.
 */
export class DataModel {
  #rows: number;
  #cols: number;
  #cells = new Map<string, CellValue>();
  #warningMessages = new Map<string, string>();
  #listeners = new Set<DataModelChangeListener>();

  constructor(rows: number, cols: number, initialData?: CellValue[][]) {
    this.#rows = rows;
    this.#cols = cols;
    if (initialData) this.loadSnapshot(initialData);
  }

  get rows(): number {
    return this.#rows;
  }

  get cols(): number {
    return this.#cols;
  }

  assertInBounds(address: CellAddress): void {
    if (
      address.row < 0 ||
      address.row >= this.#rows ||
      address.col < 0 ||
      address.col >= this.#cols
    ) {
      throw new RangeError(
        `Cell address (${address.row}, ${address.col}) is out of bounds for a ${this.#rows}x${this.#cols} sheet`,
      );
    }
  }

  getValue(row: number, col: number): CellValue {
    this.assertInBounds({ row, col });
    return this.#cells.get(key(row, col)) ?? null;
  }

  /** Writes the raw value without validation — validation happens in commitCellValue. */
  setValue(row: number, col: number, value: CellValue): void {
    this.assertInBounds({ row, col });
    const k = key(row, col);
    if (value === null) {
      this.#cells.delete(k);
    } else {
      this.#cells.set(k, value);
    }
    this.#notify({ row, col });
  }

  hasWarning(row: number, col: number): boolean {
    return this.#warningMessages.has(key(row, col));
  }

  getWarningMessage(row: number, col: number): string | null {
    return this.#warningMessages.get(key(row, col)) ?? null;
  }

  setWarning(row: number, col: number, warning: boolean, message?: string): void {
    const k = key(row, col);
    if (warning) this.#warningMessages.set(k, message ?? "Invalid value");
    else this.#warningMessages.delete(k);
    this.#notify({ row, col });
  }

  /** Every cell carrying a warning marker with its message, in row-major order. */
  getWarnings(): { address: CellAddress; message: string }[] {
    const out: { address: CellAddress; message: string }[] = [];
    for (const [k, message] of this.#warningMessages) {
      const [row, col] = k.split(",").map(Number);
      out.push({ address: { row, col }, message });
    }
    return out.sort((a, b) => a.address.row - b.address.row || a.address.col - b.address.col);
  }

  /**
   * Changes the sheet dimensions in place. Cells (and warnings) that fall
   * outside the new bounds are dropped; the rest are kept. Notifies once.
   */
  resize(rows: number, cols: number): void {
    if (rows === this.#rows && cols === this.#cols) return;
    this.#rows = rows;
    this.#cols = cols;
    for (const map of [this.#cells, this.#warningMessages] as Map<string, unknown>[]) {
      for (const k of [...map.keys()]) {
        const [r, c] = k.split(",").map(Number);
        if (r >= rows || c >= cols) map.delete(k);
      }
    }
    this.#notify(null);
  }

  /**
   * Inserts (`delta > 0`) blank rows/cols before index `at`, or deletes
   * (`delta < 0`) `-delta` rows/cols starting at `at`, shifting cells and
   * warnings and changing the sheet's dimensions accordingly.
   */
  shiftAxis(axis: "row" | "col", at: number, delta: number): void {
    if (delta === 0) return;
    const count = Math.abs(delta);
    const remap = (index: number): number | null => {
      if (delta > 0) return index >= at ? index + count : index;
      if (index < at) return index;
      if (index < at + count) return null;
      return index - count;
    };
    for (const map of [this.#cells, this.#warningMessages] as Map<string, unknown>[]) {
      const entries = [...map.entries()];
      map.clear();
      for (const [k, v] of entries) {
        const [r, c] = k.split(",").map(Number);
        const n = remap(axis === "row" ? r : c);
        if (n === null) continue;
        map.set(axis === "row" ? key(n, c) : key(r, n), v);
      }
    }
    if (axis === "row") this.#rows += delta;
    else this.#cols += delta;
    this.#notify(null);
  }

  /**
   * Addresses of cells holding a value inside `range`, in row-major order.
   * Walks whichever is smaller — the range or the sparse store — so a
   * select-all on a huge, mostly empty sheet stays proportional to the data.
   */
  getNonEmptyAddresses(range: CellRange): CellAddress[] {
    const { start, end } = range;
    const area = (end.row - start.row + 1) * (end.col - start.col + 1);
    const out: CellAddress[] = [];
    if (area <= this.#cells.size) {
      for (let r = start.row; r <= end.row; r++) {
        for (let c = start.col; c <= end.col; c++) {
          if (this.#cells.has(key(r, c))) out.push({ row: r, col: c });
        }
      }
      return out;
    }
    for (const k of this.#cells.keys()) {
      const [row, col] = k.split(",").map(Number);
      if (row >= start.row && row <= end.row && col >= start.col && col <= end.col) {
        out.push({ row, col });
      }
    }
    return out.sort((a, b) => a.row - b.row || a.col - b.col);
  }

  /**
   * Bottom-right corner of the used area (max row / max col among cells whose
   * value is not empty or ""), or null when the sheet is empty. O(stored cells).
   */
  getUsedExtent(): CellAddress | null {
    let row = -1;
    let col = -1;
    for (const [k, v] of this.#cells) {
      if (v === "" || v === undefined) continue;
      const [r, c] = k.split(",").map(Number);
      if (r > row) row = r;
      if (c > col) col = c;
    }
    return row < 0 ? null : { row, col };
  }

  getRangeValues(range: CellRange): CellValue[][] {
    const out: CellValue[][] = [];
    for (let r = range.start.row; r <= range.end.row; r++) {
      const rowValues: CellValue[] = [];
      for (let c = range.start.col; c <= range.end.col; c++) {
        rowValues.push(this.getValue(r, c));
      }
      out.push(rowValues);
    }
    return out;
  }

  getSnapshot(): CellValue[][] {
    return this.getRangeValues({
      start: { row: 0, col: 0 },
      end: { row: this.#rows - 1, col: this.#cols - 1 },
    });
  }

  loadSnapshot(data: CellValue[][]): void {
    if (data.length !== this.#rows) {
      throw new RangeError(`setData expected ${this.#rows} rows, received ${data.length}`);
    }
    this.#cells.clear();
    this.#warningMessages.clear();
    for (let r = 0; r < data.length; r++) {
      const row = data[r];
      if (row.length !== this.#cols) {
        throw new RangeError(
          `setData expected ${this.#cols} columns on row ${r}, received ${row.length}`,
        );
      }
      for (let c = 0; c < row.length; c++) {
        const value = row[c];
        if (value !== null) this.#cells.set(key(r, c), value);
      }
    }
    this.#notify(null);
  }

  onChange(listener: DataModelChangeListener): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #notify(address: CellAddress | null): void {
    for (const listener of this.#listeners) {
      listener(address);
    }
  }
}

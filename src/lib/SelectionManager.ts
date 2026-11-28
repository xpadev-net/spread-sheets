import { type CellAddress, type CellRange, normalizeRange } from "./types.ts";

export type SelectionChangeListener = (range: CellRange) => void;

/** Active-cell / range selection with anchor + focus, framework-agnostic. */
export class SelectionManager {
  #rows: number;
  #cols: number;
  #anchor: CellAddress = { row: 0, col: 0 };
  #focus: CellAddress = { row: 0, col: 0 };
  #isHidden: (axis: "row" | "col", index: number) => boolean = () => false;
  #listeners = new Set<SelectionChangeListener>();

  constructor(rows: number, cols: number) {
    this.#rows = rows;
    this.#cols = cols;
  }

  get anchor(): CellAddress {
    return this.#anchor;
  }

  get focus(): CellAddress {
    return this.#focus;
  }

  getRange(): CellRange {
    return normalizeRange({ start: this.#anchor, end: this.#focus });
  }

  #clamp(address: CellAddress): CellAddress {
    return {
      row: Math.max(0, Math.min(this.#rows - 1, address.row)),
      col: Math.max(0, Math.min(this.#cols - 1, address.col)),
    };
  }

  /** Updates the bounds and clamps the current selection into them. */
  resize(rows: number, cols: number): void {
    if (rows === this.#rows && cols === this.#cols) return;
    this.#rows = rows;
    this.#cols = cols;
    this.#anchor = this.#clamp(this.#anchor);
    this.#focus = this.#clamp(this.#focus);
    this.#notify();
  }

  /** Click / programmatic move: sets both anchor and focus unless extend is true. */
  moveTo(address: CellAddress, extend: boolean): void {
    const clamped = this.#clamp(address);
    this.#focus = clamped;
    if (!extend) this.#anchor = clamped;
    this.#notify();
  }

  setRange(range: CellRange): void {
    this.#anchor = this.#clamp(range.start);
    this.#focus = this.#clamp(range.end);
    this.#notify();
  }

  /** Rows/columns for which this returns true are stepped over by `moveBy`. */
  setHiddenPredicate(isHidden: (axis: "row" | "col", index: number) => boolean): void {
    this.#isHidden = isHidden;
  }

  moveBy(dRow: number, dCol: number, extend: boolean): void {
    // Steps over hidden rows/columns; stays put when only hidden ones remain.
    const step = (axis: "row" | "col", from: number, delta: number, max: number): number => {
      if (delta === 0) return from;
      const dir = Math.sign(delta);
      let index = from + delta;
      while (index >= 0 && index < max && this.#isHidden(axis, index)) index += dir;
      if (index >= 0 && index < max) return index;
      // Ran off the end: settle on the last visible index, never moving backwards.
      let edge = dir > 0 ? max - 1 : 0;
      while (edge !== from && this.#isHidden(axis, edge)) edge -= dir;
      return dir > 0 ? Math.max(edge, from) : Math.min(edge, from);
    };
    const row = step("row", this.#focus.row, dRow, this.#rows);
    const col = step("col", this.#focus.col, dCol, this.#cols);
    this.moveTo({ row, col }, extend);
  }

  onChange(listener: SelectionChangeListener): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #notify(): void {
    const range = this.getRange();
    for (const listener of this.#listeners) listener(range);
  }
}

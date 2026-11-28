import type { DataModel } from "./DataModel.ts";
import {
  CELL_PADDING_X,
  LINE_HEIGHT,
  WRAP_VERTICAL_PADDING,
  ellipsize,
  wrapLines,
} from "./textLayout.ts";
import { DEFAULT_THEME, type GridTheme } from "./theme.ts";
import type { ValidationStore } from "./ValidationStore.ts";
import type { CellAddress, CellRange, ColumnDef, TextOverflowMode } from "./types.ts";

export const DEFAULT_ROW_HEIGHT = 24;
export const DEFAULT_COL_WIDTH = 100;
export const HEADER_HEIGHT = 24;
export const HEADER_WIDTH = 44;
export const MIN_COL_WIDTH = 24;
export const MIN_ROW_HEIGHT = 16;
/** Least viewport size (px) the scrolling pane keeps when frozen strips are large. */
const MIN_SCROLL_PANE = 48;
export const CHECKBOX_SIZE = 14;
const RESIZE_HIT_TOLERANCE = 4;

export function columnLabel(col: number): string {
  let n = col;
  let label = "";
  do {
    label = String.fromCharCode(65 + (n % 26)) + label;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return label;
}

/** Binary search the largest prefix-sum index i such that offsets[i] <= x. */
function offsetAt(offsets: number[], x: number): number {
  if (x <= 0) return 0;
  let lo = 0;
  let hi = offsets.length - 2; // offsets.length - 1 is the final total, not a valid index
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (offsets[mid] <= x) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export type VisibleRange = {
  startRow: number;
  endRow: number;
  startCol: number;
  endCol: number;
};

export type DrawParams = {
  scrollLeft: number;
  scrollTop: number;
  viewportWidth: number;
  viewportHeight: number;
  selection: CellRange;
  activeCell: CellAddress;
  theme?: GridTheme;
};

/**
 * Canvas draw routines + geometry (row/col offsets) + hit-testing.
 * Framework-agnostic: takes a CanvasRenderingContext2D, owns no DOM nodes.
 */
export class GridRenderer {
  #dataModel: DataModel;
  #validationStore: ValidationStore | null;
  #colOffsets: number[]; // prefix sums, length cols + 1
  #rowOffsets: number[]; // prefix sums, length rows + 1
  #overflow: TextOverflowMode[]; // per column, length cols
  #align: ColumnDef["align"][] = [];
  #format: ColumnDef["format"][] = [];
  #defaultRowHeight: number;
  // Hidden rows/columns keep a zero-size slot in the offsets; the map holds
  // the size to restore on show.
  #freezeRows = 0;
  #freezeCols = 0;
  // Last drawn viewport size, used to cap how much of it the frozen strips may take.
  #viewW = 0;
  #viewH = 0;
  #hiddenCols = new Map<number, number>();
  #hiddenRows = new Map<number, number>();
  // true until the row is explicitly resized (drag or the setRowHeight
  // API) — while true, wrap-mode overflow auto-grows the row to fit.
  #autoRowHeight: boolean[];
  #fitCursor = 0;
  #fitDirty = false;
  #everFit = false;
  #fitFont: string | null = null;
  #headers: (string | undefined)[]; // per column; falls back to the A/B/C label when unset

  constructor(
    dataModel: DataModel,
    columns?: ColumnDef[],
    validationStore?: ValidationStore | null,
    defaultRowHeight = DEFAULT_ROW_HEIGHT,
  ) {
    this.#dataModel = dataModel;
    this.#validationStore = validationStore ?? null;
    this.#defaultRowHeight = defaultRowHeight;
    this.#colOffsets = [0];
    this.#overflow = [];
    this.#align = [];
    this.#format = [];
    this.#headers = [];
    for (let c = 0; c < dataModel.cols; c++) {
      const width = columns?.[c]?.width ?? DEFAULT_COL_WIDTH;
      this.#colOffsets.push(this.#colOffsets[c] + width);
      this.#overflow.push(columns?.[c]?.overflow ?? "ellipsis");
      this.#align.push(columns?.[c]?.align);
      this.#format.push(columns?.[c]?.format);
      this.#headers.push(columns?.[c]?.header);
    }
    this.#rowOffsets = [0];
    this.#autoRowHeight = [];
    for (let r = 0; r < dataModel.rows; r++) {
      this.#rowOffsets.push(this.#rowOffsets[r] + defaultRowHeight);
      this.#autoRowHeight.push(true);
    }
    this.#fitDirty = this.#overflow.includes("wrap");
    for (let c = 0; c < dataModel.cols; c++)
      if (columns?.[c]?.hidden) this.setColumnHidden(c, true);
  }

  isColumnHidden(col: number): boolean {
    return this.#hiddenCols.has(col);
  }

  isRowHidden(row: number): boolean {
    return this.#hiddenRows.has(row);
  }

  /** Collapses the column to zero width (or restores its previous width). */
  setColumnHidden(col: number, hidden: boolean): void {
    if (hidden === this.#hiddenCols.has(col)) return;
    const width = this.getColWidth(col);
    const delta = hidden ? -width : this.#hiddenCols.get(col)!;
    if (hidden) this.#hiddenCols.set(col, width);
    else this.#hiddenCols.delete(col);
    for (let i = col + 1; i < this.#colOffsets.length; i++) this.#colOffsets[i] += delta;
    this.invalidateRowFit();
  }

  setRowHidden(row: number, hidden: boolean): void {
    if (hidden === this.#hiddenRows.has(row)) return;
    const height = this.getRowHeight(row);
    const delta = hidden ? -height : this.#hiddenRows.get(row)!;
    if (hidden) this.#hiddenRows.set(row, height);
    else this.#hiddenRows.delete(row);
    for (let i = row + 1; i < this.#rowOffsets.length; i++) this.#rowOffsets[i] += delta;
  }

  /**
   * Rebuilds geometry after the data model's dimensions or the `columns`
   * config changed. Column widths/overflow/headers come from `columns`
   * again (runtime column resizes are reset); row heights of surviving rows
   * are kept.
   */
  reconfigure(columns?: ColumnDef[]): void {
    const { rows, cols } = this.#dataModel;
    const heights: number[] = [];
    const auto = this.#autoRowHeight;
    const hiddenRows = this.#hiddenRows;
    for (let r = 0; r < Math.min(rows, auto.length); r++)
      heights.push(hiddenRows.get(r) ?? this.getRowHeight(r));
    this.#hiddenRows = new Map();
    this.#hiddenCols = new Map();
    this.#colOffsets = [0];
    this.#overflow = [];
    this.#align = [];
    this.#format = [];
    this.#headers = [];
    for (let c = 0; c < cols; c++) {
      this.#colOffsets.push(this.#colOffsets[c] + (columns?.[c]?.width ?? DEFAULT_COL_WIDTH));
      this.#overflow.push(columns?.[c]?.overflow ?? "ellipsis");
      this.#align.push(columns?.[c]?.align);
      this.#format.push(columns?.[c]?.format);
      this.#headers.push(columns?.[c]?.header);
    }
    this.#rowOffsets = [0];
    this.#autoRowHeight = [];
    for (let r = 0; r < rows; r++) {
      this.#rowOffsets.push(this.#rowOffsets[r] + (heights[r] ?? this.#defaultRowHeight));
      this.#autoRowHeight.push(auto[r] ?? true);
    }
    // Rows keep their hidden state; columns take it from `columns` again,
    // like their widths.
    for (const r of hiddenRows.keys()) if (r < rows) this.setRowHidden(r, true);
    for (let c = 0; c < cols; c++) if (columns?.[c]?.hidden) this.setColumnHidden(c, true);
    this.invalidateRowFit();
  }

  /**
   * Mirrors a DataModel row/column insert (`delta > 0`) or delete
   * (`delta < 0`) in the geometry: surviving rows keep their heights (and
   * auto-fit flag), surviving columns keep their width/overflow/align/
   * format/header; inserted ones get defaults. Call after the model's
   * dimensions have changed.
   */
  shiftAxis(axis: "row" | "col", at: number, delta: number): void {
    const splice = <T>(arr: T[], fill: T): T[] => {
      // concat, not splice(...spread): a huge insert would exceed the
      // engine's argument limit.
      if (delta > 0) {
        return arr.slice(0, at).concat(
          Array.from({ length: delta }, () => fill),
          arr.slice(at),
        );
      }
      const out = arr.slice();
      out.splice(at, -delta);
      return out;
    };
    if (axis === "row") {
      const heights: number[] = [];
      for (let r = 0; r < this.#autoRowHeight.length; r++)
        heights.push(this.#hiddenRows.get(r) ?? this.getRowHeight(r));
      const hidden = splice(
        heights.map((_, r) => this.#hiddenRows.has(r)),
        false,
      );
      const h = splice(heights, this.#defaultRowHeight);
      this.#autoRowHeight = splice(this.#autoRowHeight, true);
      this.#rowOffsets = [0];
      this.#hiddenRows = new Map();
      for (let r = 0; r < h.length; r++) {
        this.#rowOffsets.push(this.#rowOffsets[r] + (hidden[r] ? 0 : h[r]));
        if (hidden[r]) this.#hiddenRows.set(r, h[r]);
      }
    } else {
      const widths: number[] = [];
      for (let c = 0; c < this.#overflow.length; c++)
        widths.push(this.#hiddenCols.get(c) ?? this.getColWidth(c));
      const hidden = splice(
        widths.map((_, c) => this.#hiddenCols.has(c)),
        false,
      );
      const w = splice(widths, DEFAULT_COL_WIDTH);
      this.#overflow = splice(this.#overflow, "ellipsis" as TextOverflowMode);
      this.#align = splice(this.#align, undefined);
      this.#format = splice(this.#format, undefined);
      this.#headers = splice(this.#headers, undefined);
      this.#colOffsets = [0];
      this.#hiddenCols = new Map();
      for (let c = 0; c < w.length; c++) {
        this.#colOffsets.push(this.#colOffsets[c] + (hidden[c] ? 0 : w[c]));
        if (hidden[c]) this.#hiddenCols.set(c, w[c]);
      }
    }
    this.invalidateRowFit();
  }

  /**
   * Applies only the presentation options (`align`, `format`) of `columns`
   * without touching widths, so runtime column resizes survive and an
   * inline `format` function doesn't force a full geometry reset.
   */
  setColumnPresentation(columns?: ColumnDef[]): void {
    const { cols } = this.#dataModel;
    this.#align = [];
    this.#format = [];
    for (let c = 0; c < cols; c++) {
      this.#align.push(columns?.[c]?.align);
      this.#format.push(columns?.[c]?.format);
    }
    this.setFrozen(this.#freezeRows, this.#freezeCols);
    this.invalidateRowFit();
  }

  /** Header text for a column (custom header, else A/B/C…), for assistive-tech announcements. */
  getColumnHeader(col: number): string {
    return this.#headers[col] ?? columnLabel(col);
  }

  getColWidth(col: number): number {
    return this.#colOffsets[col + 1] - this.#colOffsets[col];
  }

  getColX(col: number): number {
    return this.#colOffsets[col];
  }

  getRowHeight(row: number): number {
    return this.#rowOffsets[row + 1] - this.#rowOffsets[row];
  }

  getRowY(row: number): number {
    return this.#rowOffsets[row];
  }

  setColWidth(col: number, width: number): void {
    const clamped = Math.max(MIN_COL_WIDTH, width);
    if (this.#hiddenCols.has(col)) {
      this.#hiddenCols.set(col, clamped);
      return;
    }
    const delta = clamped - this.getColWidth(col);
    if (delta === 0) return;
    for (let i = col + 1; i < this.#colOffsets.length; i++) this.#colOffsets[i] += delta;
    this.invalidateRowFit();
  }

  /** Explicit resize (drag or API): pins the row's height and stops auto-fit from touching it. */
  setRowHeight(row: number, height: number): void {
    this.#autoRowHeight[row] = false;
    this.#applyRowHeight(row, height);
  }

  #applyRowHeight(row: number, height: number): void {
    const clamped = Math.max(MIN_ROW_HEIGHT, height);
    if (this.#hiddenRows.has(row)) {
      this.#hiddenRows.set(row, clamped);
      return;
    }
    const delta = clamped - this.getRowHeight(row);
    if (delta === 0) return;
    for (let i = row + 1; i < this.#rowOffsets.length; i++) this.#rowOffsets[i] += delta;
  }

  /**
   * Grows rows whose height hasn't been explicitly set so wrapped text that
   * needs more than one line is no longer clipped. Only considers the
   * currently visible columns (consistent with this renderer's
   * virtualization elsewhere) — a row can grow further once a wrapped cell
   * further right scrolls into view.
   */
  #autoFitRowHeights(ctx: CanvasRenderingContext2D, visible: VisibleRange): void {
    // Rows the background pass has already measured (with every wrap
    // column) are left alone, so scrolling horizontally never changes
    // them. Not-yet-measured rows only grow here, from the visible wrap
    // columns — the cheap estimate that keeps the first paint fast; the
    // background pass settles them afterwards.
    const wrapCols: number[] = [];
    for (let c = 0; c < this.getEffectiveFrozen().cols; c++)
      if (this.#overflow[c] === "wrap") wrapCols.push(c);
    for (let c = visible.startCol; c <= visible.endCol; c++)
      if (this.#overflow[c] === "wrap") wrapCols.push(c);
    if (wrapCols.length > 0) this.#everFit = true;
    for (let r = this.#fitCursor; r < this.getEffectiveFrozen().rows; r++) {
      if (!this.#autoRowHeight[r] || this.#hiddenRows.has(r)) continue;
      const desired = this.#fitHeight(ctx, r, wrapCols);
      if (desired > this.getRowHeight(r)) this.#applyRowHeight(r, desired);
    }
    for (let r = Math.max(visible.startRow, this.#fitCursor); r <= visible.endRow; r++) {
      if (!this.#autoRowHeight[r] || this.#hiddenRows.has(r)) continue;
      const desired = this.#fitHeight(ctx, r, wrapCols);
      if (desired > this.getRowHeight(r)) this.#applyRowHeight(r, desired);
    }
  }

  #wrapColumns(): number[] {
    const cols: number[] = [];
    for (let c = 0; c < this.#dataModel.cols; c++) if (this.#overflow[c] === "wrap") cols.push(c);
    return cols;
  }

  #fitHeight(ctx: CanvasRenderingContext2D, r: number, wrapCols: number[]): number {
    let maxLines = 1;
    for (const c of wrapCols) {
      const value = this.#dataModel.getValue(r, c);
      if (value === null) continue;
      const maxWidth = this.getColWidth(c) - CELL_PADDING_X * 2;
      if (maxWidth <= 0) continue;
      const lines = wrapLines(ctx, this.#format[c]?.(value) ?? String(value), maxWidth).length;
      if (lines > maxLines) maxLines = lines;
    }
    return Math.max(
      this.#defaultRowHeight,
      maxLines * LINE_HEIGHT + WRAP_VERTICAL_PADDING * 2,
      MIN_ROW_HEIGHT,
    );
  }

  /** Restarts background row pre-fitting (call after data, column width or overflow changes). */
  invalidateRowFit(): void {
    this.#fitCursor = 0;
    // With no wrap columns there is nothing to measure — unless an earlier
    // pass enlarged rows that now need resetting to their default height.
    this.#fitDirty = this.#everFit || this.#overflow.includes("wrap");
  }

  /** True while rows beyond what has been drawn still need their wrap height measured. */
  hasPendingRowFit(): boolean {
    return this.#fitDirty && this.#fitFont !== null && this.#fitCursor < this.#dataModel.rows;
  }

  /**
   * Measures wrap-mode row heights for rows that haven't been drawn yet,
   * in time-boxed chunks, so the total scroll height converges up front
   * instead of changing (and making the scrollbar jump) as rows scroll
   * into view. Uses all wrap columns, so a row doesn't grow later when a
   * wrapped cell further right scrolls in. Row offsets are rebuilt once per
   * chunk rather than once per row.
   */
  prefitRows(ctx: CanvasRenderingContext2D, budgetMs: number): void {
    if (!this.hasPendingRowFit() || this.#fitFont === null) return;
    ctx.save();
    ctx.font = this.#fitFont;
    const rows = this.#dataModel.rows;
    const wrapCols = this.#wrapColumns();
    if (wrapCols.length > 0) this.#everFit = true;
    const deadline = performance.now() + budgetMs;
    const start = this.#fitCursor;
    const heights: number[] = [];
    let r = start;
    for (; r < rows; r++) {
      heights.push(
        this.#autoRowHeight[r] ? this.#fitHeight(ctx, r, wrapCols) : this.getRowHeight(r),
      );
      if ((r & 15) === 15 && performance.now() > deadline) {
        r++;
        break;
      }
    }
    ctx.restore();
    const end = start + heights.length;
    const oldEnd = this.#rowOffsets[end];
    let offset = this.#rowOffsets[start];
    for (let i = 0; i < heights.length; i++) {
      offset += heights[i];
      this.#rowOffsets[start + i + 1] = offset;
    }
    const delta = offset - oldEnd;
    if (delta !== 0)
      for (let i = end + 1; i < this.#rowOffsets.length; i++) this.#rowOffsets[i] += delta;
    this.#fitCursor = r;
    if (r >= rows) {
      this.#fitDirty = false;
      if (wrapCols.length === 0) this.#everFit = false;
    }
  }

  getColumnOverflow(col: number): TextOverflowMode {
    return this.#overflow[col] ?? "ellipsis";
  }

  setColumnOverflow(col: number, mode: TextOverflowMode): void {
    this.#overflow[col] = mode;
    this.invalidateRowFit();
  }

  totalWidth(): number {
    return this.#colOffsets[this.#dataModel.cols];
  }

  totalHeight(): number {
    return this.#rowOffsets[this.#dataModel.rows];
  }

  #colAt(x: number): number {
    return Math.min(this.#dataModel.cols - 1, offsetAt(this.#colOffsets, x));
  }

  #rowAt(y: number): number {
    return Math.min(this.#dataModel.rows - 1, offsetAt(this.#rowOffsets, y));
  }

  /** Number of leading rows / columns pinned in place while scrolling. */
  getFrozen(): { rows: number; cols: number } {
    return { rows: this.#freezeRows, cols: this.#freezeCols };
  }

  setFrozen(rows: number, cols: number): void {
    this.#freezeRows = Math.max(0, Math.min(rows, this.#dataModel.rows - 1));
    this.#freezeCols = Math.max(0, Math.min(cols, this.#dataModel.cols - 1));
  }

  /**
   * Frozen counts actually applied: the requested counts, reduced so the
   * scrolling pane keeps at least MIN_SCROLL_PANE px of the viewport.
   */
  getEffectiveFrozen(): { rows: number; cols: number } {
    let cols = this.#freezeCols;
    let rows = this.#freezeRows;
    if (this.#viewW > 0) {
      const limit = this.#viewW - HEADER_WIDTH - MIN_SCROLL_PANE;
      while (cols > 0 && this.#colOffsets[cols] > limit) cols--;
    }
    if (this.#viewH > 0) {
      const limit = this.#viewH - HEADER_HEIGHT - MIN_SCROLL_PANE;
      while (rows > 0 && this.#rowOffsets[rows] > limit) rows--;
    }
    return { rows, cols };
  }

  /** Total width of the frozen columns (0 when none). */
  frozenWidth(): number {
    return this.#colOffsets[this.getEffectiveFrozen().cols] ?? 0;
  }

  frozenHeight(): number {
    return this.#rowOffsets[this.getEffectiveFrozen().rows] ?? 0;
  }

  /** Content-space x for a canvas x (header offset removed), undoing scroll only outside the frozen strip. */
  #contentX(canvasX: number, scrollLeft: number): number {
    const g = canvasX - HEADER_WIDTH;
    return g < this.frozenWidth() ? g : g + scrollLeft;
  }

  #contentY(canvasY: number, scrollTop: number): number {
    const g = canvasY - HEADER_HEIGHT;
    return g < this.frozenHeight() ? g : g + scrollTop;
  }

  /** Canvas x of a column's left edge. */
  colScreenX(col: number, scrollLeft: number): number {
    return (
      HEADER_WIDTH + this.getColX(col) - (col < this.getEffectiveFrozen().cols ? 0 : scrollLeft)
    );
  }

  rowScreenY(row: number, scrollTop: number): number {
    return (
      HEADER_HEIGHT + this.getRowY(row) - (row < this.getEffectiveFrozen().rows ? 0 : scrollTop)
    );
  }

  getVisibleRange(
    scrollLeft: number,
    scrollTop: number,
    viewportWidth: number,
    viewportHeight: number,
  ): VisibleRange {
    // Frozen rows/cols are always drawn separately; the scrolling range
    // starts after them (and after whatever the frozen strip covers).
    const startRow = Math.max(
      this.getEffectiveFrozen().rows,
      this.#rowAt(scrollTop + this.frozenHeight()),
    );
    const endRow = Math.min(this.#dataModel.rows - 1, this.#rowAt(scrollTop + viewportHeight));
    const startCol = Math.max(
      this.getEffectiveFrozen().cols,
      this.#colAt(scrollLeft + this.frozenWidth()),
    );
    const endCol = Math.min(this.#dataModel.cols - 1, this.#colAt(scrollLeft + viewportWidth));
    return { startRow, endRow, startCol, endCol };
  }

  /**
   * Maps a pointer position in canvas-local pixels (relative to the
   * viewport's top-left, i.e. NOT yet offset by scroll) to a cell address.
   * Returns null when the point falls on a header or outside the sheet.
   */
  hitTest(
    canvasX: number,
    canvasY: number,
    scrollLeft: number,
    scrollTop: number,
  ): CellAddress | null {
    if (canvasX < HEADER_WIDTH || canvasY < HEADER_HEIGHT) return null;
    const x = this.#contentX(canvasX, scrollLeft);
    const y = this.#contentY(canvasY, scrollTop);
    if (x < 0 || y < 0) return null;
    const col = this.#colAt(x);
    const row = this.#rowAt(y);
    if (row >= this.#dataModel.rows || col >= this.#dataModel.cols) return null;
    return { row, col };
  }

  /**
   * Clamped column/row lookup from canvas-local coordinates, valid anywhere
   * (header strip, grid body, or even past either edge) — unlike hitTest,
   * this never returns null. Used for header click/drag selection, where
   * the pointer is expected to be over a header, and a drag started on a
   * header may stray into the grid body or out of bounds without breaking
   * the selection.
   */
  columnAtCanvasX(canvasX: number, scrollLeft: number): number {
    return this.#colAt(Math.max(0, this.#contentX(canvasX, scrollLeft)));
  }

  rowAtCanvasY(canvasY: number, scrollTop: number): number {
    return this.#rowAt(Math.max(0, this.#contentY(canvasY, scrollTop)));
  }

  /**
   * Returns which header (column or row) canvasX/canvasY falls on, or null
   * for the grid body or the top-left corner cell.
   */
  hitTestHeader(
    canvasX: number,
    canvasY: number,
    scrollLeft: number,
    scrollTop: number,
  ): { type: "col" | "row"; index: number } | null {
    if (canvasY < HEADER_HEIGHT && canvasX >= HEADER_WIDTH) {
      return { type: "col", index: this.columnAtCanvasX(canvasX, scrollLeft) };
    }
    if (canvasX < HEADER_WIDTH && canvasY >= HEADER_HEIGHT) {
      return { type: "row", index: this.rowAtCanvasY(canvasY, scrollTop) };
    }
    return null;
  }

  /**
   * Returns the column index whose right edge is within resize tolerance of
   * canvasX, when canvasY is within the column-header strip. Null otherwise.
   */
  hitTestColumnBoundary(canvasX: number, canvasY: number, scrollLeft: number): number | null {
    if (canvasY >= HEADER_HEIGHT || canvasX < HEADER_WIDTH) return null;
    const fc = this.getEffectiveFrozen().cols;
    const col = this.#colAt(this.#contentX(canvasX, scrollLeft));
    // The last frozen column's edge (the divider) has priority; scrolled
    // edges hidden under the frozen strip are not candidates.
    const candidates = fc > 0 ? [fc - 1, col, col - 1] : [col, col - 1];
    for (const candidate of candidates) {
      if (candidate < 0 || candidate >= this.#dataModel.cols) continue;
      const edge =
        HEADER_WIDTH + this.#colOffsets[candidate + 1] - (candidate < fc ? 0 : scrollLeft);
      if (candidate >= fc && edge <= HEADER_WIDTH + this.frozenWidth()) continue;
      if (Math.abs(canvasX - edge) <= RESIZE_HIT_TOLERANCE) return candidate;
    }
    return null;
  }

  /**
   * Returns the row index whose bottom edge is within resize tolerance of
   * canvasY, when canvasX is within the row-header strip. Null otherwise.
   */
  hitTestRowBoundary(canvasX: number, canvasY: number, scrollTop: number): number | null {
    if (canvasX >= HEADER_WIDTH || canvasY < HEADER_HEIGHT) return null;
    const fr = this.getEffectiveFrozen().rows;
    const row = this.#rowAt(this.#contentY(canvasY, scrollTop));
    const candidates = fr > 0 ? [fr - 1, row, row - 1] : [row, row - 1];
    for (const candidate of candidates) {
      if (candidate < 0 || candidate >= this.#dataModel.rows) continue;
      const edge =
        HEADER_HEIGHT + this.#rowOffsets[candidate + 1] - (candidate < fr ? 0 : scrollTop);
      if (candidate >= fr && edge <= HEADER_HEIGHT + this.frozenHeight()) continue;
      if (Math.abs(canvasY - edge) <= RESIZE_HIT_TOLERANCE) return candidate;
    }
    return null;
  }

  /** Screen-space (viewport-local, header-offset-included) rect for a cell. */
  cellRect(address: CellAddress, scrollLeft: number, scrollTop: number) {
    return {
      x: this.colScreenX(address.col, scrollLeft),
      y: this.rowScreenY(address.row, scrollTop),
      width: this.getColWidth(address.col),
      height: this.getRowHeight(address.row),
    };
  }

  #drawCellText(
    ctx: CanvasRenderingContext2D,
    theme: GridTheme,
    text: string,
    x: number,
    y: number,
    width: number,
    height: number,
    mode: TextOverflowMode,
    align: "left" | "center" | "right",
  ): void {
    const maxWidth = width - CELL_PADDING_X * 2;
    if (maxWidth <= 0) return;

    // Clip to the cell's own rect: wrap mode can produce more lines than
    // fit vertically, and this stops that (or any glyph) bleeding into
    // neighboring cells instead of silently squashing the text to fit.
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, width, height);
    ctx.clip();
    ctx.fillStyle = theme.text;
    const textX =
      align === "right"
        ? x + width - CELL_PADDING_X
        : align === "center"
          ? x + width / 2
          : x + CELL_PADDING_X;
    ctx.textAlign = align;

    if (mode === "wrap") {
      const lines = wrapLines(ctx, text, maxWidth);
      let lineY = y + WRAP_VERTICAL_PADDING + LINE_HEIGHT / 2;
      for (const line of lines) {
        ctx.fillText(line, textX, lineY);
        lineY += LINE_HEIGHT;
      }
    } else {
      ctx.fillText(ellipsize(ctx, text, maxWidth), textX, y + height / 2);
    }

    ctx.restore();
  }

  #drawCheckbox(
    ctx: CanvasRenderingContext2D,
    theme: GridTheme,
    checked: boolean,
    x: number,
    y: number,
    height: number,
  ): void {
    const size = CHECKBOX_SIZE;
    const boxX = x + CELL_PADDING_X;
    const boxY = y + (height - size) / 2;
    const radius = 3;

    ctx.save();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = checked ? theme.accent : theme.checkboxBorder;
    ctx.fillStyle = checked ? theme.accent : theme.bg;

    ctx.beginPath();
    ctx.moveTo(boxX + radius, boxY);
    ctx.arcTo(boxX + size, boxY, boxX + size, boxY + size, radius);
    ctx.arcTo(boxX + size, boxY + size, boxX, boxY + size, radius);
    ctx.arcTo(boxX, boxY + size, boxX, boxY, radius);
    ctx.arcTo(boxX, boxY, boxX + size, boxY, radius);
    ctx.closePath();
    if (checked) ctx.fill();
    ctx.stroke();

    if (checked) {
      ctx.strokeStyle = theme.checkboxCheck;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(boxX + size * 0.22, boxY + size * 0.52);
      ctx.lineTo(boxX + size * 0.42, boxY + size * 0.72);
      ctx.lineTo(boxX + size * 0.8, boxY + size * 0.28);
      ctx.stroke();
    }

    ctx.restore();
  }

  #drawCell(
    ctx: CanvasRenderingContext2D,
    theme: GridTheme,
    r: number,
    c: number,
    x: number,
    y: number,
    width: number,
    rowHeight: number,
  ): void {
    ctx.strokeRect(x + 0.5, y + 0.5, width, rowHeight);

    const value = this.#dataModel.getValue(r, c);
    if (this.#validationStore?.getValidation(r, c)?.type === "checkbox") {
      this.#drawCheckbox(ctx, theme, value === true, x, y, rowHeight);
    } else if (value !== null) {
      const format = this.#format[c];
      const align = this.#align[c] ?? (typeof value === "number" ? "right" : "left");
      this.#drawCellText(
        ctx,
        theme,
        format ? format(value) : String(value),
        x,
        y,
        width,
        rowHeight,
        this.getColumnOverflow(c),
        align,
      );
    }

    if (this.#dataModel.hasWarning(r, c)) {
      // Not colour-only: the triangle carries a "!" glyph so the
      // warning is distinguishable without colour perception.
      const size = Math.min(12, width, rowHeight);
      ctx.fillStyle = theme.warning;
      ctx.beginPath();
      ctx.moveTo(x + width - size, y);
      ctx.lineTo(x + width, y);
      ctx.lineTo(x + width, y + size);
      ctx.closePath();
      ctx.fill();
      ctx.save();
      ctx.fillStyle = theme.warningText;
      ctx.font = `bold ${Math.round(size * 0.7)}px ${theme.fontFamily}`;
      ctx.textAlign = "right";
      ctx.textBaseline = "top";
      ctx.fillText("!", x + width - 1, y);
      ctx.restore();
    }
  }

  draw(ctx: CanvasRenderingContext2D, params: DrawParams): void {
    const { scrollLeft, scrollTop, viewportWidth, viewportHeight, selection, activeCell } = params;
    const theme = params.theme ?? DEFAULT_THEME;
    this.#viewW = viewportWidth;
    this.#viewH = viewportHeight;

    ctx.save();
    ctx.clearRect(0, 0, viewportWidth, viewportHeight);
    // Explicit background: the canvas otherwise inherits whatever is
    // behind it (e.g. a dark page background), making cell text unreadable.
    ctx.fillStyle = theme.bg;
    ctx.fillRect(0, 0, viewportWidth, viewportHeight);
    ctx.font = `13px ${theme.fontFamily}`;
    this.#fitFont = ctx.font;
    ctx.textBaseline = "middle";

    // Auto-fit wrap-mode rows before computing anything position-dependent
    // below — row heights (and therefore the visible range and every Y
    // offset) can change here.
    this.#autoFitRowHeights(
      ctx,
      this.getVisibleRange(scrollLeft, scrollTop, viewportWidth, viewportHeight),
    );
    const visible = this.getVisibleRange(scrollLeft, scrollTop, viewportWidth, viewportHeight);

    // Selection geometry. Edges come from on-screen positions (not content
    // offsets) so a range straddling the frozen divider stays consistent, and
    // painting is clipped to the pane(s) the range starts in: a scrolled
    // selection must slide under the frozen strips, not over them.
    const fz = this.getEffectiveFrozen();
    const paneX = HEADER_WIDTH + this.frozenWidth();
    const paneY = HEADER_HEIGHT + this.frozenHeight();
    const selX0 = this.colScreenX(selection.start.col, scrollLeft);
    const selY0 = this.rowScreenY(selection.start.row, scrollTop);
    const selX1 =
      this.colScreenX(selection.end.col, scrollLeft) + this.getColWidth(selection.end.col);
    const selY1 =
      this.rowScreenY(selection.end.row, scrollTop) + this.getRowHeight(selection.end.row);
    const selRect = {
      x: selX0,
      y: selY0,
      width: Math.max(selX1, selection.end.col >= fz.cols ? paneX : selX1) - selX0,
      height: Math.max(selY1, selection.end.row >= fz.rows ? paneY : selY1) - selY0,
    };
    const clipTo = (startRow: number, startCol: number) => {
      const left = startCol < fz.cols ? HEADER_WIDTH : paneX;
      const top = startRow < fz.rows ? HEADER_HEIGHT : paneY;
      ctx.beginPath();
      ctx.rect(left, top, Math.max(0, viewportWidth - left), Math.max(0, viewportHeight - top));
      ctx.clip();
    };
    const drawSelectionFill = () => {
      ctx.save();
      clipTo(selection.start.row, selection.start.col);
      ctx.fillStyle = theme.selectionFill;
      ctx.fillRect(selRect.x, selRect.y, selRect.width, selRect.height);
      ctx.restore();
    };
    drawSelectionFill();

    // Cell contents + gridlines. Four passes so frozen rows/columns stay put
    // and scrolled cells are clipped away from underneath them.
    ctx.strokeStyle = theme.gridLine;
    ctx.lineWidth = 1;
    const fw = this.frozenWidth();
    const fh = this.frozenHeight();
    const range = (from: number, to: number): number[] =>
      Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);
    const scrolledRows = range(visible.startRow, visible.endRow);
    const scrolledCols = range(visible.startCol, visible.endCol);
    const frozenRows = range(0, this.getEffectiveFrozen().rows - 1);
    const frozenCols = range(0, this.getEffectiveFrozen().cols - 1);
    const passes = [
      { rows: scrolledRows, cols: scrolledCols, frozenR: false, frozenC: false },
      { rows: scrolledRows, cols: frozenCols, frozenR: false, frozenC: true },
      { rows: frozenRows, cols: scrolledCols, frozenR: true, frozenC: false },
      { rows: frozenRows, cols: frozenCols, frozenR: true, frozenC: true },
    ];
    for (const pass of passes) {
      if (pass.rows.length === 0 || pass.cols.length === 0) continue;
      ctx.save();
      ctx.beginPath();
      ctx.rect(
        pass.frozenC ? HEADER_WIDTH : HEADER_WIDTH + fw,
        pass.frozenR ? HEADER_HEIGHT : HEADER_HEIGHT + fh,
        pass.frozenC ? fw : viewportWidth,
        pass.frozenR ? fh : viewportHeight,
      );
      ctx.clip();
      for (const r of pass.rows) {
        const y = this.rowScreenY(r, scrollTop);
        const rowHeight = this.getRowHeight(r);
        if (rowHeight === 0) continue;
        for (const c of pass.cols) {
          const width = this.getColWidth(c);
          if (width === 0) continue;
          this.#drawCell(ctx, theme, r, c, this.colScreenX(c, scrollLeft), y, width, rowHeight);
        }
      }
      ctx.restore();
    }
    if (fw > 0 || fh > 0) {
      ctx.strokeStyle = theme.headerBorder;
      ctx.lineWidth = 2;
      ctx.beginPath();
      if (fw > 0) {
        ctx.moveTo(HEADER_WIDTH + fw, HEADER_HEIGHT);
        ctx.lineTo(HEADER_WIDTH + fw, viewportHeight);
      }
      if (fh > 0) {
        ctx.moveTo(HEADER_WIDTH, HEADER_HEIGHT + fh);
        ctx.lineTo(viewportWidth, HEADER_HEIGHT + fh);
      }
      ctx.stroke();
      ctx.lineWidth = 1;
    }

    // Active cell border
    const activeRect = this.cellRect(activeCell, scrollLeft, scrollTop);
    ctx.save();
    clipTo(activeCell.row, activeCell.col);
    ctx.strokeStyle = theme.accent;
    ctx.lineWidth = 2;
    ctx.strokeRect(activeRect.x + 1, activeRect.y + 1, activeRect.width - 2, activeRect.height - 2);
    ctx.restore();

    // Selection border (whole range)
    ctx.save();
    clipTo(selection.start.row, selection.start.col);
    ctx.strokeStyle = theme.accent;
    ctx.lineWidth = 1;
    ctx.strokeRect(selRect.x + 0.5, selRect.y + 0.5, selRect.width - 1, selRect.height - 1);
    ctx.restore();

    // Headers
    ctx.fillStyle = theme.headerBg;
    ctx.fillRect(0, 0, viewportWidth, HEADER_HEIGHT);
    ctx.fillRect(0, 0, HEADER_WIDTH, viewportHeight);
    ctx.strokeStyle = theme.headerBorder;
    ctx.strokeRect(0.5, 0.5, viewportWidth - 1, HEADER_HEIGHT);

    ctx.fillStyle = theme.headerText;
    ctx.textAlign = "center";
    const headerCols = [
      { cols: scrolledCols, x0: HEADER_WIDTH + fw, w: viewportWidth },
      { cols: frozenCols, x0: HEADER_WIDTH, w: fw },
    ];
    const headerRows = [
      { rows: scrolledRows, y0: HEADER_HEIGHT + fh, h: viewportHeight },
      { rows: frozenRows, y0: HEADER_HEIGHT, h: fh },
    ];
    for (const group of headerCols) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(group.x0, 0, group.w, HEADER_HEIGHT);
      ctx.clip();
      for (const c of group.cols) {
        const x = this.colScreenX(c, scrollLeft);
        const width = this.getColWidth(c);
        if (width === 0) continue;
        const selected = c >= selection.start.col && c <= selection.end.col;
        if (selected) {
          ctx.fillStyle = theme.headerSelectedBg;
          ctx.fillRect(x, 0, width, HEADER_HEIGHT);
        }
        // Set explicitly each time so a selected header's colour can't leak into the next one.
        ctx.fillStyle = selected ? theme.headerSelectedText : theme.headerText;
        ctx.strokeRect(x + 0.5, 0.5, width, HEADER_HEIGHT - 1);
        const headerText = ellipsize(
          ctx,
          this.#headers[c] ?? columnLabel(c),
          Math.max(0, width - CELL_PADDING_X * 2),
        );
        ctx.fillText(headerText, x + width / 2, HEADER_HEIGHT / 2);
      }
      ctx.restore();
    }
    for (const group of headerRows) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, group.y0, HEADER_WIDTH, group.h);
      ctx.clip();
      for (const r of group.rows) {
        const y = this.rowScreenY(r, scrollTop);
        const rowHeight = this.getRowHeight(r);
        if (rowHeight === 0) continue;
        const selected = r >= selection.start.row && r <= selection.end.row;
        if (selected) {
          ctx.fillStyle = theme.headerSelectedBg;
          ctx.fillRect(0, y, HEADER_WIDTH, rowHeight);
        }
        ctx.fillStyle = selected ? theme.headerSelectedText : theme.headerText;
        ctx.strokeRect(0.5, y + 0.5, HEADER_WIDTH, rowHeight);
        ctx.fillText(String(r + 1), HEADER_WIDTH / 2, y + rowHeight / 2);
      }
      ctx.restore();
    }
    ctx.textAlign = "left";

    ctx.fillStyle = theme.headerBg;
    ctx.fillRect(0, 0, HEADER_WIDTH, HEADER_HEIGHT);
    ctx.strokeRect(0.5, 0.5, HEADER_WIDTH - 1, HEADER_HEIGHT - 1);

    ctx.restore();
  }
}

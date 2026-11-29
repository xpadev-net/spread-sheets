import type { CellRange } from "./types.ts";

export type PastePlan = {
  /** Last row/column (inclusive) that will be written. */
  endRow: number;
  endCol: number;
  /** Rows to append to the sheet before writing (expand mode only). */
  rowsToAdd: number;
  /** Rows / columns of the pasted block that don't fit and are dropped. */
  overflowRows: number;
  overflowCols: number;
};

/**
 * Works out where a pasted block lands. The block fills the selection, or
 * extends past it when larger (a smaller block tiles across the selection).
 * Rows beyond the sheet are appended when `expandRows`; columns can never
 * grow, so those — and rows when not expanding — are reported as overflow.
 */
export function planPaste(
  selection: CellRange,
  srcRows: number,
  srcCols: number,
  sheetRows: number,
  sheetCols: number,
  expandRows: boolean,
): PastePlan {
  const selRows = selection.end.row - selection.start.row + 1;
  const selCols = selection.end.col - selection.start.col + 1;
  const wantEndRow = selection.start.row + Math.max(selRows, srcRows) - 1;
  const wantEndCol = selection.start.col + Math.max(selCols, srcCols) - 1;
  const rowsToAdd = expandRows ? Math.max(0, wantEndRow - (sheetRows - 1)) : 0;
  const endRow = Math.min(wantEndRow, sheetRows + rowsToAdd - 1);
  const endCol = Math.min(wantEndCol, sheetCols - 1);
  // Only source data counts as lost; a selection bigger than the sheet can't be.
  const lastSrcRow = selection.start.row + srcRows - 1;
  const lastSrcCol = selection.start.col + srcCols - 1;
  return {
    endRow,
    endCol,
    rowsToAdd,
    overflowRows: Math.max(0, lastSrcRow - endRow),
    overflowCols: Math.max(0, lastSrcCol - endCol),
  };
}

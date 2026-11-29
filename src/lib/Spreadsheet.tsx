import type React from "react";
import {
  forwardRef,
  useId,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import { DataModel } from "./DataModel.ts";
import { ValidationStore } from "./ValidationStore.ts";
import { SelectionManager } from "./SelectionManager.ts";
import { resolveTheme } from "./theme.ts";
import { GridRenderer, columnLabel, HEADER_HEIGHT, HEADER_WIDTH } from "./GridRenderer.ts";
import {
  commitCellValue,
  revalidateAll,
  revalidateRange,
  revalidateUniquePeers,
  revalidateUniqueRules,
  writeCellValueUnchecked,
} from "./commitCellValue.ts";
import { coerceExistingEdit, coerceValue, editorTextFor } from "./coerceValue.ts";
import { fillRange } from "./fillRange.ts";
import { HistoryManager, type HistoryBatch } from "./HistoryManager.ts";
import { planPaste } from "./pastePlan.ts";
import { parseClipboardData } from "./parseClipboard.ts";
import { matchHeaderRow } from "./pasteHeader.ts";
import {
  buildRecords,
  columnKeys,
  toDelimitedText,
  type RecordOptions,
  type TextExportOptions,
} from "./records.ts";
import { EditorOverlay, type EditorOverlayHandle, type JumpTarget } from "./EditorOverlay.tsx";
import { DropdownOverlay } from "./DropdownOverlay.tsx";
import { FillHandle } from "./FillHandle.tsx";
import { WarningTooltip } from "./WarningTooltip.tsx";
import { validationMessagesEn, type ValidationMessages } from "./messages.ts";
import {
  type CellAddress,
  type CellChangeEvent,
  type CellChangeSource,
  type CellRange,
  type CellValue,
  type ColumnDef,
  type InvalidCell,
  type TextOverflowMode,
  type ValidationErrorEvent,
  type ValidationRule,
  normalizeRange,
} from "./types.ts";

/**
 * How a pasted external grid's first row is treated: "off" (default) pastes
 * it like any other row; "skip" always drops it; "auto" drops it when it names
 * the sheet's columns (`ColumnDef.header` / `key`) and then writes each pasted
 * column into the column it names, wherever it sits in the source.
 */
export type PasteHeaderMode = "off" | "skip" | "auto";

export type SetDataOptions = {
  /**
   * Adapt the sheet's size to `data` instead of requiring an exact match:
   * `"rows"` resizes the rows only (every row must fit within `cols`; shorter
   * rows are padded), `true` resizes rows and columns (the widest row sets
   * `cols`). The new size is reported via `onStructureChange` (type
   * "setData"); update `rows` / `cols` to match.
   */
  resize?: boolean | "rows";
};

export type SpreadsheetProps = {
  rows: number;
  cols: number;
  columns?: ColumnDef[];
  initialData?: CellValue[][];
  /**
   * Evaluate existing values against the validation rules when the sheet
   * mounts and after `setData()`, flagging invalid ones with a warning.
   * Defaults to true. Values are never changed or rejected by this pass.
   */
  validateOnLoad?: boolean;
  validations?: { range: CellRange; rule: ValidationRule }[];
  onChange?: (e: CellChangeEvent) => void;
  onValidationError?: (e: ValidationErrorEvent) => void;
  onSelectionChange?: (range: CellRange) => void;
  /**
   * Fires once per user/API operation (paste, fill, delete, setRangeValues,
   * undo/redo, ...) with every cell change it committed, after the per-cell
   * `onChange` calls. Not fired when nothing changed.
   */
  onChangeBatch?: (events: CellChangeEvent[]) => void;
  /**
   * What happens to the edit box when Enter/Tab commits a value a `reject`
   * rule refuses. "discard" (default) closes it and keeps the old value;
   * "keep-editing" leaves it open on the cell with the rule's message shown,
   * so the user can fix the input or press Escape to revert.
   */
  rejectBehavior?: "discard" | "keep-editing";
  /**
   * Overrides for the built-in validation messages (e.g. `validationMessagesJa`).
   * Omitted entries fall back to English. Applies to rules evaluated after
   * mount; changing it re-evaluates existing cells.
   */
  messages?: Partial<ValidationMessages>;
  /** Focus the grid on mount. Defaults to true; set false to avoid stealing focus from other inputs. */
  autoFocus?: boolean;
  /**
   * How filling from a single numeric cell behaves: "increment" (default,
   * +1 per step) or "copy" (repeat the value, like Excel/Sheets). Filling
   * from 2+ numeric cells always continues their arithmetic series.
   */
  fillSingleNumber?: "increment" | "copy";
  /**
   * Fires after `insertRows` / `deleteRows` / `insertCols` / `deleteCols`
   * with the new dimensions. The grid shifts its data, validation rules,
   * warnings and row heights itself, but `rows` / `cols` (and `columns`,
   * for column operations) are still props: update them to match so the
   * next render agrees. Undo history is cleared by structural changes.
   */
  onStructureChange?: (e: StructureChangeEvent) => void;
  /** First-row handling of pasted external data. See `PasteHeaderMode`. Defaults to "off". */
  pasteHeader?: PasteHeaderMode;
  /** Number of leading rows kept in place while scrolling. Defaults to 0. */
  freezeRows?: number;
  /** Number of leading columns kept in place while scrolling. Defaults to 0. */
  freezeCols?: number;
  /** Fires once when a drag-resize of a column ends, if the width changed. */
  onColumnResize?: (e: ColumnResizeEvent) => void;
  /** Fires once when a drag-resize of a row ends, if the height changed. */
  onRowResize?: (e: RowResizeEvent) => void;
  /**
   * Fires on right-click (mouse) or a touch long-press released without
   * dragging, so the host can show its own menu. The clicked cell is selected
   * first unless it is already inside the selection. When provided, the
   * browser's native context menu is suppressed over the grid.
   */
  onContextMenu?: (e: ContextMenuEvent) => void;
  /**
   * What happens when pasted data runs past the last row. "expand-rows"
   * (default) appends rows like Excel/Sheets (fires `onStructureChange`, so
   * keep your `rows` prop in sync); "clip" drops the extra rows. Columns never
   * grow, so extra columns are always dropped. Whatever is dropped is
   * reported through `onPasteResult`.
   */
  pasteOverflow?: "expand-rows" | "clip";
  /**
   * Called with the parsed clipboard grid before anything is written. Return
   * a replacement grid to transform it (strings in an external paste are still
   * coerced per destination cell), `false`/`null` to cancel the paste, or
   * nothing to proceed unchanged.
   */
  onBeforePaste?: (e: BeforePasteEvent) => CellValue[][] | false | null | void;
  /** Fires after every paste that wrote or tried to write cells, summarising what happened. */
  onPasteResult?: (e: PasteResultEvent) => void;
  /** Accessible name of the grid (read by screen readers). Defaults to "スプレッドシート". */
  ariaLabel?: string;
};

export type BeforePasteEvent = {
  /** The pasted block, row-major. Strings are raw text when `raw` is true. */
  grid: CellValue[][];
  /** The selection the paste starts from (it may extend past it). */
  target: CellRange;
  /** True for text/HTML from outside the grid (values still to be coerced); false for an in-app copy. */
  raw: boolean;
};

export type PasteResultEvent = {
  /** Range the paste covered, after any row expansion. */
  range: CellRange;
  /** Cells whose value changed. */
  written: number;
  /** Cells that already held the pasted value. */
  unchanged: number;
  /** Cells refused by a `reject` validation rule. */
  rejected: CellAddress[];
  /** Rows appended to fit the paste (`pasteOverflow="expand-rows"`). */
  rowsAdded: number;
  /** Pasted rows / columns that did not fit and were dropped. */
  overflowRows: number;
  overflowCols: number;
};

export type ColumnResizeEvent = { col: number; width: number };

export type RowResizeEvent = { row: number; height: number };

export type ContextMenuEvent = {
  /** The cell under the pointer, or null over a header / outside the cells. */
  address: CellAddress | null;
  clientX: number;
  clientY: number;
  pointerType: string;
};

export type StructureChangeEvent = {
  type: "insertRows" | "deleteRows" | "insertCols" | "deleteCols" | "setData";
  /** Index of the first inserted / deleted row or column (0 for "setData"). */
  at: number;
  /** Number of rows or columns inserted / deleted (0 for "setData"). */
  count: number;
  /** Dimensions after the change. */
  rows: number;
  cols: number;
};

export type SpreadsheetHandle = {
  /** Inserts `count` blank rows before `at` (`at === rows` appends). See `onStructureChange`. */
  insertRows: (at: number, count?: number) => void;
  /** Deletes `count` rows starting at `at`. */
  deleteRows: (at: number, count?: number) => void;
  insertCols: (at: number, count?: number) => void;
  deleteCols: (at: number, count?: number) => void;
  getValue: (row: number, col: number) => CellValue;
  setValue: (row: number, col: number, value: CellValue) => boolean;
  /** Like `setValue`, but reports why a `reject`-mode rule blocked the write. */
  trySetValue: (
    row: number,
    col: number,
    value: CellValue,
  ) => { ok: true } | { ok: false; message: string };
  getRangeValues: (range: CellRange) => CellValue[][];
  setRangeValues: (
    range: CellRange,
    values: CellValue[][],
  ) => {
    applied: CellAddress[];
    rejected: CellAddress[];
    rejections: { address: CellAddress; message: string }[];
  };
  getData: () => CellValue[][];
  /**
   * The sheet as an array of objects keyed by `ColumnDef.key` (else `header`,
   * else the column index). Empty cells are `null` (or `""` with
   * `emptyValue: ""`); `skipEmptyRows` drops blank rows.
   */
  getRecords: (options?: RecordOptions) => Record<string, CellValue>[];
  /** The sheet as TSV (default) or CSV text, optionally with a header row. */
  toText: (options?: TextExportOptions) => string;
  setData: (data: CellValue[][], options?: SetDataOptions) => void;
  setValidation: (range: CellRange, rule: ValidationRule | null) => void;
  getValidation: (row: number, col: number) => ValidationRule | null;
  /**
   * Cells currently flagged invalid, in row-major order — warn-mode and
   * reject-mode alike (reject only blocks new input; pre-existing bad values
   * are flagged). Reflects the markers on screen; call `validate()` first to
   * re-check everything from scratch.
   */
  getInvalidCells: () => InvalidCell[];
  /** True when at least one cell is flagged invalid. */
  hasErrors: () => boolean;
  /**
   * Re-evaluates every cell that has a rule against the current data (picking
   * up `custom` rules that depend on other cells, blank `required` cells…),
   * refreshes the markers and returns the invalid cells. Use as the final
   * check before submitting.
   */
  validate: () => InvalidCell[];
  /**
   * Moves the selection to the next (`direction` 1, default) or previous (-1)
   * invalid cell after the active cell in row-major order, wrapping around,
   * and scrolls it into view. Returns it, or null when nothing is invalid.
   * Also bound to F8 / Shift+F8.
   */
  goToNextError: (direction?: 1 | -1) => CellAddress | null;
  getSelection: () => CellRange;
  setSelection: (range: CellRange) => void;
  /** Scrolls the minimum amount needed to bring the cell fully into view. */
  scrollToCell: (row: number, col: number) => void;
  /** Pins the first `rows` rows / `cols` columns in place while scrolling. */
  setFrozen: (rows: number, cols: number) => void;
  getFrozen: () => { rows: number; cols: number };
  getColumnWidth: (col: number) => number;
  setColumnWidth: (col: number, width: number) => void;
  getRowHeight: (row: number) => number;
  setRowHeight: (row: number, height: number) => void;
  /** Hides (zero width) or shows a column; its data, validation and width are kept. */
  setColumnHidden: (col: number, hidden: boolean) => void;
  isColumnHidden: (col: number) => boolean;
  /** Hides (zero height) or shows a row. Hidden rows are skipped by keyboard navigation. */
  setRowHidden: (row: number, hidden: boolean) => void;
  isRowHidden: (row: number) => boolean;
  getColumnOverflow: (col: number) => TextOverflowMode;
  setColumnOverflow: (col: number, mode: TextOverflowMode) => void;
};

/** How long a touch must be held still before it counts as a long-press (context menu). */
const LONG_PRESS_MS = 450;

/** The slice of a pointer event the press handler needs (also built for long presses). */
type PointerLike = {
  clientX: number;
  clientY: number;
  pointerId: number;
  shiftKey: boolean;
  /** Start a selection without side effects such as toggling a checkbox. */
  selectionOnly?: boolean;
  preventDefault(): void;
};

/** Auto-scroll speed (px/frame) grows with how far the pointer is past the edge, up to this cap. */
const AUTO_SCROLL_MAX_SPEED = 30;
/** Pixels past the viewport edge at which auto-scroll reaches full speed. */
const AUTO_SCROLL_RAMP = 100;

/** Signed scroll speed for a pointer that is `overshoot` px beyond an edge (negative = before the start edge). */
function autoScrollSpeed(overshoot: number): number {
  const t = Math.min(1, Math.abs(overshoot) / AUTO_SCROLL_RAMP);
  return Math.sign(overshoot) * Math.max(2, t * AUTO_SCROLL_MAX_SPEED);
}

/** TSV is the lingua franca for spreadsheet clipboard interop (Excel/Sheets both read/write it). */
function toTSV(values: CellValue[][]): string {
  const quote = (v: CellValue) => {
    const s = v === null ? "" : String(v);
    return /[\t\n\r"]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return values.map((row) => row.map(quote).join("\t")).join("\n");
}

/**
 * Splits a multi-select editor's raw text into the already-committed
 * comma-separated picks and the trailing, still-being-typed token — e.g.
 * "Urgent, Ba" -> confirmed ["Urgent"], currentToken "Ba". Used to filter
 * the dropdown by what's actively being typed (not the whole string) and
 * to know what a dropdown pick should splice into.
 */
function splitMultiSelectInput(
  text: string,
  separator = ",",
): { confirmed: string[]; currentToken: string } {
  const rawParts = text.split(separator);
  const currentToken = (rawParts[rawParts.length - 1] ?? "").trim();
  const confirmed = rawParts
    .slice(0, -1)
    .map((s) => s.trim())
    .filter((s) => s !== "");
  return { confirmed, currentToken };
}

function sameColumns(a?: ColumnDef[], b?: ColumnDef[]): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  return a.every(
    (x, i) =>
      x.width === b[i].width &&
      x.overflow === b[i].overflow &&
      x.header === b[i].header &&
      x.hidden === b[i].hidden,
  );
}

export const Spreadsheet = forwardRef<SpreadsheetHandle, SpreadsheetProps>(
  function Spreadsheet(props, ref) {
    const {
      rows,
      cols,
      columns,
      initialData,
      validations,
      onChange,
      onValidationError,
      onSelectionChange,
      onChangeBatch,
      onColumnResize,
      onRowResize,
      onContextMenu,
      onStructureChange,
      pasteHeader = "off",
      freezeRows = 0,
      freezeCols = 0,
      autoFocus = true,
      fillSingleNumber,
      validateOnLoad = true,
      rejectBehavior = "discard",
      messages,
      pasteOverflow = "expand-rows",
      onBeforePaste,
      onPasteResult,
    } = props;
    const ariaLabel = props.ariaLabel ?? "スプレッドシート";
    const idPrefix = useId();
    const activeCellId = `${idPrefix}-active-cell`;
    const listboxId = `${idPrefix}-listbox`;
    const tooltipId = `${idPrefix}-warning`;
    const rejectionId = `${idPrefix}-rejection`;
    const optionId = (index: number) => `${idPrefix}-option-${index}`;

    // Latest-ref pattern: callbacks may be inline functions; keep subscriptions
    // and the imperative handle stable by always calling through the ref.
    const columnsRef = useRef(columns);
    columnsRef.current = columns;
    const callbacksRef = useRef({
      onChange,
      onChangeBatch,
      onValidationError,
      onSelectionChange,
      onColumnResize,
      onRowResize,
      onContextMenu,
      onStructureChange,
    });
    callbacksRef.current = {
      onChange,
      onChangeBatch,
      onValidationError,
      onSelectionChange,
      onColumnResize,
      onRowResize,
      onContextMenu,
      onStructureChange,
    };

    const dataModelRef = useRef<DataModel | null>(null);
    if (!dataModelRef.current) dataModelRef.current = new DataModel(rows, cols, initialData);
    const dataModel = dataModelRef.current;

    const validationStoreRef = useRef<ValidationStore | null>(null);
    if (!validationStoreRef.current) {
      const store = new ValidationStore();
      store.setMessages(messages);
      if (validations) {
        for (const v of validations) store.setValidation(v.range, v.rule);
      }
      validationStoreRef.current = store;
      if (validateOnLoad) {
        revalidateRange(dataModel, store, {
          start: { row: 0, col: 0 },
          end: { row: rows - 1, col: cols - 1 },
        });
      }
    }
    const validationStore = validationStoreRef.current;

    const selectionManagerRef = useRef<SelectionManager | null>(null);
    if (!selectionManagerRef.current)
      selectionManagerRef.current = new SelectionManager(rows, cols);
    const selectionManager = selectionManagerRef.current;

    const historyRef = useRef<HistoryManager | null>(null);
    if (!historyRef.current) historyRef.current = new HistoryManager();
    const history = historyRef.current;

    const gridRendererRef = useRef<GridRenderer | null>(null);
    if (!gridRendererRef.current)
      gridRendererRef.current = new GridRenderer(dataModel, columns, validationStore);
    const gridRenderer = gridRendererRef.current;
    selectionManager.setHiddenPredicate((axis, index) =>
      axis === "row" ? gridRenderer.isRowHidden(index) : gridRenderer.isColumnHidden(index),
    );

    const containerRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const editorRef = useRef<EditorOverlayHandle>(null);

    const isComposingRef = useRef(false);
    // The cell (and its value) an existing-value edit opened with, so an
    // unchanged commit can leave it as is. null for typed-over edits.
    const editOriginRef = useRef<{ address: CellAddress; value: CellValue } | null>(null);
    const pendingBlurRef = useRef<"commit" | null>(null);
    // The column a Tab run started from, so a following Enter returns to it
    // (next row) instead of continuing down whatever column Tab left you on —
    // matches Excel/Sheets. null whenever the selection last changed via
    // something other than Tab (click, arrow keys, ...).
    const tabHomeColRef = useRef<number | null>(null);
    const scrollRef = useRef({ left: 0, top: 0 });
    const dprRef = useRef(1);
    const fitTimerRef = useRef<number | null>(null);
    const requestRedrawRef = useRef<() => void>(() => {});
    const listOptionsCacheRef = useRef<{
      rule: ValidationRule;
      row: number;
      col: number;
      options: string[];
    } | null>(null);
    const dragSelectingRef = useRef(false);
    // True while a drag move updates the selection: the edge auto-scroll owns
    // scrolling then, so following the active cell must not also snap-scroll
    // (that made the view jump a whole cell per frame, ignoring the ramp).
    const suppressFollowRef = useRef(false);
    // What a drag-select extends: a plain cell range, or a header drag that
    // extends whole columns/rows regardless of where the pointer strays.
    const dragModeRef = useRef<"cell" | "col" | "row">("cell");
    const resizingRef = useRef<{
      type: "col" | "row";
      index: number;
      startCoord: number;
      startSize: number;
      moved: boolean;
    } | null>(null);
    const rafRef = useRef<number | null>(null);
    const clipboardRef = useRef<CellValue[][] | null>(null);
    // The TSV text last written for clipboardRef, to tell our own copy from an external one.
    const clipboardTextRef = useRef<string | null>(null);
    // Set right before a dropdown-driven value change (a multi-select pick
    // splicing the picked value into the text) so the resulting onValueChange
    // doesn't reset the arrow/Tab-navigated highlight back to -1 — only an
    // actual user keystroke should do that.
    const preserveDropdownHighlightRef = useRef(false);

    // Edge auto-scroll while dragging (cell/header selection or fill handle).
    const autoScrollRef = useRef<{
      raf: number | null;
      x: number;
      y: number;
      tick: ((clientX: number, clientY: number) => void) | null;
    }>({ raf: null, x: 0, y: 0, tick: null });

    const [, bumpVersion] = useReducer((n: number) => n + 1, 0);
    const lastOverlaySignatureRef = useRef<string>("");
    const [editing, setEditing] = useState(false);
    // The imperative handle is memoized without `editing`, so structural
    // commands read the live value through this ref.
    const editingRef = useRef(false);
    editingRef.current = editing;
    const [dropdownHighlight, setDropdownHighlight] = useState(-1);
    const [fillPreview, setFillPreview] = useState<CellRange | null>(null);
    const [hoveredCell, setHoveredCell] = useState<CellAddress | null>(null);
    // Drives dropdown filtering — mirrors the editor's live text without
    // making the (IME-critical, uncontrolled) editor value itself controlled.
    const [filterText, setFilterText] = useState("");
    // Set while a "keep-editing" reject leaves the editor open on a refused value.
    const [editRejection, setEditRejection] = useState<{
      address: CellAddress;
      message: string;
    } | null>(null);

    useEffect(() => {
      if (!editing) setEditRejection(null);
    }, [editing]);

    const commitCtx = useMemo(
      () => ({
        dataModel,
        validationStore,
        onChange: (e: CellChangeEvent) => callbacksRef.current.onChange?.(e),
        onValidationError: (e: ValidationErrorEvent) => callbacksRef.current.onValidationError?.(e),
      }),
      [dataModel, validationStore],
    );

    /**
     * Wraps commitCellValue for every write site and records everything that
     * actually landed as a single undo/redo step — a whole fill, paste, or
     * delete undoes together, matching Excel/Sheets rather than undoing one
     * cell at a time.
     */
    function commitCells(
      pairs: { address: CellAddress; value: CellValue; source: CellChangeSource }[],
    ): { batch: HistoryBatch; rejected: CellAddress[] } {
      const batch: HistoryBatch = [];
      const rejected: CellAddress[] = [];
      for (const { address, value, source } of pairs) {
        const oldValue = dataModel.getValue(address.row, address.col);
        // Unchanged writes are not edits: no history entry, no onChange.
        if (oldValue === value) continue;
        const ok = commitCellValue(address, value, source, commitCtx);
        if (ok) batch.push({ address, oldValue, newValue: value, source });
        else rejected.push(address);
      }
      if (batch.length > 0) {
        revalidateUniquePeers(
          dataModel,
          validationStore,
          batch.map((e) => e.address),
        );
        history.push(batch);
        callbacksRef.current.onChangeBatch?.(batch.map((e) => ({ ...e })));
      }
      return { batch, rejected };
    }

    function applyHistoryBatch(batch: HistoryBatch, direction: "undo" | "redo") {
      // Undo walks the batch backwards so a cell touched twice ends at its
      // original value; undo/redo bypass 'reject' rules so history always moves
      // in lockstep with the data.
      const entries = direction === "undo" ? [...batch].reverse() : batch;
      const events: CellChangeEvent[] = [];
      for (const entry of entries) {
        const value = direction === "undo" ? entry.oldValue : entry.newValue;
        const oldValue = dataModel.getValue(entry.address.row, entry.address.col);
        writeCellValueUnchecked(entry.address, value, direction, commitCtx);
        if (oldValue !== value)
          events.push({ address: entry.address, oldValue, newValue: value, source: direction });
      }
      revalidateUniquePeers(
        dataModel,
        validationStore,
        batch.map((e) => e.address),
      );
      if (events.length > 0) callbacksRef.current.onChangeBatch?.(events);
      // Plain loop: spreading a 100k+ entry batch into Math.min overflows the stack.
      let minRow = Infinity;
      let maxRow = -Infinity;
      let minCol = Infinity;
      let maxCol = -Infinity;
      for (const { address } of batch) {
        if (address.row < minRow) minRow = address.row;
        if (address.row > maxRow) maxRow = address.row;
        if (address.col < minCol) minCol = address.col;
        if (address.col > maxCol) maxCol = address.col;
      }
      selectionManager.setRange({
        start: { row: minRow, col: minCol },
        end: { row: maxRow, col: maxCol },
      });
    }

    function goToNextError(direction: 1 | -1): CellAddress | null {
      const invalid = dataModel.getWarnings();
      if (invalid.length === 0) return null;
      const { row, col } = selectionManager.focus;
      const after = (a: CellAddress) => a.row > row || (a.row === row && a.col > col);
      let target: CellAddress;
      if (direction === 1) {
        target = (invalid.find((w) => after(w.address)) ?? invalid[0]).address;
      } else {
        const before = invalid.filter(
          (w) => !after(w.address) && !(w.address.row === row && w.address.col === col),
        );
        target = (before[before.length - 1] ?? invalid[invalid.length - 1]).address;
      }
      selectionManager.moveTo(target, false);
      scrollToCell(target.row, target.col);
      requestRedraw();
      return target;
    }

    function handleUndo() {
      const batch = history.undo();
      if (batch) applyHistoryBatch(batch, "undo");
    }

    function handleRedo() {
      const batch = history.redo();
      if (batch) applyHistoryBatch(batch, "redo");
    }

    const drawNow = useCallback(() => {
      const canvas = canvasRef.current;
      const container = containerRef.current;
      if (!canvas || !container) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const dpr = dprRef.current;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const selection = selectionManager.getRange();
      const activeCell = selectionManager.focus;
      gridRenderer.draw(ctx, {
        scrollLeft: scrollRef.current.left,
        scrollTop: scrollRef.current.top,
        viewportWidth: container.clientWidth,
        viewportHeight: container.clientHeight,
        selection,
        activeCell,
        theme: resolveTheme(container),
      });
      // Measure the remaining wrap rows in the background so the scroll
      // height settles instead of changing while scrolling.
      if (gridRenderer.hasPendingRowFit() && fitTimerRef.current == null) {
        fitTimerRef.current = window.setTimeout(() => {
          fitTimerRef.current = null;
          gridRenderer.prefitRows(ctx, 8);
          requestRedrawRef.current();
        }, 0);
      }
      // Overlays only need a React re-render when something that positions
      // them changed, not on every frame.
      const signature = [
        scrollRef.current.left,
        scrollRef.current.top,
        container.clientWidth,
        container.clientHeight,
        gridRenderer.totalWidth(),
        gridRenderer.totalHeight(),
        JSON.stringify(selection),
        JSON.stringify(activeCell),
        // The screen-reader announcement is rendered from the active cell's
        // value/warning, so a change to either must re-render the overlays.
        JSON.stringify(dataModel.getValue(activeCell.row, activeCell.col)),
        dataModel.getWarningMessage(activeCell.row, activeCell.col) ?? "",
      ].join("|");
      if (signature !== lastOverlaySignatureRef.current) {
        lastOverlaySignatureRef.current = signature;
        bumpVersion();
      }
    }, [gridRenderer, selectionManager, dataModel]);

    const requestRedraw = useCallback(() => {
      if (rafRef.current != null) return;
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        drawNow();
      });
    }, [drawNow]);
    requestRedrawRef.current = requestRedraw;

    useEffect(
      () => () => {
        if (fitTimerRef.current != null) window.clearTimeout(fitTimerRef.current);
      },
      [],
    );

    /** Minimal scroll so the cell is fully inside the area not covered by the headers. */
    const scrollToCell = useCallback(
      (row: number, col: number) => {
        const container = containerRef.current;
        if (!container) return;
        const viewW = container.clientWidth - HEADER_WIDTH;
        const viewH = container.clientHeight - HEADER_HEIGHT;
        if (viewW <= 0 || viewH <= 0) return;
        const left = gridRenderer.getColX(col);
        const right = left + gridRenderer.getColWidth(col);
        const top = gridRenderer.getRowY(row);
        const bottom = top + gridRenderer.getRowHeight(row);
        let { left: sl, top: st } = scrollRef.current;
        // Frozen rows/columns never scroll and cover the leading strip of the
        // viewport, so scrolled cells must clear that strip.
        const frozen = gridRenderer.getEffectiveFrozen();
        const fw = gridRenderer.frozenWidth();
        const fh = gridRenderer.frozenHeight();
        if (col >= frozen.cols) {
          if (left < sl + fw) sl = Math.max(0, left - fw);
          else if (right > sl + viewW) sl = Math.max(0, right - viewW);
        }
        if (row >= frozen.rows) {
          if (top < st + fh) st = Math.max(0, top - fh);
          else if (bottom > st + viewH) st = Math.max(0, bottom - viewH);
        }
        if (sl === scrollRef.current.left && st === scrollRef.current.top) return;
        container.scrollLeft = sl;
        container.scrollTop = st;
        // Sync immediately (the scroll event fires later) so the redraw and
        // the overlay positions below use the new offsets.
        scrollRef.current = { left: container.scrollLeft, top: container.scrollTop };
      },
      [gridRenderer],
    );

    const stopAutoScroll = useCallback(() => {
      const a = autoScrollRef.current;
      if (a.raf != null) cancelAnimationFrame(a.raf);
      a.raf = null;
      a.tick = null;
    }, []);

    /**
     * While a drag is active, scrolls the viewport whenever the pointer is
     * outside the cell area (past the headers/edges), then calls `tick` so the
     * caller can re-evaluate what is under the pointer.
     */
    const startAutoScroll = useCallback(
      (tick: (clientX: number, clientY: number) => void, axis: "x" | "y" | "both" = "both") => {
        const a = autoScrollRef.current;
        a.tick = tick;
        if (a.raf != null) return;
        const frame = () => {
          const container = containerRef.current;
          const canvas = canvasRef.current;
          if (!a.tick || !container || !canvas) {
            a.raf = null;
            return;
          }
          const bounds = canvas.getBoundingClientRect();
          const x = a.x - bounds.left;
          const y = a.y - bounds.top;
          let dx = 0;
          let dy = 0;
          if (axis === "y") dx = 0;
          else if (x < HEADER_WIDTH) dx = autoScrollSpeed(x - HEADER_WIDTH);
          else if (x > container.clientWidth) dx = autoScrollSpeed(x - container.clientWidth);
          if (axis === "x") dy = 0;
          else if (y < HEADER_HEIGHT) dy = autoScrollSpeed(y - HEADER_HEIGHT);
          else if (y > container.clientHeight) dy = autoScrollSpeed(y - container.clientHeight);
          if (dx !== 0 || dy !== 0) {
            container.scrollLeft += dx;
            container.scrollTop += dy;
            scrollRef.current = { left: container.scrollLeft, top: container.scrollTop };
            a.tick(a.x, a.y);
            requestRedraw();
          }
          a.raf = requestAnimationFrame(frame);
        };
        a.raf = requestAnimationFrame(frame);
      },
      [requestRedraw],
    );

    useEffect(() => {
      const offData = dataModel.onChange(() => {
        gridRenderer.invalidateRowFit();
        requestRedraw();
      });
      const offSel = selectionManager.onChange((range) => {
        // Follow the active cell — except during a header drag, where the
        // focus is the far corner of a whole-column/row selection.
        if (
          !suppressFollowRef.current &&
          !(dragSelectingRef.current && dragModeRef.current !== "cell")
        ) {
          scrollToCell(selectionManager.focus.row, selectionManager.focus.col);
        }
        requestRedraw();
        callbacksRef.current.onSelectionChange?.(range);
      });
      return () => {
        offData();
        offSel();
      };
    }, [dataModel, gridRenderer, selectionManager, requestRedraw, scrollToCell]);

    useLayoutEffect(() => {
      const container = containerRef.current;
      const canvas = canvasRef.current;
      if (!container || !canvas) return;

      function applySize() {
        const dpr = window.devicePixelRatio || 1;
        dprRef.current = dpr;
        const width = container!.clientWidth;
        const height = container!.clientHeight;
        canvas!.width = Math.max(1, Math.round(width * dpr));
        canvas!.height = Math.max(1, Math.round(height * dpr));
        canvas!.style.width = `${width}px`;
        canvas!.style.height = `${height}px`;
        requestRedraw();
      }

      applySize();
      const observer = new ResizeObserver(applySize);
      observer.observe(container);

      // ResizeObserver doesn't fire when devicePixelRatio changes (browser
      // zoom, moving between monitors), so watch the resolution media query
      // and re-arm it for the new ratio each time it fires.
      let mql: MediaQueryList | null = null;
      function watchDpr() {
        mql = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
        mql.addEventListener("change", onDprChange, { once: true });
      }
      function onDprChange() {
        applySize();
        watchDpr();
      }
      watchDpr();

      return () => {
        observer.disconnect();
        mql?.removeEventListener("change", onDprChange);
      };
    }, [requestRedraw]);

    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;
      function handleScroll() {
        scrollRef.current = { left: container!.scrollLeft, top: container!.scrollTop };
        requestRedraw();
      }
      container.addEventListener("scroll", handleScroll, { passive: true });
      return () => container.removeEventListener("scroll", handleScroll);
    }, [requestRedraw]);

    // After a long press turns a touch into a drag, stop the browser from
    // panning under the finger. React's touchmove is passive, so this needs a
    // native non-passive listener (cancelable because no pan has started yet).
    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      function onTouchMove(ev: TouchEvent) {
        if (touchDragActiveRef.current && ev.cancelable) ev.preventDefault();
      }
      canvas.addEventListener("touchmove", onTouchMove, { passive: false });
      return () => canvas.removeEventListener("touchmove", onTouchMove);
    }, []);

    // The canvas can't react to CSS media queries on its own, so repaint when
    // the colour scheme / high-contrast mode flips.
    useEffect(() => {
      const queries = [
        window.matchMedia("(prefers-color-scheme: dark)"),
        window.matchMedia("(forced-colors: active)"),
      ];
      const onChangeQuery = () => requestRedraw();
      for (const q of queries) q.addEventListener("change", onChangeQuery);
      return () => {
        for (const q of queries) q.removeEventListener("change", onChangeQuery);
      };
    }, [requestRedraw]);

    useEffect(() => {
      if (autoFocus) editorRef.current?.focusCatcher();
      // Mount-only on purpose.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Follow rows/cols/columns changes. Layout effect so the next paint already
    // uses the new geometry. Skipped on mount (the constructors just read them).
    const appliedGeometryRef = useRef({ rows, cols, columns });
    useLayoutEffect(() => {
      const prev = appliedGeometryRef.current;
      if (prev.rows === rows && prev.cols === cols && sameColumns(prev.columns, columns)) return;
      appliedGeometryRef.current = { rows, cols, columns };
      // The host catching up with an insert/delete the grid already applied
      // (same dimensions, unchanged columns): nothing to rebuild, and a
      // reconfigure would reset runtime column widths.
      if (
        dataModel.rows === rows &&
        dataModel.cols === cols &&
        sameColumns(prev.columns, columns)
      ) {
        return;
      }
      if (prev.rows !== rows || prev.cols !== cols) {
        dataModel.resize(rows, cols);
        selectionManager.resize(rows, cols);
        history.clear();
      }
      gridRenderer.reconfigure(columns);
      drawNow();
    }, [rows, cols, columns, dataModel, selectionManager, gridRenderer, history, drawNow]);

    // Frozen rows/columns follow their props (also on mount). Runtime
    // `setFrozen()` calls are overwritten when these props change.
    useLayoutEffect(() => {
      gridRenderer.setFrozen(freezeRows, freezeCols);
      drawNow();
    }, [freezeRows, freezeCols, gridRenderer, drawNow]);

    // `align` / `format` are presentation only: apply them on every `columns`
    // change without the geometry reset above (which would drop runtime resizes).
    useLayoutEffect(() => {
      gridRenderer.setColumnPresentation(columns);
      drawNow();
    }, [columns, gridRenderer, drawNow]);

    // Follow `validations` changes (by reference — memoize it). Replaces all
    // rules, including ones added at runtime via setValidation.
    const appliedValidationsRef = useRef(validations);
    useLayoutEffect(() => {
      if (appliedValidationsRef.current === validations) return;
      appliedValidationsRef.current = validations;
      validationStore.clear();
      for (const v of validations ?? []) validationStore.setValidation(v.range, v.rule);
      revalidateRange(dataModel, validationStore, {
        start: { row: 0, col: 0 },
        end: { row: dataModel.rows - 1, col: dataModel.cols - 1 },
      });
      drawNow();
    }, [validations, dataModel, validationStore, drawNow]);

    // Follow `messages` changes (shallow compare, so an inline object is fine).
    const appliedMessagesRef = useRef(messages);
    useLayoutEffect(() => {
      const prev = appliedMessagesRef.current;
      const a = (prev ?? {}) as Record<string, unknown>;
      const b = (messages ?? {}) as Record<string, unknown>;
      const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
      if ([...keys].every((k) => a[k] === b[k])) return;
      appliedMessagesRef.current = messages;
      validationStore.setMessages(messages);
      revalidateRange(dataModel, validationStore, {
        start: { row: 0, col: 0 },
        end: { row: dataModel.rows - 1, col: dataModel.cols - 1 },
      });
      drawNow();
    }, [messages, dataModel, validationStore, drawNow]);

    const toCanvasLocal = useCallback(
      (clientX: number, clientY: number): { x: number; y: number } | null => {
        const canvas = canvasRef.current;
        if (!canvas) return null;
        const bounds = canvas.getBoundingClientRect();
        return { x: clientX - bounds.left, y: clientY - bounds.top };
      },
      [],
    );

    const toCellAddress = useCallback(
      (clientX: number, clientY: number): CellAddress | null => {
        const local = toCanvasLocal(clientX, clientY);
        if (!local) return null;
        return gridRenderer.hitTest(
          local.x,
          local.y,
          scrollRef.current.left,
          scrollRef.current.top,
        );
      },
      [gridRenderer, toCanvasLocal],
    );

    function beginExistingEdit(address: CellAddress) {
      const value = dataModel.getValue(address.row, address.col);
      editOriginRef.current = { address, value };
      editorRef.current?.beginExisting(editorTextFor(value));
      setEditing(true);
      setDropdownHighlight(-1);
    }

    /**
     * coerceValue plus, for a multi-select cell, collapsing the raw typed
     * text down to a clean comma-list — drops the trailing ", " a dropdown
     * pick leaves for the next token, stray blank entries, and extra
     * whitespace, so what lands in the cell always matches what a dropdown
     * pick alone would have produced.
     */
    function coerceEditValue(address: CellAddress, raw: string): CellValue {
      // Opening an existing cell and committing the text unchanged is not an
      // edit: keep the original value (and type) instead of re-coercing it.
      const origin = editOriginRef.current;
      editOriginRef.current = null;
      if (origin && origin.address.row === address.row && origin.address.col === address.col) {
        return coerceExistingEdit(origin.value, raw, (r) => coerceEditText(address, r));
      }
      return coerceEditText(address, raw);
    }

    function coerceEditText(address: CellAddress, raw: string): CellValue {
      const rule = validationStore.getValidation(address.row, address.col);
      if (rule?.type === "list" && rule.multiple) {
        const sep = rule.separator ?? ",";
        const { confirmed, currentToken } = splitMultiSelectInput(raw, sep);
        const parts = currentToken !== "" ? [...confirmed, currentToken] : confirmed;
        return parts.length > 0 ? parts.join(`${sep} `) : null;
      }
      return coerceValue(raw, rule, columns?.[address.col]);
    }

    function commitEditIfAny() {
      if (!editing) return;
      const value = editorRef.current?.getValue() ?? "";
      const address = selectionManager.focus;
      commitCells([{ address, value: coerceEditValue(address, value), source: "edit" }]);
      // A rejected keep-editing draft (or any leftover text) must not leak into
      // the next cell's edit, since the same textarea catches keystrokes.
      editorRef.current?.reset();
      setEditing(false);
    }

    function toggleCheckbox(address: CellAddress) {
      const current = dataModel.getValue(address.row, address.col);
      commitCells([{ address, value: current !== true, source: "edit" }]);
    }

    // Touch taps are deferred to pointerup so a scroll gesture (which the
    // browser handles natively via touch-action: pan-x pan-y) never selects
    // cells or toggles checkboxes.
    // A long press (without moving) switches the touch into the same drag
    // gesture a mouse press starts: range selection, header selection or a
    // row/column border resize.
    const touchTapRef = useRef<{ id: number; x: number; y: number } | null>(null);
    const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const touchDragActiveRef = useRef(false);
    const longPressOriginRef = useRef<{
      x: number;
      y: number;
      moved: boolean;
      prevRange: CellRange;
    } | null>(null);

    function fireContextMenu(
      clientX: number,
      clientY: number,
      pointerType: string,
      restoreRange?: CellRange,
    ) {
      const cb = callbacksRef.current.onContextMenu;
      // Never move the selection mid-composition: the editor commits to it.
      if (!cb || isComposingRef.current) return;
      // Only report a cell for coordinates inside the sheet (hit tests clamp,
      // so blank space beyond the last row/column would otherwise map to an edge cell).
      const local = toCanvasLocal(clientX, clientY);
      const inSheet =
        !!local &&
        local.x >= HEADER_WIDTH &&
        local.y >= HEADER_HEIGHT &&
        local.x - HEADER_WIDTH + scrollRef.current.left < gridRenderer.totalWidth() &&
        local.y - HEADER_HEIGHT + scrollRef.current.top < gridRenderer.totalHeight();
      const address = inSheet ? toCellAddress(clientX, clientY) : null;
      if (address) {
        const inRange = (r: CellRange) =>
          address.row >= r.start.row &&
          address.row <= r.end.row &&
          address.col >= r.start.col &&
          address.col <= r.end.col;
        // A long press already collapsed the selection to the pressed cell;
        // put a previous range back if the press landed inside it.
        if (restoreRange && inRange(restoreRange)) selectionManager.setRange(restoreRange);
        else if (!inRange(selectionManager.getRange())) selectionManager.moveTo(address, false);
      }
      cb({ address, clientX, clientY, pointerType });
    }

    function handleCanvasContextMenu(e: React.MouseEvent<Element>) {
      if (!callbacksRef.current.onContextMenu) return; // keep the native menu
      e.preventDefault();
      // Touch long presses are reported on release (see pointerup), so skip
      // the browser's own contextmenu for them to avoid firing twice.
      const pointerType = (e.nativeEvent as PointerEvent).pointerType;
      if (touchDragActiveRef.current || pointerType === "touch") return;
      fireContextMenu(e.clientX, e.clientY, pointerType || "mouse");
    }

    function clearLongPress() {
      if (longPressTimerRef.current !== null) clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }

    function endTouchGesture() {
      clearLongPress();
      touchTapRef.current = null;
      touchDragActiveRef.current = false;
    }

    function handleCanvasPointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
      // Only the primary button acts; right/middle clicks must not select,
      // toggle checkboxes or start resizes (leave the context menu alone).
      if (e.pointerType === "mouse" && e.button !== 0) return;
      if (e.pointerType === "touch") {
        // Cancel the compat mousedown (it would blur the focus catcher);
        // native panning is governed by touch-action, not this.
        e.preventDefault();
        touchTapRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
        const like: PointerLike = {
          clientX: e.clientX,
          clientY: e.clientY,
          pointerId: e.pointerId,
          shiftKey: false,
          selectionOnly: true,
          preventDefault() {},
        };
        clearLongPress();
        longPressTimerRef.current = setTimeout(() => {
          longPressTimerRef.current = null;
          touchTapRef.current = null;
          touchDragActiveRef.current = true;
          longPressOriginRef.current = {
            x: like.clientX,
            y: like.clientY,
            moved: false,
            prevRange: selectionManager.getRange(),
          };
          navigator.vibrate?.(10);
          startPointerAction(like);
        }, LONG_PRESS_MS);
        return;
      }
      startPointerAction(e);
    }

    function startPointerAction(e: PointerLike) {
      // preventDefault() first, always — even when frozen, this stops the
      // browser's native mousedown-blur from stealing focus off the editor
      // input and interrupting an in-progress composition.
      e.preventDefault();
      if (isComposingRef.current) return; // composition freeze invariant
      setHoveredCell(null);
      tabHomeColRef.current = null;

      const local = toCanvasLocal(e.clientX, e.clientY);
      if (!local) return;

      const colBoundary = gridRenderer.hitTestColumnBoundary(
        local.x,
        local.y,
        scrollRef.current.left,
      );
      if (colBoundary !== null) {
        commitEditIfAny();
        resizingRef.current = {
          type: "col",
          index: colBoundary,
          startCoord: e.clientX,
          startSize: gridRenderer.getColWidth(colBoundary),
          moved: false,
        };
        canvasRef.current?.setPointerCapture(e.pointerId);
        return;
      }
      const rowBoundary = gridRenderer.hitTestRowBoundary(local.x, local.y, scrollRef.current.top);
      if (rowBoundary !== null) {
        commitEditIfAny();
        resizingRef.current = {
          type: "row",
          index: rowBoundary,
          startCoord: e.clientY,
          startSize: gridRenderer.getRowHeight(rowBoundary),
          moved: false,
        };
        canvasRef.current?.setPointerCapture(e.pointerId);
        return;
      }

      const headerHit = gridRenderer.hitTestHeader(
        local.x,
        local.y,
        scrollRef.current.left,
        scrollRef.current.top,
      );
      if (headerHit) {
        commitEditIfAny();
        canvasRef.current?.setPointerCapture(e.pointerId);
        dragSelectingRef.current = true;
        dragModeRef.current = headerHit.type;
        autoScrollRef.current.x = e.clientX;
        autoScrollRef.current.y = e.clientY;
        // A column header drag only extends horizontally, a row header vertically.
        startAutoScroll(updateDragSelection, headerHit.type === "col" ? "x" : "y");
        if (headerHit.type === "col") {
          const anchorCol = e.shiftKey ? selectionManager.anchor.col : headerHit.index;
          selectionManager.setRange({
            start: { row: 0, col: anchorCol },
            end: { row: dataModel.rows - 1, col: headerHit.index },
          });
        } else {
          const anchorRow = e.shiftKey ? selectionManager.anchor.row : headerHit.index;
          selectionManager.setRange({
            start: { row: anchorRow, col: 0 },
            end: { row: headerHit.index, col: dataModel.cols - 1 },
          });
        }
        editorRef.current?.focusCatcher();
        return;
      }

      const address = toCellAddress(e.clientX, e.clientY);
      if (!address) return;

      commitEditIfAny();

      canvasRef.current?.setPointerCapture(e.pointerId);
      dragSelectingRef.current = true;
      dragModeRef.current = "cell";
      autoScrollRef.current.x = e.clientX;
      autoScrollRef.current.y = e.clientY;
      startAutoScroll(updateDragSelection);
      selectionManager.moveTo(address, e.shiftKey);
      if (
        !e.selectionOnly &&
        !e.shiftKey &&
        validationStore.getValidation(address.row, address.col)?.type === "checkbox"
      ) {
        toggleCheckbox(address);
      }
      editorRef.current?.focusCatcher();
    }

    function updateDragSelection(clientX: number, clientY: number) {
      suppressFollowRef.current = true;
      try {
        applyDragSelection(clientX, clientY);
      } finally {
        suppressFollowRef.current = false;
      }
    }

    function applyDragSelection(clientX: number, clientY: number) {
      if (isComposingRef.current) return;
      const local = toCanvasLocal(clientX, clientY);
      if (!local) return;
      if (dragModeRef.current === "col") {
        const col = gridRenderer.columnAtCanvasX(local.x, scrollRef.current.left);
        selectionManager.setRange({
          start: { row: 0, col: selectionManager.anchor.col },
          end: { row: dataModel.rows - 1, col },
        });
      } else if (dragModeRef.current === "row") {
        const row = gridRenderer.rowAtCanvasY(local.y, scrollRef.current.top);
        selectionManager.setRange({
          start: { row: selectionManager.anchor.row, col: 0 },
          end: { row, col: dataModel.cols - 1 },
        });
      } else {
        // Clamped lookup (not hitTest) so a pointer dragged over a header or
        // past the sheet edge still extends the selection. The point is also
        // clamped to the visible cell area: auto-scroll reveals more gradually,
        // so the range must never include cells the user hasn't seen.
        const container = containerRef.current;
        const maxX = container ? container.clientWidth - 1 : local.x;
        const maxY = container ? container.clientHeight - 1 : local.y;
        const x = Math.max(HEADER_WIDTH, Math.min(maxX, local.x));
        const y = Math.max(HEADER_HEIGHT, Math.min(maxY, local.y));
        selectionManager.moveTo(
          {
            row: gridRenderer.rowAtCanvasY(y, scrollRef.current.top),
            col: gridRenderer.columnAtCanvasX(x, scrollRef.current.left),
          },
          true,
        );
      }
    }

    function handleCanvasPointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
      const tap = touchTapRef.current;
      if (tap && tap.id === e.pointerId && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) >= 10) {
        clearLongPress(); // moving: it's a scroll, not a long press
      }
      const origin = longPressOriginRef.current;
      if (
        origin &&
        touchDragActiveRef.current &&
        Math.hypot(e.clientX - origin.x, e.clientY - origin.y) >= 10
      ) {
        origin.moved = true;
      }
      const resize = resizingRef.current;
      if (resize) {
        resize.moved = true;
        if (resize.type === "col") {
          gridRenderer.setColWidth(
            resize.index,
            resize.startSize + (e.clientX - resize.startCoord),
          );
        } else {
          gridRenderer.setRowHeight(
            resize.index,
            resize.startSize + (e.clientY - resize.startCoord),
          );
        }
        requestRedraw();
        return;
      }

      if (dragSelectingRef.current) {
        autoScrollRef.current.x = e.clientX;
        autoScrollRef.current.y = e.clientY;
        updateDragSelection(e.clientX, e.clientY);
        return;
      }

      // Not dragging anything: just update the resize-affordance cursor and
      // the hovered cell (used to show a warning tooltip on hover).
      const canvas = canvasRef.current;
      const local = toCanvasLocal(e.clientX, e.clientY);
      if (!canvas || !local) return;
      const overCol =
        gridRenderer.hitTestColumnBoundary(local.x, local.y, scrollRef.current.left) !== null;
      const overRow =
        !overCol &&
        gridRenderer.hitTestRowBoundary(local.x, local.y, scrollRef.current.top) !== null;
      canvas.style.cursor = overCol ? "col-resize" : overRow ? "row-resize" : "default";

      const address = toCellAddress(e.clientX, e.clientY);
      setHoveredCell((prev) =>
        prev === address ||
        (prev && address && prev.row === address.row && prev.col === address.col)
          ? prev
          : address,
      );
    }

    function handleCanvasPointerLeave() {
      setHoveredCell(null);
    }

    function handleCanvasPointerUp(e: React.PointerEvent<HTMLCanvasElement>) {
      const wasTouchDrag = touchDragActiveRef.current;
      const tap = touchTapRef.current;
      endTouchGesture();
      const origin = longPressOriginRef.current;
      longPressOriginRef.current = null;
      if (wasTouchDrag) {
        // A long press released without dragging is a context-menu gesture.
        if (origin && !origin.moved && !resizingRef.current?.moved) {
          resizingRef.current = null;
          fireContextMenu(e.clientX, e.clientY, "touch", origin.prevRange);
        }
        // then fall through to the shared drag/resize finish below
      } else if (tap && tap.id === e.pointerId) {
        if (Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 10) {
          startPointerAction(e);
          // A tap is not a drag: end any resize/drag the action began.
          resizingRef.current = null;
          dragSelectingRef.current = false;
          stopAutoScroll();
          canvasRef.current?.releasePointerCapture(e.pointerId);
        }
        return;
      }
      const resize = resizingRef.current;
      if (resize) {
        resizingRef.current = null;
        canvasRef.current?.releasePointerCapture(e.pointerId);
        // Only a real drag counts: a press-and-release on the boundary can see an
        // automatic wrap-height refit, which isn't a manual resize.
        if (!resize.moved) return;
        if (resize.type === "col") {
          const width = gridRenderer.getColWidth(resize.index);
          if (width !== resize.startSize)
            callbacksRef.current.onColumnResize?.({ col: resize.index, width });
        } else {
          const height = gridRenderer.getRowHeight(resize.index);
          if (height !== resize.startSize)
            callbacksRef.current.onRowResize?.({ row: resize.index, height });
        }
        return;
      }
      dragSelectingRef.current = false;
      stopAutoScroll();
      canvasRef.current?.releasePointerCapture(e.pointerId);
    }

    function handleCanvasDoubleClick(e: React.MouseEvent<HTMLCanvasElement>) {
      if (isComposingRef.current) return;
      const address = toCellAddress(e.clientX, e.clientY);
      if (!address) return;
      selectionManager.moveTo(address, false);
      // Checkbox cells toggle via the click(s) that made up the double-click
      // (handleCanvasPointerDown, twice) — no text editor to open.
      if (validationStore.getValidation(address.row, address.col)?.type === "checkbox") return;
      beginExistingEdit(address);
    }

    function handleDropdownSelect(value: string) {
      if (isComposingRef.current) return;
      const address = selectionManager.focus;
      const rule = validationStore.getValidation(address.row, address.col);
      if (rule?.type === "list" && rule.multiple) {
        // Multi-select: splice the picked value in for whatever token was
        // being typed (or toggle it back out if it was already confirmed),
        // and keep editing open — the dropdown only commits+closes on
        // Enter/Tab/blur/Escape. A trailing ", " is left so the dropdown's
        // filter resets to the full list, ready for the next pick.
        const sep = rule.separator ?? ",";
        const { confirmed } = splitMultiSelectInput(filterText, sep);
        const idx = confirmed.indexOf(value);
        const nextConfirmed =
          idx >= 0 ? confirmed.filter((_, i) => i !== idx) : [...confirmed, value];
        preserveDropdownHighlightRef.current = true;
        editorRef.current?.beginExisting(
          nextConfirmed.length > 0 ? `${nextConfirmed.join(`${sep} `)}${sep} ` : "",
        );
        return;
      }
      commitCells([{ address, value, source: "dropdown" }]);
      editorRef.current?.beginExisting("");
      setEditing(false);
      editorRef.current?.focusCatcher();
    }

    function handleCommitFill(sourceRange: CellRange, destRange: CellRange) {
      if (isComposingRef.current) return;
      const cells = fillRange(sourceRange, destRange, dataModel, {
        singleNumber: fillSingleNumber,
      });
      commitCells(cells.map(({ address, value }) => ({ address, value, source: "fill" as const })));
      selectionManager.setRange(
        normalizeRange({
          start: {
            row: Math.min(sourceRange.start.row, destRange.start.row),
            col: Math.min(sourceRange.start.col, destRange.start.col),
          },
          end: {
            row: Math.max(sourceRange.end.row, destRange.end.row),
            col: Math.max(sourceRange.end.col, destRange.end.col),
          },
        }),
      );
    }

    function handleDeleteSelection() {
      if (isComposingRef.current) return;
      const range = selectionManager.getRange();
      const pairs: { address: CellAddress; value: CellValue; source: CellChangeSource }[] = [];
      // Only populated cells can change; skip the (possibly huge) empty rest.
      for (const address of dataModel.getNonEmptyAddresses(range)) {
        pairs.push({ address, value: null, source: "edit" });
      }
      commitCells(pairs);
    }

    function handleCopy() {
      if (isComposingRef.current) return;
      const range = selectionManager.getRange();
      const values = dataModel.getRangeValues(range);
      clipboardRef.current = values;
      clipboardTextRef.current = toTSV(values);
      // Best-effort mirror to the OS clipboard (TSV — what Excel/Sheets read
      // and write) so a copied range can also be pasted outside the app.
      // Failures (denied permission, insecure context) are silent: the
      // in-app clipboardRef above is what in-app paste actually relies on.
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(toTSV(values)).catch(() => {});
      }
    }

    function handleCut() {
      if (isComposingRef.current) return;
      handleCopy();
      handleDeleteSelection();
    }

    function handleSelectAll() {
      if (isComposingRef.current) return;
      selectionManager.setRange({
        start: { row: 0, col: 0 },
        end: { row: dataModel.rows - 1, col: dataModel.cols - 1 },
      });
    }

    function handleCollapseSelection() {
      selectionManager.moveTo(selectionManager.focus, false);
    }

    function isEmptyCell(row: number, col: number): boolean {
      const v = dataModel.getValue(row, col);
      return v === null || v === undefined || v === "";
    }

    function handleJump(target: JumpTarget, extend: boolean) {
      if (isComposingRef.current) return;
      tabHomeColRef.current = null;
      const focus = selectionManager.focus;
      const lastRow = dataModel.rows - 1;
      const lastCol = dataModel.cols - 1;
      // Jump targets must not land on a hidden row/column (an invisible active
      // cell): settle on the nearest visible one, preferring direction `dir`.
      const snap = (axis: "row" | "col", index: number, dir: number): number => {
        const max = axis === "row" ? lastRow : lastCol;
        const hidden = (i: number) =>
          axis === "row" ? gridRenderer.isRowHidden(i) : gridRenderer.isColumnHidden(i);
        const step = dir < 0 ? -1 : 1;
        for (const d of [step, -step]) {
          for (let i = index; i >= 0 && i <= max; i += d) if (!hidden(i)) return i;
        }
        return index;
      };
      const moveSnapped = (row: number, col: number, dRow: number, dCol: number) =>
        selectionManager.moveTo(
          { row: snap("row", row, dRow), col: snap("col", col, dCol) },
          extend,
        );
      switch (target.kind) {
        case "rowStart":
          moveSnapped(focus.row, 0, 1, 1);
          return;
        case "rowEnd":
          moveSnapped(focus.row, lastCol, -1, -1);
          return;
        case "gridStart":
          moveSnapped(0, 0, 1, 1);
          return;
        case "gridEnd": {
          // Last used cell (bottom-right of the data), like Excel's Ctrl+End.
          const used = dataModel.getUsedExtent();
          const maxRow = used?.row ?? 0;
          const maxCol = used?.col ?? 0;
          moveSnapped(maxRow, maxCol, -1, -1);
          return;
        }
        case "page": {
          const viewport = containerRef.current?.clientHeight ?? 0;
          const rowH = Math.max(1, gridRenderer.getRowHeight(focus.row));
          const pageRows = Math.max(1, Math.floor((viewport - HEADER_HEIGHT) / rowH) - 1);
          selectionManager.moveBy(target.direction * pageRows, 0, extend);
          return;
        }
        case "edge": {
          // Excel's Ctrl+Arrow: from a filled cell followed by a filled one,
          // run to the end of the contiguous block; otherwise skip to the next
          // filled cell; with nothing ahead, go to the grid edge.
          const { dRow, dCol } = target;
          const inBounds = (r: number, c: number) =>
            r >= 0 && r <= lastRow && c >= 0 && c <= lastCol;
          // Next position along the direction, stepping over hidden rows/columns
          // so they neither count as part of a block nor as a gap.
          const advance = (r: number, c: number): [number, number] | null => {
            let nr = r + dRow;
            let nc = c + dCol;
            while (
              inBounds(nr, nc) &&
              // Only the axis being moved along matters: the other coordinate is
              // fixed and may itself be hidden (e.g. after a header selection).
              ((dRow !== 0 && gridRenderer.isRowHidden(nr)) ||
                (dCol !== 0 && gridRenderer.isColumnHidden(nc)))
            ) {
              nr += dRow;
              nc += dCol;
            }
            return inBounds(nr, nc) ? [nr, nc] : null;
          };
          // A hidden focus (e.g. after a header selection) can't start a block.
          const startHidden =
            gridRenderer.isRowHidden(focus.row) || gridRenderer.isColumnHidden(focus.col);
          // The fixed axis is scanned on the row/column the jump will land on
          // (same preference as the final snap), not on a hidden one.
          let r = dRow === 0 ? snap("row", focus.row, -1) : focus.row;
          let c = dCol === 0 ? snap("col", focus.col, -1) : focus.col;
          const first = advance(r, c);
          if (!first) return;
          if (!startHidden && !isEmptyCell(r, c) && !isEmptyCell(first[0], first[1])) {
            for (let n = advance(r, c); n && !isEmptyCell(n[0], n[1]); n = advance(r, c)) {
              [r, c] = n;
            }
          } else {
            let n: [number, number] | null = first;
            while (n && isEmptyCell(n[0], n[1])) n = advance(n[0], n[1]);
            if (n) [r, c] = n;
            else {
              r = dRow > 0 ? lastRow : dRow < 0 ? 0 : focus.row;
              c = dCol > 0 ? lastCol : dCol < 0 ? 0 : focus.col;
            }
          }
          moveSnapped(r, c, dRow || -1, dCol || -1);
          return;
        }
      }
    }

    function handlePaste(clipboardData: DataTransfer) {
      if (isComposingRef.current) return;
      // Prefer the pasted ClipboardEvent's own data (which can include the
      // text/html <table> flavor an external Google Sheets copy provides)
      // over the in-app clipboard; fall back to the in-app clipboard when the
      // OS clipboard has nothing usable (e.g. writeText was denied on copy).
      // When the OS clipboard still holds exactly what we last copied, use the
      // typed in-app values so booleans, leading-zero strings etc. survive.
      const osText = clipboardData.getData("text/plain");
      const isOwnCopy =
        clipboardRef.current &&
        clipboardTextRef.current !== null &&
        osText === clipboardTextRef.current;
      let rawValues: string[][] | null = null;
      let values: CellValue[][] | null = null;
      if (isOwnCopy) values = clipboardRef.current;
      else {
        rawValues = parseClipboardData(clipboardData);
        if (!rawValues?.length || !rawValues[0]?.length) values = clipboardRef.current;
      }
      let columnMap: (number | null)[] | null = null;
      if (rawValues && pasteHeader !== "off" && rawValues.length > 1) {
        if (pasteHeader === "skip") rawValues = rawValues.slice(1);
        else {
          columnMap = matchHeaderRow(rawValues, columns, dataModel.cols);
          if (columnMap) rawValues = rawValues.slice(1);
        }
      }
      let grid: CellValue[][] | null = values ?? rawValues;
      if (!grid?.length || !grid[0]?.length) return;

      const selection = selectionManager.getRange();
      const raw = !values;
      if (onBeforePaste) {
        const out = onBeforePaste({
          grid: grid.map((row) => [...row]),
          target: { start: { ...selection.start }, end: { ...selection.end } },
          raw,
        });
        if (out === false || out === null) return;
        if (out) {
          if (!out.length || !out[0]?.length) return;
          grid = out;
        }
      }
      const srcRows = grid.length;
      if (columnMap) {
        // Header-named paste: each source column lands in the column it names.
        const named = columnMap.filter((t): t is number => t !== null);
        const rowPlan = planPaste(
          selection,
          srcRows,
          1,
          dataModel.rows,
          dataModel.cols,
          pasteOverflow === "expand-rows",
        );
        if (rowPlan.rowsToAdd > 0)
          structure("insertRows", "row", dataModel.rows, rowPlan.rowsToAdd);
        const mapped: { address: CellAddress; value: CellValue; source: CellChangeSource }[] = [];
        for (let r = selection.start.row; r <= rowPlan.endRow; r++) {
          const line = grid[r - selection.start.row];
          columnMap.forEach((target, j) => {
            if (target === null) return;
            const cell = line[j] ?? null;
            mapped.push({
              address: { row: r, col: target },
              value:
                typeof cell === "string" && raw
                  ? coerceValue(cell, validationStore.getValidation(r, target))
                  : cell,
              source: "paste",
            });
          });
        }
        commitCells(mapped);
        selectionManager.setRange({
          start: { row: selection.start.row, col: Math.min(...named) },
          end: { row: rowPlan.endRow, col: Math.max(...named) },
        });
        return;
      }
      const srcCols = Math.max(...grid.map((row) => row.length));
      const plan = planPaste(
        selection,
        srcRows,
        srcCols,
        dataModel.rows,
        dataModel.cols,
        pasteOverflow === "expand-rows",
      );
      const { endRow: destEndRow, endCol: destEndCol } = plan;
      // Appending rows is a structural change that clears undo history, so do it
      // before the write that the user can then undo as one step.
      if (plan.rowsToAdd > 0) structure("insertRows", "row", dataModel.rows, plan.rowsToAdd);

      const pairs: { address: CellAddress; value: CellValue; source: CellChangeSource }[] = [];
      for (let r = selection.start.row; r <= destEndRow; r++) {
        for (let c = selection.start.col; c <= destEndCol; c++) {
          const cell =
            grid[(r - selection.start.row) % srcRows][(c - selection.start.col) % srcCols] ?? null;
          // Raw external text is converted per the destination cell's rule; typed in-app values pass through.
          const value: CellValue =
            typeof cell === "string" && raw
              ? coerceValue(cell, validationStore.getValidation(r, c), columns?.[c])
              : cell;
          pairs.push({ address: { row: r, col: c }, value, source: "paste" });
        }
      }
      const { batch, rejected } = commitCells(pairs);

      const range = { start: selection.start, end: { row: destEndRow, col: destEndCol } };
      selectionManager.setRange(range);
      onPasteResult?.({
        range,
        written: batch.length,
        unchanged: pairs.length - batch.length - rejected.length,
        rejected,
        rowsAdded: plan.rowsToAdd,
        overflowRows: plan.overflowRows,
        overflowCols: plan.overflowCols,
      });
    }

    const activeRule = validationStore.getValidation(
      selectionManager.focus.row,
      selectionManager.focus.col,
    );
    const isListEditing = editing && activeRule?.type === "list";
    const isMultiListEditing = isListEditing && activeRule.multiple === true;
    // Function-valued options can be expensive, so evaluate once per edit
    // session (rule + cell) instead of on every keystroke-driven render.
    let allListOptions: string[] = [];
    if (isListEditing) {
      const { row, col } = selectionManager.focus;
      const cached = listOptionsCacheRef.current;
      if (cached && cached.rule === activeRule && cached.row === row && cached.col === col) {
        allListOptions = cached.options;
      } else {
        allListOptions = validationStore.getListOptions(selectionManager.focus, activeRule) ?? [];
        listOptionsCacheRef.current = { rule: activeRule, row, col, options: allListOptions };
      }
    } else {
      listOptionsCacheRef.current = null;
    }
    // Multi-select filters by the trailing token currently being typed (not
    // the whole comma-list) so already-confirmed picks don't hide the rest
    // of the options; single-select filters by the whole typed text.
    const multiInput = isMultiListEditing
      ? splitMultiSelectInput(filterText, activeRule.separator ?? ",")
      : null;
    const dropdownOptions = isListEditing
      ? multiInput
        ? allListOptions.filter(
            (option) =>
              multiInput.currentToken === "" ||
              option.toLowerCase().includes(multiInput.currentToken.toLowerCase()),
          )
        : allListOptions.filter(
            (option) =>
              filterText === "" || option.toLowerCase().includes(filterText.toLowerCase()),
          )
      : [];
    // No dropdown box when nothing matches what's been typed — an empty
    // floating box would just be visual noise, same as any autocomplete.
    const showDropdown = isListEditing && dropdownOptions.length > 0;
    const selectedMultiValues = multiInput?.confirmed ?? [];
    const isCheckboxCell = activeRule?.type === "checkbox";

    function handleOverlayKeyDownCapture(e: React.KeyboardEvent) {
      if (!showDropdown) return;
      if (isComposingRef.current || e.nativeEvent.isComposing) return;
      // Tab/Shift+Tab move the dropdown highlight the same as Down/Up while
      // the dropdown is open, instead of committing and moving to the next
      // cell — the dropdown's own candidates take Tab focus first.
      if (e.key === "ArrowDown" || (e.key === "Tab" && !e.shiftKey)) {
        e.preventDefault();
        e.stopPropagation();
        setDropdownHighlight((i) => Math.min(dropdownOptions.length - 1, i + 1));
      } else if (e.key === "ArrowUp" || (e.key === "Tab" && e.shiftKey)) {
        e.preventDefault();
        e.stopPropagation();
        // -1 -> 0 so the first Up/Shift+Tab with nothing highlighted lands on
        // the first option rather than clamping to -1 forever.
        setDropdownHighlight((i) => Math.max(0, i - 1));
      } else if ((e.key === "Enter" || e.key === " ") && dropdownHighlight !== -1) {
        // Only hijack Enter/Space once the user has actually navigated the
        // list with arrow keys (or Tab) — otherwise they must commit or type
        // whatever text the user typed (validated normally), not silently
        // substitute the first option in the list.
        const value = dropdownOptions[dropdownHighlight];
        if (value !== undefined) {
          e.preventDefault();
          e.stopPropagation();
          handleDropdownSelect(value);
        }
      }
    }

    function assertCol(col: number) {
      if (!Number.isInteger(col) || col < 0 || col >= dataModel.cols) {
        throw new RangeError(`Column ${col} is out of bounds for ${dataModel.cols} columns`);
      }
    }

    function assertRow(row: number) {
      if (!Number.isInteger(row) || row < 0 || row >= dataModel.rows) {
        throw new RangeError(`Row ${row} is out of bounds for ${dataModel.rows} rows`);
      }
    }

    function structure(
      type: StructureChangeEvent["type"],
      axis: "row" | "col",
      at: number,
      delta: number,
    ) {
      const count = Math.abs(delta);
      const size = axis === "row" ? dataModel.rows : dataModel.cols;
      if (!Number.isInteger(at) || !Number.isInteger(count) || count < 1) {
        throw new RangeError(`${type}: at and count must be integers, count >= 1`);
      }
      if (delta > 0 ? at < 0 || at > size : at < 0 || at + count > size) {
        throw new RangeError(`${type}: range out of bounds for ${size} ${axis}s`);
      }
      if (delta < 0 && count >= size) throw new RangeError(`${type}: cannot delete every ${axis}`);
      if (isComposingRef.current) return;
      // Any open edit refers to the old geometry: drop it uncommitted.
      if (editingRef.current) {
        editorRef.current?.reset();
        setEditing(false);
      }
      dataModel.shiftAxis(axis, at, delta);
      validationStore.shiftAxis(axis, at, delta);
      revalidateUniqueRules(dataModel, validationStore);
      gridRenderer.shiftAxis(axis, at, delta);
      selectionManager.resize(dataModel.rows, dataModel.cols);
      history.clear();
      drawNow();
      callbacksRef.current.onStructureChange?.({
        type,
        at,
        count,
        rows: dataModel.rows,
        cols: dataModel.cols,
      });
    }

    useImperativeHandle(
      ref,
      (): SpreadsheetHandle => ({
        getValue(row, col) {
          return dataModel.getValue(row, col);
        },
        setValue(row, col, value) {
          return (
            commitCells([{ address: { row, col }, value, source: "api" }]).rejected.length === 0
          );
        },
        trySetValue(row, col, value) {
          const address = { row, col };
          const { rejected } = commitCells([{ address, value, source: "api" }]);
          if (rejected.length === 0) return { ok: true };
          return {
            ok: false,
            message:
              validationStore.evaluate(address, value).message ?? validationMessagesEn.invalid(),
          };
        },
        getRangeValues(range) {
          return dataModel.getRangeValues(normalizeRange(range));
        },
        setRangeValues(range, values) {
          const norm = normalizeRange(range);
          const pairs: { address: CellAddress; value: CellValue; source: CellChangeSource }[] = [];
          for (let r = 0; r < values.length; r++) {
            const rowValues = values[r];
            for (let c = 0; c < rowValues.length; c++) {
              pairs.push({
                address: { row: norm.start.row + r, col: norm.start.col + c },
                value: rowValues[c],
                source: "api",
              });
            }
          }
          // All-or-nothing on addresses: an out-of-bounds cell throws before
          // anything is written, so a RangeError never leaves a partial commit.
          for (const { address } of pairs) dataModel.assertInBounds(address);
          const { rejected } = commitCells(pairs);
          const rejections = rejected.map((address) => ({
            address,
            message:
              validationStore.evaluate(address, pairs.find((p) => p.address === address)!.value)
                .message ?? validationMessagesEn.invalid(),
          }));
          const rejectedKeys = new Set(rejected.map((a) => `${a.row},${a.col}`));
          const applied = pairs
            .map((p) => p.address)
            .filter((a) => !rejectedKeys.has(`${a.row},${a.col}`));
          return { applied, rejected, rejections };
        },
        getData() {
          return dataModel.getSnapshot();
        },
        getRecords(options) {
          return buildRecords(
            dataModel.getSnapshot(),
            columnKeys(columnsRef.current, dataModel.cols),
            options,
          );
        },
        toText(options) {
          let headerRow: string[] | null = null;
          if (options?.header) {
            const cols = columnsRef.current;
            const keys = columnKeys(cols, dataModel.cols);
            headerRow = keys.map((k, c) => cols?.[c]?.header ?? k);
          }
          return toDelimitedText(dataModel.getSnapshot(), headerRow, options);
        },
        setData(data, options) {
          const resize = options?.resize ?? false;
          let next = data;
          let resized = false;
          if (resize) {
            if (data.length < 1) throw new RangeError("setData: data must have at least one row");
            let width = 1;
            for (const row of data) if (row.length > width) width = row.length;
            const targetCols = resize === true ? width : dataModel.cols;
            if (width > targetCols) {
              throw new RangeError(
                `setData expected at most ${targetCols} columns, received ${width}`,
              );
            }
            next = data.map((row) =>
              row.length === targetCols
                ? row
                : row.concat(Array(targetCols - row.length).fill(null)),
            );
            const oldRows = dataModel.rows;
            const oldCols = dataModel.cols;
            resized = next.length !== oldRows || targetCols !== oldCols;
            if (resized) {
              if (isComposingRef.current) return;
              if (editingRef.current) {
                editorRef.current?.reset();
                setEditing(false);
              }
              dataModel.resize(next.length, targetCols);
              validationStore.resizeAxis("row", oldRows, next.length);
              validationStore.resizeAxis("col", oldCols, targetCols);
              if (next.length !== oldRows) {
                gridRenderer.shiftAxis(
                  "row",
                  Math.min(oldRows, next.length),
                  next.length - oldRows,
                );
              }
              if (targetCols !== oldCols) {
                gridRenderer.shiftAxis("col", Math.min(oldCols, targetCols), targetCols - oldCols);
              }
              selectionManager.resize(next.length, targetCols);
            }
          } else {
            if (data.length !== dataModel.rows) {
              throw new RangeError(
                `setData expected ${dataModel.rows} rows, received ${data.length}`,
              );
            }
            for (let r = 0; r < data.length; r++) {
              if (data[r].length !== dataModel.cols) {
                throw new RangeError(
                  `setData expected ${dataModel.cols} columns on row ${r}, received ${data[r].length}`,
                );
              }
            }
          }
          // A programmatic full replacement, not a user edit: skip onChange and
          // reject rules, drop undo history, and re-evaluate every warning.
          dataModel.loadSnapshot(next);
          history.clear();
          if (validateOnLoad) {
            revalidateRange(dataModel, validationStore, {
              start: { row: 0, col: 0 },
              end: { row: dataModel.rows - 1, col: dataModel.cols - 1 },
            });
          }
          if (resize) {
            drawNow();
            if (resized) {
              callbacksRef.current.onStructureChange?.({
                type: "setData",
                at: 0,
                count: 0,
                rows: dataModel.rows,
                cols: dataModel.cols,
              });
            }
          }
        },
        insertRows: (at, count = 1) => structure("insertRows", "row", at, count),
        deleteRows: (at, count = 1) => structure("deleteRows", "row", at, -count),
        insertCols: (at, count = 1) => structure("insertCols", "col", at, count),
        deleteCols: (at, count = 1) => structure("deleteCols", "col", at, -count),
        setValidation(range, rule) {
          const normalized = normalizeRange(range);
          validationStore.setValidation(normalized, rule);
          revalidateRange(dataModel, validationStore, normalized);
          // A unique rule's scope (and clashes outside `range`) just changed.
          revalidateUniquePeers(dataModel, validationStore, [
            normalized.start,
            normalized.end,
            { row: normalized.start.row, col: normalized.end.col },
            { row: normalized.end.row, col: normalized.start.col },
          ]);
          requestRedraw();
        },
        getValidation(row, col) {
          return validationStore.getValidation(row, col);
        },
        getInvalidCells() {
          return dataModel.getWarnings().map((w) => ({ address: w.address, message: w.message }));
        },
        hasErrors() {
          return dataModel.getWarnings().length > 0;
        },
        validate() {
          revalidateAll(dataModel, validationStore);
          requestRedraw();
          return dataModel.getWarnings();
        },
        goToNextError(direction = 1) {
          return goToNextError(direction);
        },
        getSelection() {
          return selectionManager.getRange();
        },
        setSelection(range) {
          selectionManager.setRange(range);
        },
        scrollToCell(row, col) {
          scrollToCell(
            Math.max(0, Math.min(dataModel.rows - 1, row)),
            Math.max(0, Math.min(dataModel.cols - 1, col)),
          );
          requestRedraw();
        },
        getColumnWidth(col) {
          assertCol(col);
          return gridRenderer.getColWidth(col);
        },
        setColumnWidth(col, width) {
          assertCol(col);
          gridRenderer.setColWidth(col, width);
          requestRedraw();
        },
        getRowHeight(row) {
          assertRow(row);
          return gridRenderer.getRowHeight(row);
        },
        setRowHeight(row, height) {
          assertRow(row);
          gridRenderer.setRowHeight(row, height);
          requestRedraw();
        },
        getColumnOverflow(col) {
          assertCol(col);
          return gridRenderer.getColumnOverflow(col);
        },
        setFrozen(frozenRows, frozenCols) {
          gridRenderer.setFrozen(frozenRows, frozenCols);
          requestRedraw();
        },
        getFrozen() {
          return gridRenderer.getFrozen();
        },
        setColumnHidden(col, hidden) {
          assertCol(col);
          gridRenderer.setColumnHidden(col, hidden);
          requestRedraw();
        },
        isColumnHidden(col) {
          assertCol(col);
          return gridRenderer.isColumnHidden(col);
        },
        setRowHidden(row, hidden) {
          assertRow(row);
          gridRenderer.setRowHidden(row, hidden);
          requestRedraw();
        },
        isRowHidden(row) {
          assertRow(row);
          return gridRenderer.isRowHidden(row);
        },
        setColumnOverflow(col, mode) {
          assertCol(col);
          gridRenderer.setColumnOverflow(col, mode);
          requestRedraw();
        },
      }),
      // `commitCells` is recreated every render but only closes over values that
      // are stable for the component's lifetime (dataModel, history, commitCtx and
      // the callbacks ref), so the handle never sees a stale one.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [
        dataModel,
        validationStore,
        selectionManager,
        gridRenderer,
        commitCtx,
        requestRedraw,
        scrollToCell,
        validateOnLoad,
      ],
    );

    const selection = selectionManager.getRange();
    const activeCell = selectionManager.focus;
    const { left: scrollLeft, top: scrollTop } = scrollRef.current;
    const activeCellRect = gridRenderer.cellRect(activeCell, scrollLeft, scrollTop);

    // Hovering a warning cell takes priority; otherwise fall back to showing
    // the active cell's own warning (but not while its edit box is covering
    // it — the user is already looking right at it).
    const warningCell =
      hoveredCell && dataModel.hasWarning(hoveredCell.row, hoveredCell.col)
        ? hoveredCell
        : !editing && dataModel.hasWarning(activeCell.row, activeCell.col)
          ? activeCell
          : null;
    const warningMessage = warningCell
      ? dataModel.getWarningMessage(warningCell.row, warningCell.col)
      : null;
    const warningRect = warningCell
      ? gridRenderer.cellRect(warningCell, scrollLeft, scrollTop)
      : null;

    // Screen-reader description of the active cell: "B3、列見出し、値 …、警告 …".
    const activeValue = dataModel.getValue(activeCell.row, activeCell.col);
    const activeWarning = dataModel.hasWarning(activeCell.row, activeCell.col)
      ? dataModel.getWarningMessage(activeCell.row, activeCell.col)
      : null;
    const activeColLetter = columnLabel(activeCell.col);
    const activeHeader = gridRenderer.getColumnHeader(activeCell.col);
    const activeLabel = `${activeColLetter}${activeCell.row + 1}${activeHeader !== activeColLetter ? `(${activeHeader})` : ""}`;
    const activeCheckbox =
      validationStore.getValidation(activeCell.row, activeCell.col)?.type === "checkbox";
    const activeValueText = activeCheckbox
      ? activeValue === true
        ? "チェック済み"
        : "未チェック"
      : activeValue === null || activeValue === ""
        ? "空"
        : String(activeValue);
    const activeAnnouncement = `${activeLabel}、値 ${activeValueText}${activeWarning ? `、警告 ${activeWarning}` : ""}`;

    const fillCorner = {
      x:
        gridRenderer.colScreenX(selection.end.col, scrollLeft) +
        gridRenderer.getColWidth(selection.end.col),
      y:
        gridRenderer.rowScreenY(selection.end.row, scrollTop) +
        gridRenderer.getRowHeight(selection.end.row),
    };

    // The handle is a DOM control above the canvas: hide it when the
    // selection's corner is scrolled out underneath a frozen strip, or a
    // drag from it would act on cells the user can't see.
    const effFrozen = gridRenderer.getEffectiveFrozen();
    const fillHidden =
      (selection.end.col >= effFrozen.cols &&
        fillCorner.x <= HEADER_WIDTH + gridRenderer.frozenWidth()) ||
      (selection.end.row >= effFrozen.rows &&
        fillCorner.y <= HEADER_HEIGHT + gridRenderer.frozenHeight());

    let fillPreviewStyle: React.CSSProperties | null = null;
    if (fillPreview) {
      const startRect = gridRenderer.cellRect(fillPreview.start, scrollLeft, scrollTop);
      const endRect = gridRenderer.cellRect(fillPreview.end, scrollLeft, scrollTop);
      fillPreviewStyle = {
        position: "absolute",
        left: startRect.x,
        top: startRect.y,
        width: endRect.x + endRect.width - startRect.x,
        height: endRect.y + endRect.height - startRect.y,
        border: "1px dashed var(--ss-accent, #1a73e8)",
        pointerEvents: "none",
      };
    }

    return (
      <div
        ref={containerRef}
        className="ss-viewport"
        role="grid"
        aria-label={ariaLabel}
        aria-rowcount={rows}
        aria-colcount={cols}
        aria-multiselectable="true"
        style={{ position: "relative", overflow: "auto", width: "100%", height: "100%" }}
      >
        <div
          style={{
            position: "relative",
            width: gridRenderer.totalWidth() + HEADER_WIDTH,
            height: gridRenderer.totalHeight() + HEADER_HEIGHT,
          }}
        >
          {/*
          Both the canvas and the overlay layer are nested inside ONE sticky
          wrapper (rather than being sticky siblings) so the overlay layer's
          containing block is the wrapper itself — whose natural top-left is
          0,0 because the canvas is its only normal-flow content. If the
          overlay layer were sticky as a sibling *after* the canvas, its
          static flow position would start below the canvas's own rendered
          height, and it would only "stick" to the viewport once scrolled
          past that offset — the editor input would silently jump to the
          wrong screen position on first use.
        */}
          <div style={{ position: "sticky", top: 0, left: 0 }}>
            <canvas
              ref={canvasRef}
              className="ss-canvas"
              aria-hidden="true"
              style={{ display: "block" }}
              onPointerDown={handleCanvasPointerDown}
              onPointerMove={handleCanvasPointerMove}
              onPointerUp={handleCanvasPointerUp}
              onPointerCancel={() => {
                endTouchGesture();
                dragSelectingRef.current = false;
                resizingRef.current = null;
                stopAutoScroll();
              }}
              onPointerLeave={handleCanvasPointerLeave}
              onDoubleClick={handleCanvasDoubleClick}
              onContextMenu={handleCanvasContextMenu}
            />
            <div
              className="ss-overlay-layer"
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: 0,
                height: 0,
                overflow: "visible",
              }}
              onKeyDownCapture={handleOverlayKeyDownCapture}
            >
              <div className="ss-visually-hidden" role="row" aria-rowindex={activeCell.row + 1}>
                <div
                  id={activeCellId}
                  role="gridcell"
                  aria-colindex={activeCell.col + 1}
                  aria-selected="true"
                  aria-invalid={activeWarning ? true : undefined}
                >
                  {activeAnnouncement}
                </div>
              </div>
              <div
                className="ss-visually-hidden"
                role="status"
                aria-live="polite"
                aria-atomic="true"
              >
                {activeAnnouncement}
              </div>
              <EditorOverlay
                ref={editorRef}
                ariaLabel={`${ariaLabel}のセル入力`}
                activeDescendantId={activeCellId}
                listboxId={showDropdown ? listboxId : undefined}
                highlightedOptionId={
                  showDropdown && dropdownHighlight >= 0 ? optionId(dropdownHighlight) : undefined
                }
                describedById={
                  editRejection
                    ? rejectionId
                    : warningRect && warningMessage
                      ? tooltipId
                      : undefined
                }
                rect={activeCellRect}
                editing={editing}
                overflowMode={gridRenderer.getColumnOverflow(activeCell.col)}
                isComposingRef={isComposingRef}
                pendingBlurRef={pendingBlurRef}
                onTypingStart={() => {
                  editOriginRef.current = null;
                  setEditing(true);
                  setDropdownHighlight(-1);
                }}
                onBeginExisting={() => beginExistingEdit(activeCell)}
                isCheckboxCell={isCheckboxCell}
                onToggleCheckbox={() => toggleCheckbox(selectionManager.focus)}
                onCommit={(value, moveDelta) => {
                  const address = selectionManager.focus;
                  const coerced = coerceEditValue(address, value);
                  const { rejected } = commitCells([{ address, value: coerced, source: "edit" }]);
                  if (rejected.length > 0 && moveDelta && rejectBehavior === "keep-editing") {
                    setEditRejection({
                      address,
                      message:
                        validationStore.evaluate(address, coerced).message ??
                        validationMessagesEn.invalid(),
                    });
                    return false;
                  }
                  setEditRejection(null);
                  setEditing(false);
                  if (moveDelta) {
                    if (moveDelta.dCol !== 0) {
                      // Tab commit: remember the row-start column (first Tab in the run only).
                      if (tabHomeColRef.current === null) tabHomeColRef.current = address.col;
                      selectionManager.moveBy(moveDelta.dRow, moveDelta.dCol, false);
                    } else if (moveDelta.dRow !== 0 && tabHomeColRef.current !== null) {
                      const homeCol = tabHomeColRef.current;
                      tabHomeColRef.current = null;
                      selectionManager.moveTo(
                        { row: address.row + moveDelta.dRow, col: homeCol },
                        false,
                      );
                    } else {
                      selectionManager.moveBy(moveDelta.dRow, moveDelta.dCol, false);
                    }
                  }
                  editorRef.current?.focusCatcher();
                }}
                onCancel={() => {
                  setEditRejection(null);
                  setEditing(false);
                  editorRef.current?.focusCatcher();
                }}
                onNavigate={(dRow, dCol, extend, viaTab) => {
                  if (viaTab) {
                    if (tabHomeColRef.current === null)
                      tabHomeColRef.current = selectionManager.focus.col;
                  } else {
                    tabHomeColRef.current = null;
                  }
                  selectionManager.moveBy(dRow, dCol, extend);
                }}
                onCopy={handleCopy}
                onCut={handleCut}
                onSelectAll={handleSelectAll}
                onCollapseSelection={handleCollapseSelection}
                onJump={handleJump}
                onPaste={handlePaste}
                onDeleteSelection={handleDeleteSelection}
                onUndo={handleUndo}
                onNextError={goToNextError}
                onRedo={handleRedo}
                onValueChange={(value) => {
                  setFilterText(value);
                  if (preserveDropdownHighlightRef.current) {
                    preserveDropdownHighlightRef.current = false;
                  } else {
                    setDropdownHighlight(-1);
                  }
                }}
              />
              {!editing && !fillHidden && (
                <FillHandle
                  onContextMenu={handleCanvasContextMenu}
                  corner={fillCorner}
                  selection={selection}
                  isComposingRef={isComposingRef}
                  toCellAddress={toCellAddress}
                  startAutoScroll={startAutoScroll}
                  stopAutoScroll={stopAutoScroll}
                  autoScrollPointer={autoScrollRef.current}
                  onPreview={setFillPreview}
                  onCommitFill={handleCommitFill}
                />
              )}
              {showDropdown && (
                <DropdownOverlay
                  rect={{
                    x: activeCellRect.x,
                    y: activeCellRect.y + activeCellRect.height,
                    width: activeCellRect.width,
                  }}
                  options={dropdownOptions}
                  highlightedIndex={dropdownHighlight}
                  onSelect={handleDropdownSelect}
                  id={listboxId}
                  optionId={optionId}
                  multiple={isMultiListEditing}
                  selectedValues={selectedMultiValues}
                />
              )}
              {fillPreviewStyle && <div style={fillPreviewStyle} />}
              {editing && editRejection && (
                <WarningTooltip
                  id={rejectionId}
                  role="alert"
                  rect={gridRenderer.cellRect(editRejection.address, scrollLeft, scrollTop)}
                  message={editRejection.message}
                />
              )}
              {warningRect && warningMessage && (
                <WarningTooltip id={tooltipId} rect={warningRect} message={warningMessage} />
              )}
            </div>
          </div>
        </div>
      </div>
    );
  },
);

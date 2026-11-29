# @xpadev-net/spread-sheets

A React spreadsheet UI component: a Canvas-rendered grid with CJK-IME-safe cell
editing, per-cell/range data validation (including dropdown lists), rectangular
range selection, autofill, and paste support for external Google Sheets HTML
tables.

**Out of scope by design:** there is no formula/calculation engine, and no
file, network, or clipboard-backend persistence. This is purely an
input/output UI component — you own the data (`initialData` in, `getData()`
out) and any storage or computation around it.

**Live demo & docs:** https://xpadev-net.github.io/spread-sheets/

## Requirements

- React 19 (`react`, `react-dom` — declared as peer dependencies, not bundled)

## Installation

This package is not published to a registry. Build it locally and consume it
via a `file:` dependency or your package manager's workspace linking:

```bash
pnpm install
pnpm run pack   # builds dist/index.js, dist/index.d.ts, dist/index.css via tsdown
```

Then, from a consuming project's `package.json`:

```json
{
  "dependencies": {
    "@xpadev-net/spread-sheets": "file:../path/to/spread-sheets"
  }
}
```

## Quick start

```tsx
import { useRef } from "react";
import { Spreadsheet, type SpreadsheetHandle } from "@xpadev-net/spread-sheets";
import "@xpadev-net/spread-sheets/style.css";

function App() {
  const sheetRef = useRef<SpreadsheetHandle>(null);

  return (
    <div style={{ width: 800, height: 500 }}>
      <Spreadsheet
        ref={sheetRef}
        rows={100}
        cols={26}
        validations={[
          {
            range: { start: { row: 0, col: 2 }, end: { row: 99, col: 2 } },
            rule: {
              type: "list",
              values: ["Apple", "Banana", "Cherry"],
              strict: true,
              mode: "warn",
            },
          },
        ]}
        onChange={(e) => console.log("cell changed", e)}
      />
    </div>
  );
}
```

The `<Spreadsheet>` component sizes itself to fill its parent — give the
parent an explicit width/height (as above), a flex/grid layout, or similar.

## `<Spreadsheet>` props

| Prop                 | Type                                                                                                   | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| -------------------- | ------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rows`               | `number`                                                                                               | Row count. Changing it resizes the sheet in place: cells beyond the new size are dropped, the selection is clamped, and undo history is cleared.                                                                                                                                                                                                                                                                                                                        |
| `cols`               | `number`                                                                                               | Column count. Same behaviour as `rows`.                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `columns?`           | `ColumnDef[]`                                                                                          | Per-column config, indexed by column. See [`ColumnDef`](#columndef). Re-applied when its `width`/`overflow`/`header`/`hidden` values change (inline literals are fine); this resets runtime column resizes. `align` and `format` are applied on every change of the array without resetting resizes.                                                                                                                                                                    |
| `validateOnLoad?`    | `boolean`                                                                                              | Default `true`. Flags existing values that violate the validation rules (warning marker only; values are never changed) at mount and after `setData()`. `setValidation()` always re-evaluates its range.                                                                                                                                                                                                                                                                |
| `initialData?`       | `CellValue[][]`                                                                                        | Initial cell values, `rows` × `cols`. `null` entries are empty cells. Read **only at mount** — to replace data later use `setData()` or change `key`.                                                                                                                                                                                                                                                                                                                   |
| `validations?`       | `{ range: CellRange; rule: ValidationRule }[]`                                                         | Validation rules. Re-applied when the array reference changes (memoize it), replacing all rules including ones set via `setValidation`. `setValidation` (via the ref) can still add/change/remove rules at runtime.                                                                                                                                                                                                                                                     |
| `onChange?`          | `(e: CellChangeEvent) => void`                                                                         | Fires on every committed cell write, from any source (see [`CellChangeEvent`](#cellchangeevent)).                                                                                                                                                                                                                                                                                                                                                                       |
| `onChangeBatch?`     | `(events: CellChangeEvent[]) => void`                                                                  | Fires once per operation (paste, fill, delete, `setRangeValues`, undo/redo, …) with every cell change it committed, after the per-cell `onChange` calls. Not fired when nothing changed. Use it to persist a 10,000-cell paste in one call.                                                                                                                                                                                                                             |
| `onValidationError?` | `(e: ValidationErrorEvent) => void`                                                                    | Fires when a written value fails its cell's validation rule — including `warn`-mode failures, which still commit.                                                                                                                                                                                                                                                                                                                                                       |
| `onSelectionChange?` | `(range: CellRange) => void`                                                                           | Fires whenever the selected range changes.                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `rejectBehavior?`    | `"discard" \| "keep-editing"`                                                                          | What Enter/Tab does with a value a `reject`-mode rule refuses. `"discard"` (default) closes the editor and keeps the old value. `"keep-editing"` leaves the editor open on the cell with the rule's message shown, so the user can fix it or press Escape to revert. Blur/click-away commits still discard. While a list dropdown has matching options, Tab highlights an option instead of committing.                                                                 |
| `messages?`          | `Partial<ValidationMessages>`                                                                          | Overrides for the built-in validation messages (each is a function, e.g. `numberMin: (min) => ...`). Pass `validationMessagesJa` for Japanese; omitted entries stay English. Changing it re-evaluates existing cells. Custom rules supply their own message string.                                                                                                                                                                                                     |
| `pasteOverflow?`     | `"expand-rows" \| "clip"`                                                                              | Pasted rows past the last row: `"expand-rows"` (default) appends rows (fires `onStructureChange`; keep `rows` in sync), `"clip"` drops them. Extra columns are always dropped. Dropped cells are reported in `onPasteResult`.                                                                                                                                                                                                                                           |
| `onBeforePaste?`     | `(e: { grid, target, raw }) => CellValue[][] \| false \| null \| void`                                 | Runs before a paste writes anything. Return a replacement grid to transform it, `false`/`null` to cancel.                                                                                                                                                                                                                                                                                                                                                               |
| `onPasteResult?`     | `(e: PasteResultEvent) => void`                                                                        | After each paste: `range`, `written`, `unchanged`, `rejected` addresses, `rowsAdded`, `overflowRows`, `overflowCols`.                                                                                                                                                                                                                                                                                                                                                   |
| `autoFocus?`         | `boolean`                                                                                              | Focus the grid on mount. Default `true`; pass `false` to avoid stealing focus from other inputs.                                                                                                                                                                                                                                                                                                                                                                        |
| `fillSingleNumber?`  | `"increment" \| "copy"`                                                                                | How autofill from a single numeric cell behaves. `"increment"` (default) adds 1 per step; `"copy"` repeats the value (like Excel/Sheets). Filling from 2+ numeric cells always continues their arithmetic series.                                                                                                                                                                                                                                                       |
| `freezeRows?`        | `number`                                                                                               | Number of leading rows kept in place while scrolling. Default `0`. Overrides runtime `setFrozen()` whenever it changes.                                                                                                                                                                                                                                                                                                                                                 |
| `freezeCols?`        | `number`                                                                                               | Number of leading columns kept in place while scrolling. Default `0`.                                                                                                                                                                                                                                                                                                                                                                                                   |
| `pasteHeader?`       | `"off" \| "skip" \| "auto"`                                                                            | First-row handling when pasting external data (Sheets/Excel). `"off"` (default) pastes it like any row; `"skip"` always drops the first row of a multi-row paste; `"auto"` drops it when every non-blank cell names a column (`ColumnDef.header` or `key`, case/width/whitespace-insensitive) and then writes each pasted column into the column it names, wherever it sits in the source (blank header cells are skipped). Not applied to copies made inside the grid. |
| `onStructureChange?` | `(e: StructureChangeEvent) => void`                                                                    | Fires after `insertRows` / `deleteRows` / `insertCols` / `deleteCols` with the new dimensions. The grid shifts its data, rules, warnings and row heights itself, but `rows` / `cols` (and `columns`) are still props: update them to match. See [`StructureChangeEvent`](#structurechangeevent).                                                                                                                                                                        |
| `ariaLabel?`         | `string`                                                                                               | Accessible name of the grid for screen readers. Default `"スプレッドシート"`.                                                                                                                                                                                                                                                                                                                                                                                           |
| `onColumnResize?`    | `(e: { col: number; width: number }) => void`                                                          | Fires once when a drag-resize of a column ends, if the width changed. Not fired for `setColumnWidth`.                                                                                                                                                                                                                                                                                                                                                                   |
| `onRowResize?`       | `(e: { row: number; height: number }) => void`                                                         | Fires once when a drag-resize of a row ends, if the height changed. Not fired for `setRowHeight`.                                                                                                                                                                                                                                                                                                                                                                       |
| `onContextMenu?`     | `(e: { address: CellAddress \| null; clientX: number; clientY: number; pointerType: string }) => void` | Fires on right-click or a touch long-press released without dragging, so you can show your own menu. The clicked cell is selected first unless it is already inside the selection. When provided, the native context menu is suppressed over the grid.                                                                                                                                                                                                                  |

Callbacks may be inline functions; the latest one is always used without re-subscribing.

## Imperative API (`SpreadsheetHandle`)

Obtained via `ref`. Every value-mutating method funnels through the same
validation pipeline as user edits — an imperative `setValue` on a cell with a
`reject`-mode rule can fail exactly like a rejected keystroke would.

Methods taking a row or column index (`getColumnWidth`, `setRowHidden`, …) throw `RangeError` for non-integer or out-of-bounds indices, like `getValue`.

<<<<<<< HEAD

| Method                                                                                                                                        | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `getValue(row, col): CellValue`                                                                                                               | Reads a single cell. Throws `RangeError` if out of bounds.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `setValue(row, col, value): boolean`                                                                                                          | Writes a single cell. Returns `false` only if a `reject`-mode rule blocked the write. Throws `RangeError` if out of bounds.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `trySetValue(row, col, value): { ok: true } \| { ok: false; message: string }`                                                                | Like `setValue`, but returns the validation message when a `reject`-mode rule blocked the write.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `getRangeValues(range): CellValue[][]`                                                                                                        | Reads a rectangular range as a 2D array.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `setRangeValues(range, values): { applied: CellAddress[]; rejected: CellAddress[]; rejections: { address: CellAddress; message: string }[] }` | Writes a rectangular range; reports which cells were written vs. rejected (`rejections` adds the validation message per rejected cell). Out-of-bounds addresses throw `RangeError` **before anything is written**, so there is no partial commit.                                                                                                                                                                                                                                                                                                                                                                                               |
| `getData(): CellValue[][]`                                                                                                                    | Snapshot of the entire sheet, always `rows` × `cols`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `setData(data)`                                                                                                                               | Replaces the entire sheet. `data` must be exactly `rows` × `cols` (throws `RangeError` otherwise). A programmatic reset, not a user edit: does not fire `onChange`, ignores `reject` rules, clears undo/redo history, and re-evaluates warnings.                                                                                                                                                                                                                                                                                                                                                                                                |
| `setValidation(range, rule \| null)`                                                                                                          | Sets (or, with `null`, clears) the validation rule for every cell in `range`. Overlapping cells: the most recent call covering a cell wins.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `getInvalidCells(): InvalidCell[]`                                                                                                            | Cells currently flagged invalid (`{ address, message }`, row-major) — warn and reject mode alike.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `hasErrors(): boolean`                                                                                                                        | Whether any cell is flagged invalid.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `validate(): InvalidCell[]`                                                                                                                   | Re-evaluates every cell that has a rule (custom rules that read other cells, blank `required` cells…), refreshes the markers and returns the invalid cells. Call before submitting.                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `goToNextError(direction?: 1 \| -1): CellAddress \| null`                                                                                     | Selects and scrolls to the next (or previous) invalid cell after the active cell, wrapping around. Returns `null` when nothing is invalid.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `getValidation(row, col): ValidationRule \| null`                                                                                             | Reads the active rule for a cell.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `getSelection(): CellRange`                                                                                                                   | Reads the current selection.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `setSelection(range)`                                                                                                                         | Sets the current selection.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `scrollToCell(row, col)`                                                                                                                      | Scrolls the minimum amount to bring the cell fully into view.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `insertRows(at, count = 1)` / `deleteRows(at, count = 1)`                                                                                     | Inserts `count` blank rows before `at` (`at === rows` appends) / deletes `count` rows from `at`. Shifts data, validation rules, warnings and row heights, clears undo history, drops any open edit uncommitted, and fires `onStructureChange` (update the `rows` prop to match). Throws `RangeError` for non-integer or out-of-bounds arguments, and when deleting every row. Ignored while an IME composition is active.                                                                                                                                                                                                                       |
| `insertCols(at, count = 1)` / `deleteCols(at, count = 1)`                                                                                     | Same as above for columns.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `setFrozen(rows, cols)` / `getFrozen(): { rows; cols }`                                                                                       | Pins the first `rows` rows / `cols` columns while scrolling. The `freezeRows` / `freezeCols` props overwrite it when they change.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `setColumnHidden(col, hidden)` / `isColumnHidden(col): boolean`                                                                               | Hides (zero width) or shows a column; its data, validation and width are kept.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `setRowHidden(row, hidden)` / `isRowHidden(row): boolean`                                                                                     | Hides (zero height) or shows a row. Hidden rows and columns are skipped by keyboard navigation.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `getColumnWidth(col): number` / `setColumnWidth(col, width)`                                                                                  | Reads/sets a column's width in pixels. `setColumnWidth` pins the column the same way a manual drag-resize does.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `getRowHeight(row): number` / `setRowHeight(row, height)`                                                                                     | Reads/sets a row's height in pixels. `setRowHeight` pins the row against the automatic wrap-height growth described below.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `getColumnOverflow(col): TextOverflowMode` / `setColumnOverflow(col, mode)`                                                                   | Reads/sets a column's text overflow behavior at runtime.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| =======                                                                                                                                       |
| Method                                                                                                                                        | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `getValue(row, col): CellValue`                                                                                                               | Reads a single cell. Throws `RangeError` if out of bounds.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `setValue(row, col, value): boolean`                                                                                                          | Writes a single cell. Returns `false` only if a `reject`-mode rule blocked the write. Throws `RangeError` if out of bounds.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `trySetValue(row, col, value): { ok: true } \| { ok: false; message: string }`                                                                | Like `setValue`, but returns the validation message when a `reject`-mode rule blocked the write.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `getRangeValues(range): CellValue[][]`                                                                                                        | Reads a rectangular range as a 2D array.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `setRangeValues(range, values): { applied: CellAddress[]; rejected: CellAddress[]; rejections: { address: CellAddress; message: string }[] }` | Writes a rectangular range; reports which cells were written vs. rejected (`rejections` adds the validation message per rejected cell). Out-of-bounds addresses throw `RangeError` **before anything is written**, so there is no partial commit.                                                                                                                                                                                                                                                                                                                                                                                               |
| `getData(): CellValue[][]`                                                                                                                    | Snapshot of the entire sheet, always `rows` × `cols`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `setData(data, options?)`                                                                                                                     | Replaces the entire sheet. Without options `data` must be exactly `rows` × `cols` (throws `RangeError` otherwise). `{ resize: "rows" }` adapts the row count (shorter rows are padded with `null`; rows wider than `cols` throw), `{ resize: true }` adapts rows and columns (the widest row sets `cols`); the new size is reported via `onStructureChange` with `type: "setData"`, so update `rows` / `cols` to match. Validation rules reaching the old last row/column stretch to the new one. A programmatic reset, not a user edit: does not fire `onChange`, ignores `reject` rules, clears undo/redo history, and re-evaluates warnings. |
| `getRecords({ skipEmptyRows?, emptyValue? }?)`                                                                                                | The sheet as an array of objects keyed by `ColumnDef.key` (else `header`, else the 0-based column index). Empty cells (`null` and `""` alike) are reported as `emptyValue` (`null` default, or `""`). `skipEmptyRows: true` drops every all-empty row, `"trailing"` only those at the end.                                                                                                                                                                                                                                                                                                                                                      |
| `toText({ format?, header?, skipEmptyRows?, emptyValue? }?)`                                                                                  | The sheet as TSV (default) or RFC 4180 CSV (`format: "csv"`, CRLF line breaks) text, ready to hand to another system. `header: true` prepends a header row (`ColumnDef.header`, else `key`, else the index). Empty cells become empty fields.                                                                                                                                                                                                                                                                                                                                                                                                   |
| `setValidation(range, rule \| null)`                                                                                                          | Sets (or, with `null`, clears) the validation rule for every cell in `range`. Overlapping cells: the most recent call covering a cell wins.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `getValidation(row, col): ValidationRule \| null`                                                                                             | Reads the active rule for a cell.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `getSelection(): CellRange`                                                                                                                   | Reads the current selection.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `setSelection(range)`                                                                                                                         | Sets the current selection.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `scrollToCell(row, col)`                                                                                                                      | Scrolls the minimum amount to bring the cell fully into view.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `insertRows(at, count = 1)` / `deleteRows(at, count = 1)`                                                                                     | Inserts `count` blank rows before `at` (`at === rows` appends) / deletes `count` rows from `at`. Shifts data, validation rules, warnings and row heights, clears undo history, drops any open edit uncommitted, and fires `onStructureChange` (update the `rows` prop to match). Throws `RangeError` for non-integer or out-of-bounds arguments, and when deleting every row. Ignored while an IME composition is active.                                                                                                                                                                                                                       |
| `insertCols(at, count = 1)` / `deleteCols(at, count = 1)`                                                                                     | Same as above for columns.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `setFrozen(rows, cols)` / `getFrozen(): { rows; cols }`                                                                                       | Pins the first `rows` rows / `cols` columns while scrolling. The `freezeRows` / `freezeCols` props overwrite it when they change.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `setColumnHidden(col, hidden)` / `isColumnHidden(col): boolean`                                                                               | Hides (zero width) or shows a column; its data, validation and width are kept.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `setRowHidden(row, hidden)` / `isRowHidden(row): boolean`                                                                                     | Hides (zero height) or shows a row. Hidden rows and columns are skipped by keyboard navigation.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `getColumnWidth(col): number` / `setColumnWidth(col, width)`                                                                                  | Reads/sets a column's width in pixels. `setColumnWidth` pins the column the same way a manual drag-resize does.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `getRowHeight(row): number` / `setRowHeight(row, height)`                                                                                     | Reads/sets a row's height in pixels. `setRowHeight` pins the row against the automatic wrap-height growth described below.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `getColumnOverflow(col): TextOverflowMode` / `setColumnOverflow(col, mode)`                                                                   | Reads/sets a column's text overflow behavior at runtime.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

> > > > > > > 958d185 (Add getRecords/toText export, variable-size setData, and header-aware paste)

## Types

### `CellValue`

```ts
type CellValue = string | number | boolean | null; // null = empty cell
```

### `CellAddress` / `CellRange`

```ts
type CellAddress = { row: number; col: number }; // 0-based
type CellRange = { start: CellAddress; end: CellAddress }; // inclusive
```

### `ColumnDef`

```ts
type ColumnDef = {
  width?: number; // pixels; default 100
  key?: string; // field name in getRecords(); also matches a pasted header row
  header?: string; // shown instead of the A/B/C… label; truncated with an ellipsis if it overflows
  overflow?: "ellipsis" | "wrap"; // default "ellipsis"
  hidden?: boolean; // start hidden (zero width); toggle later with setColumnHidden
  align?: "left" | "center" | "right"; // default: numbers right, everything else left
  format?: (value: CellValue) => string; // display-only (e.g. thousands separators); editor text, copy/paste and getData keep the raw value
  type?: "string" | "number" | "auto"; // "string" never converts text to numbers (IDs, codes, phone/postal keep "007", "1.0")
  normalize?: (raw: string) => string; // cleans typed/pasted text first, e.g. normalizers.trimNfkc (full-width -> half-width)
};
```

`columns` is indexed by column position — `columns[2]` configures column C
regardless of its `header` text. Omit an index (or pass `{}`) to use the
defaults for that column.

### `TextOverflowMode`

```ts
type TextOverflowMode = "ellipsis" | "wrap";
```

- **`ellipsis`** (default): text wider than the column is truncated with `…`.
  While editing, the edit box grows _horizontally_ to show the full value
  (overlapping later columns), independent of the column's own width.
- **`wrap`**: text wraps within the column's width across multiple lines.
  Wrapping is **character-based**, not word-based — this is deliberate so
  CJK text (which has no spaces to break on) wraps correctly, at the cost of
  breaking mid-word for Latin text. A row still in "auto" height (i.e. never
  explicitly resized — see `setRowHeight`) grows automatically to fit the
  tallest wrapped cell in it, for both the committed display and the edit
  box while editing that cell.

### `ValidationRule`

A discriminated union on `type`. Every variant accepts an optional
`mode?: "reject" | "warn"` (default `"warn"`) and `required?: boolean`
(blank or whitespace-only cells are then invalid instead of always passing —
blank cells are checked when the rule is set, on `setData`, and by `validate()`):

- **`"reject"`**: an invalid value is not written; the cell keeps its
  previous value.
- **`"warn"`**: an invalid value _is_ written, and the cell shows a small red
  warning indicator. Hovering the cell, or selecting it (when not being
  edited), shows the validation message in a tooltip.

```ts
type ListValidationRule = {
  type: "list";
  values: string[] | ((ctx: CellAddress) => string[]);
  strict?: boolean; // when true, only listed values are valid; also enables the dropdown-only entry restriction
  mode?: "reject" | "warn";
  multiple?: boolean; // multi-select; stored as a string joined by `separator`
  separator?: string; // default ","; options must not contain it (use e.g. ";" if they have commas)
};

type NumberValidationRule = {
  type: "number";
  min?: number;
  max?: number;
  integer?: boolean;
  mode?: "reject" | "warn";
};

type TextValidationRule = {
  type: "text";
  maxLength?: number; // counted in `lengthUnit`
  lengthUnit?: "codepoint" | "grapheme" | "utf16" | "utf8"; // default "codepoint"
  charset?: "cp932" | "shift_jis"; // reject chars the legacy encoding can't store (e.g. 😀; "shift_jis" also rejects 髙 ① ㈱)
  pattern?: RegExp;
  mode?: "reject" | "warn";
};

type DateValidationRule = {
  type: "date";
  min?: string; // 'YYYY-MM-DD'
  max?: string; // 'YYYY-MM-DD'
  mode?: "reject" | "warn";
};
// Calendar-date validation only — values are plain 'YYYY-MM-DD' strings.
// Typed or pasted text in other notations (2024/1/5, 20240105, 2024年1月5日, R6.1.5, Excel serial 45296) is converted to 'YYYY-MM-DD' automatically.
// No Date object, no timezone conversion, no ISO datetime.

type CustomValidationRule = {
  type: "custom";
  validate: (value: CellValue, address: CellAddress, ctx: ValidationContext) => true | string; // return an error message string to fail; ctx.getValue(row, col) reads other cells
  mode?: "reject" | "warn";
};
// Not re-run when other cells change — call validate() on the handle for that.

type UniqueValidationRule = {
  type: "unique";
  columns?: number[]; // composite key (0-based columns); default: the cell's own column
  ignoreCase?: boolean; // surrounding whitespace is always ignored
  message?: string; // default "Duplicate value"
  mode?: "reject" | "warn";
};
// Flags every cell whose key also appears in another row covered by the same
// rule (one setValidation call / one `validations` entry). Both halves of a
// duplicate pair are flagged, and fixing either clears both. Blank keys never
// clash. Apply it to every key column for composite keys.

type CheckboxValidationRule = {
  type: "checkbox";
  mode?: "reject" | "warn";
};
// A boolean cell rendered as a checkbox: click it (or press Space/Enter/F2 on
// the active cell) to toggle instead of opening the text editor.
```

A `list` rule makes its cells dropdown-enabled: entering edit mode opens a
popup of the options, filtered live by whatever's been typed (case-insensitive
substring match) — the popup hides itself entirely if nothing matches. With
`strict: true`, free text that doesn't match an option is invalid per `mode`
above; without `strict`, any text is accepted and the list is offered purely
as a typing aid.

### `CellChangeEvent`

```ts
type CellChangeEvent = {
  address: CellAddress;
  oldValue: CellValue;
  newValue: CellValue;
  source: "edit" | "dropdown" | "fill" | "api" | "paste" | "undo" | "redo";
};
```

### `StructureChangeEvent`

```ts
type StructureChangeEvent = {
  type: "insertRows" | "deleteRows" | "insertCols" | "deleteCols" | "setData"; // "setData": at/count are 0
  at: number; // index of the first inserted / deleted row or column
  count: number;
  rows: number; // dimensions after the change
  cols: number;
};
```

### `ValidationErrorEvent`

```ts
type ValidationErrorEvent = {
  address: CellAddress;
  value: CellValue;
  rule: ValidationRule;
  message: string;
  source: CellChangeEvent["source"];
};
```

## Data lifecycle and undo history

- **`initialData` is read only at mount.** Changing the prop later does nothing.
  To replace the data of a mounted sheet call `setData()`; to start over
  completely (data, selection, column widths, history) change the component's
  `key` so React remounts it.
- **`setData()` is a reset, not an edit.** It fires neither `onChange` nor
  `onChangeBatch`, ignores `reject` rules, clears undo/redo history, and
  re-evaluates warnings (only when `validateOnLoad` is on; otherwise warning
  markers are just cleared). Use `getData()` afterwards if you need to mirror it.
- **What counts as a change.** Writing a cell's current value is a no-op: no
  `onChange`, no history entry. Every other write — typing, dropdown, fill,
  paste, delete, and the imperative `setValue`/`setRangeValues` (`source:
"api"`) — goes through the same validation pipeline and fires `onChange` per
  cell, then `onChangeBatch` once for the whole operation. Only cells that
  actually committed are reported: rejected cells are not, and if nothing
  committed neither callback fires.
- **Undo/redo.** One user operation (a paste, a fill, a multi-cell delete, a
  `setRangeValues` call) is one undo step. Undo/redo re-fires `onChange` /
  `onChangeBatch` with `source: "undo"` / `"redo"` and **bypasses `reject`
  rules**, so history always moves in lockstep with the data. History holds the
  most recent 200 steps and is cleared by `setData()` and by changing `rows` /
  `cols`.
- **Rejected writes.** A `reject`-mode rule blocks the write, fires
  `onValidationError`, and records nothing in history. For keyboard edits,
  `rejectBehavior` chooses whether the editor closes or stays open after an
  Enter/Tab commit (click-away commits always close it).

## Interaction reference

| Action                                                       | Behavior                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Click a cell                                                 | Selects it.                                                                                                                                                                                                                                                                                                                                                       |
| Click + drag                                                 | Selects a rectangular range.                                                                                                                                                                                                                                                                                                                                      |
| Shift + click / Shift + Arrow                                | Extends the selection.                                                                                                                                                                                                                                                                                                                                            |
| Click a column header                                        | Selects the entire column.                                                                                                                                                                                                                                                                                                                                        |
| Click a row header                                           | Selects the entire row.                                                                                                                                                                                                                                                                                                                                           |
| Drag across column/row headers                               | Extends a multi-column/row selection.                                                                                                                                                                                                                                                                                                                             |
| Drag a column/row header's edge                              | Resizes that column/row (pins it against wrap-mode auto-height, for rows).                                                                                                                                                                                                                                                                                        |
| Double-click a cell / `Enter` / `F2`                         | Opens the cell for editing with its existing value pre-filled.                                                                                                                                                                                                                                                                                                    |
| Type directly on a selected cell                             | Opens the cell for editing, replacing its value — IME composition (e.g. Japanese, Chinese, Korean input) is fully supported here, including mid-composition edge cases like the box losing focus.                                                                                                                                                                 |
| `Enter` / `Tab` (editing)                                    | Commits and moves to the next row/column (`Shift` reverses direction).                                                                                                                                                                                                                                                                                            |
| `Escape` (editing)                                           | Discards the edit.                                                                                                                                                                                                                                                                                                                                                |
| `Delete` / `Backspace` (not editing)                         | Clears every cell in the current selection.                                                                                                                                                                                                                                                                                                                       |
| Home / End                                                   | Jumps to the first / last visible column of the row (`Ctrl`/`Cmd` + `Home` / `End`: first / last visible cell of the sheet). Hidden rows and columns are skipped. `Shift` extends the selection.                                                                                                                                                                  |
| Cmd/Ctrl + Arrow                                             | Jumps to the edge of the current data block, like Excel/Sheets. `Shift` extends the selection.                                                                                                                                                                                                                                                                    |
| `PageUp` / `PageDown`                                        | Moves the selection one viewport up / down.                                                                                                                                                                                                                                                                                                                       |
| Cmd/Ctrl + `A` / `X`                                         | Selects all / cuts the selection.                                                                                                                                                                                                                                                                                                                                 |
| `F8` / `Shift` + `F8` (not editing)                          | Jumps to the next / previous invalid cell, wrapping around.                                                                                                                                                                                                                                                                                                       |
| Cmd/Ctrl + `Z`, Cmd/Ctrl + `Shift` + `Z` or `Y`              | Undo / redo.                                                                                                                                                                                                                                                                                                                                                      |
| Click, or Space / Enter / `F2` on a `checkbox` cell          | Toggles the checkbox instead of opening the editor.                                                                                                                                                                                                                                                                                                               |
| Cmd/Ctrl + `C`                                               | Copies the selection (also mirrors to the OS clipboard as TSV, best-effort).                                                                                                                                                                                                                                                                                      |
| Cmd/Ctrl + `V`                                               | Pastes into the selection. Prefers an HTML `<table>` clipboard flavor (what copying from the actual Google Sheets web page produces) over plain text; plain text falls back to tab-delimited parsing (RFC 4180-style quoting; commas are never treated as separators). Whitespace in HTML cells is collapsed like a browser would; only `<br>` becomes a newline. |
| Drag the small handle at the selection's bottom-right corner | Autofill: a single numeric cell increments by 1 per step (or repeats, with `fillSingleNumber="copy"`); any other selection tiles its pattern into the dragged-over cells. This is this library's own simple rule, not a reimplementation of Excel/Sheets' pattern-detection autofill — there is no calculation engine here.                                       |

## What this library intentionally does not do

- **No formulas or calculations.** Cells hold literal values only.
- **No persistence.** No file I/O, no network calls, no `localStorage`. Get
  the data out with `getData()`/`getRangeValues()` and store it however you
  like; put it back in with `initialData` or `setData()`.
- **No autofill pattern detection.** See the autofill row above.

## Development

```bash
pnpm install
pnpm run dev     # Vite dev server for the demo app (src/App.tsx)
pnpm run check   # tsc --noEmit
pnpm run build   # typecheck + build the demo app
pnpm run pack    # build the publishable library (dist/)
```

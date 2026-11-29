import type React from "react";

const styles = {
  page: {
    maxWidth: 860,
    margin: "0 auto",
    padding: "8px 16px 64px",
    lineHeight: 1.6,
    color: "#202124",
    // Explicit light background: the page otherwise inherits whatever is
    // behind it (e.g. a dark host page), making this dark text unreadable —
    // same class of bug as the canvas needing its own background fill.
    background: "#ffffff",
    minHeight: "100%",
  } satisfies React.CSSProperties,
  h2: {
    fontSize: 20,
    marginTop: 40,
    marginBottom: 8,
    borderBottom: "1px solid #dadce0",
    paddingBottom: 6,
  } satisfies React.CSSProperties,
  h3: {
    fontSize: 15,
    marginTop: 24,
    marginBottom: 6,
  } satisfies React.CSSProperties,
  p: {
    fontSize: 14,
    margin: "8px 0",
  } satisfies React.CSSProperties,
  code: {
    background: "#f1f3f4",
    borderRadius: 3,
    padding: "1px 5px",
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
    fontSize: 12.5,
  } satisfies React.CSSProperties,
  pre: {
    background: "#f8f9fa",
    border: "1px solid #dadce0",
    borderRadius: 6,
    padding: 12,
    overflowX: "auto",
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
    fontSize: 12.5,
    lineHeight: 1.5,
  } satisfies React.CSSProperties,
  table: {
    width: "100%",
    borderCollapse: "collapse",
    fontSize: 13,
    margin: "8px 0 16px",
  } satisfies React.CSSProperties,
  th: {
    textAlign: "left",
    borderBottom: "2px solid #dadce0",
    padding: "6px 8px",
    background: "#f8f9fa",
  } satisfies React.CSSProperties,
  td: {
    textAlign: "left",
    borderBottom: "1px solid #e8eaed",
    padding: "6px 8px",
    verticalAlign: "top",
  } satisfies React.CSSProperties,
};

function Pre({ children }: { children: string }) {
  return (
    <pre style={styles.pre}>
      <code>{children}</code>
    </pre>
  );
}

function Table({ head, rows }: { head: string[]; rows: React.ReactNode[][] }) {
  return (
    <table style={styles.table}>
      <thead>
        <tr>
          {head.map((h) => (
            <th key={h} style={styles.th}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, i) => (
          <tr key={i}>
            {row.map((cell, j) => (
              <td key={j} style={styles.td}>
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function C({ children }: { children: string }) {
  return <code style={styles.code}>{children}</code>;
}

export function Docs() {
  return (
    <div style={styles.page}>
      <p style={styles.p}>
        A React spreadsheet UI component: a Canvas-rendered grid with CJK-IME-safe cell editing,
        per-cell/range data validation (including dropdown lists), rectangular range selection,
        autofill, and paste support for external Google Sheets HTML tables.
      </p>
      <p style={styles.p}>
        <strong>Out of scope by design:</strong> there is no formula/calculation engine, and no
        file, network, or clipboard-backend persistence. This is purely an input/output UI component
        — you own the data (<C>initialData</C> in, <C>getData()</C> out) and any storage or
        computation around it.
      </p>

      <h2 style={styles.h2}>Requirements</h2>
      <p style={styles.p}>
        React 19 (<C>react</C>, <C>react-dom</C> — declared as peer dependencies, not bundled).
      </p>

      <h2 style={styles.h2}>Installation</h2>
      <p style={styles.p}>
        This package is not published to a registry. Build it locally and consume it via a{" "}
        <C>file:</C> dependency or your package manager's workspace linking:
      </p>
      <Pre>{`pnpm install\npnpm run pack   # builds dist/index.js, dist/index.d.ts, dist/index.css via tsdown`}</Pre>
      <p style={styles.p}>Then, from a consuming project's package.json:</p>
      <Pre>{`{\n  "dependencies": {\n    "@xpadev-net/spread-sheets": "file:../path/to/spread-sheets"\n  }\n}`}</Pre>

      <h2 style={styles.h2}>Quick start</h2>
      <Pre>{`import { useRef } from "react";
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
            rule: { type: "list", values: ["Apple", "Banana", "Cherry"], strict: true, mode: "warn" },
          },
        ]}
        onChange={(e) => console.log("cell changed", e)}
      />
    </div>
  );
}`}</Pre>
      <p style={styles.p}>
        The <C>&lt;Spreadsheet&gt;</C> component sizes itself to fill its parent — give the parent
        an explicit width/height, a flex/grid layout, or similar.
      </p>

      <h2 style={styles.h2}>{"<Spreadsheet> props"}</h2>
      <Table
        head={["Prop", "Type", "Description"]}
        rows={[
          [
            <C key="a">rows</C>,
            <C key="b">number</C>,
            "Row count. Changing it resizes the sheet in place (out-of-range cells are dropped and undo history is cleared).",
          ],
          [
            <C key="a">cols</C>,
            <C key="b">number</C>,
            "Column count. Changing it resizes the sheet in place (out-of-range cells are dropped and undo history is cleared).",
          ],
          [
            <C key="a">columns?</C>,
            <C key="b">ColumnDef[]</C>,
            "Per-column config, indexed by column. See ColumnDef below. Re-applied when width/overflow/header/hidden change (this resets runtime column resizes); align and format are applied on every change without resetting resizes.",
          ],
          [
            <C key="a">initialData?</C>,
            <C key="b">CellValue[][]</C>,
            <>
              Initial cell values, <C>rows</C> × <C>cols</C>. <C>null</C> entries are empty cells.
            </>,
          ],
          [
            <C key="a">validations?</C>,
            <C key="b">{"{ range: CellRange; rule: ValidationRule }[]"}</C>,
            "Validation rules. Applied at mount and re-applied (replacing all rules, including ones added via setValidation) whenever the array reference changes, so memoize it or define it outside the component. setValidation (via the ref) can add/change/remove rules at runtime.",
          ],
          [
            <C key="a">onChange?</C>,
            <C key="b">(e: CellChangeEvent) =&gt; void</C>,
            "Fires on every committed cell write, from any source.",
          ],
          [
            <C key="a">rejectBehavior?</C>,
            <C key="b">{'"discard" | "keep-editing"'}</C>,
            "What Enter/Tab does with a value a reject-mode rule refuses. discard (default) closes the editor and keeps the old value; keep-editing leaves it open with the rule's message shown (Escape reverts). Blur/click-away commits still discard.",
          ],
          [
            <C key="a">messages?</C>,
            <C key="b">{"Partial<ValidationMessages>"}</C>,
            "Overrides for the built-in validation messages (each is a function). Pass validationMessagesJa for Japanese; omitted entries stay English.",
          ],
          [
            <C key="a">onChangeBatch?</C>,
            <C key="b">{"(events: CellChangeEvent[]) => void"}</C>,
            "Fires once per operation (paste, fill, delete, setRangeValues, undo/redo, …) with every cell change it committed, after the per-cell onChange calls. Not fired when nothing changed.",
          ],
          [
            <C key="a">onValidationError?</C>,
            <C key="b">(e: ValidationErrorEvent) =&gt; void</C>,
            "Fires when a written value fails its cell's validation rule — including warn-mode failures, which still commit.",
          ],
          [
            <C key="a">onSelectionChange?</C>,
            <C key="b">(range: CellRange) =&gt; void</C>,
            "Fires whenever the selected range changes.",
          ],
          [
            <C key="a">fillSingleNumber?</C>,
            <C key="b">{'"increment" | "copy"'}</C>,
            "How autofill from a single numeric cell behaves: increment (default) adds 1 per step, copy repeats the value like Excel/Sheets. Filling from 2+ numeric cells always continues their arithmetic series.",
          ],
          [
            <C key="a">pasteHeader?</C>,
            <C key="b">{'"off" | "skip" | "auto"'}</C>,
            'First-row handling when pasting external data. "skip" always drops it; "auto" drops it when it names columns (ColumnDef.header / key) and writes each pasted column into the column it names. Default "off".',
          ],
          [
            <C key="a">freezeRows?</C>,
            <C key="b">number</C>,
            "Number of leading rows kept in place while scrolling. Default 0. Overrides a runtime setFrozen() whenever it changes.",
          ],
          [
            <C key="a">freezeCols?</C>,
            <C key="b">number</C>,
            "Number of leading columns kept in place while scrolling. Default 0.",
          ],
          [
            <C key="a">onStructureChange?</C>,
            <C key="b">(e: StructureChangeEvent) =&gt; void</C>,
            "Fires after insertRows / deleteRows / insertCols / deleteCols with the new dimensions. The grid shifts its data, rules, warnings and row heights itself, but rows / cols (and columns) are still props: update them to match.",
          ],
          [
            <C key="a">ariaLabel?</C>,
            <C key="b">string</C>,
            'Accessible name of the grid for screen readers. Default "スプレッドシート".',
          ],
          [
            <C key="a">onColumnResize?</C>,
            <C key="b">{"(e: { col: number; width: number }) => void"}</C>,
            "Fires once when a drag-resize of a column ends, if the width changed.",
          ],
          [
            <C key="a">onRowResize?</C>,
            <C key="b">{"(e: { row: number; height: number }) => void"}</C>,
            "Fires once when a drag-resize of a row ends, if the height changed.",
          ],
          [
            <C key="a">onContextMenu?</C>,
            <C key="b">
              {
                "(e: { address: CellAddress | null; clientX: number; clientY: number; pointerType: string }) => void"
              }
            </C>,
            "Fires on right-click or a touch long-press released without dragging, so you can show your own menu. Suppresses the native menu when provided.",
          ],
        ]}
      />

      <h2 style={styles.h2}>Imperative API (SpreadsheetHandle)</h2>
      <p style={styles.p}>
        Obtained via <C>ref</C>. Every value-mutating method funnels through the same validation
        pipeline as user edits — an imperative <C>setValue</C> on a cell with a <C>reject</C>-mode
        rule can fail exactly like a rejected keystroke would.
      </p>
      <p style={styles.p}>
        Methods taking a row or column index (<C>getColumnWidth</C>, <C>setRowHidden</C>, …) throw{" "}
        <C>RangeError</C> for non-integer or out-of-bounds indices, like <C>getValue</C>.
      </p>
      <Table
        head={["Method", "Description"]}
        rows={[
          [
            <C key="a">getValue(row, col): CellValue</C>,
            "Reads a single cell. Throws RangeError if out of bounds.",
          ],
          [
            <C key="a">setValue(row, col, value): boolean</C>,
            "Writes a single cell. Returns false only if a reject-mode rule blocked the write. Throws RangeError if out of bounds.",
          ],
          [
            <C key="a">
              {"trySetValue(row, col, value): { ok: true } | { ok: false; message: string }"}
            </C>,
            "Like setValue, but returns the validation message when a reject-mode rule blocked the write.",
          ],
          [
            <C key="a">getRangeValues(range): CellValue[][]</C>,
            "Reads a rectangular range as a 2D array.",
          ],
          [
            <C key="a">setRangeValues(range, values)</C>,
            "Writes a rectangular range; returns { applied, rejected, rejections } (rejections adds the validation message per rejected cell). Out-of-bounds addresses throw RangeError before anything is written — no partial commit.",
          ],
          [
            <C key="a">getData(): CellValue[][]</C>,
            "Snapshot of the entire sheet, always rows × cols.",
          ],
          [
            <C key="a">getRecords(options?)</C>,
            'The sheet as objects keyed by ColumnDef.key (else header, else the column index). Empty cells (null and "") become emptyValue (null by default); skipEmptyRows: true | "trailing" drops blank rows.',
          ],
          [
            <C key="a">toText(options?)</C>,
            'The sheet as TSV (default) or RFC 4180 CSV ({ format: "csv" }), optionally with a header row ({ header: true }).',
          ],
          [
            <C key="a">setData(data, options?)</C>,
            'Replaces the entire sheet. Without options data must be exactly rows × cols (throws RangeError otherwise). { resize: "rows" } adapts the row count, { resize: true } rows and columns; the new size is reported via onStructureChange (type "setData"), so update rows / cols to match. A programmatic reset, not a user edit: does not fire onChange, ignores reject rules, clears undo/redo history, and re-evaluates warnings.',
          ],
          [
            <C key="a">setValidation(range, rule | null)</C>,
            "Sets (or clears, with null) the validation rule for every cell in range. Overlapping cells: the most recent call wins.",
          ],
          [<C key="a">getValidation(row, col)</C>, "Reads the active rule for a cell."],
          [
            <C key="a">getInvalidCells()</C>,
            "Cells currently flagged invalid ({ address, message }, row-major), warn and reject mode alike.",
          ],
          [<C key="a">hasErrors()</C>, "Whether any cell is flagged invalid."],
          [
            <C key="a">validate()</C>,
            "Re-evaluates every cell that has a rule (including custom rules that read other cells and blank required cells), refreshes the markers and returns the invalid cells. Call before submitting.",
          ],
          [
            <C key="a">goToNextError(direction = 1)</C>,
            "Selects and scrolls to the next (-1: previous) invalid cell after the active cell, wrapping around. Returns null when nothing is invalid.",
          ],
          [<C key="a">getSelection(): CellRange</C>, "Reads the current selection."],
          [<C key="a">setSelection(range)</C>, "Sets the current selection."],
          [
            <C key="a2">scrollToCell(row, col)</C>,
            "Scrolls the minimum amount to bring the cell fully into view.",
          ],
          [
            <C key="a">insertRows / deleteRows (at, count = 1)</C>,
            "Inserts count blank rows before at (at === rows appends) / deletes count rows from at. Shifts data, validation rules, warnings and row heights, clears undo history, drops any open edit uncommitted, and fires onStructureChange. Throws RangeError for non-integer or out-of-bounds arguments, and when deleting every row. Ignored while an IME composition is active.",
          ],
          [<C key="a">insertCols / deleteCols (at, count = 1)</C>, "Same as above for columns."],
          [
            <C key="a">setFrozen(rows, cols) / getFrozen()</C>,
            "Pins the first rows rows / cols columns while scrolling. The freezeRows / freezeCols props overwrite it when they change.",
          ],
          [
            <C key="a">setColumnHidden / isColumnHidden</C>,
            "Hides (zero width) or shows a column; its data, validation and width are kept.",
          ],
          [
            <C key="a">setRowHidden / isRowHidden</C>,
            "Hides (zero height) or shows a row. Hidden rows and columns are skipped by keyboard navigation.",
          ],
          [
            <C key="a">getColumnWidth / setColumnWidth</C>,
            "Reads/sets a column's width in pixels. setColumnWidth pins the column like a manual drag-resize.",
          ],
          [
            <C key="a">getRowHeight / setRowHeight</C>,
            "Reads/sets a row's height in pixels. setRowHeight pins the row against automatic wrap-height growth.",
          ],
          [
            <C key="a">getColumnOverflow / setColumnOverflow</C>,
            "Reads/sets a column's text overflow behavior at runtime.",
          ],
        ]}
      />

      <h2 style={styles.h2}>Types</h2>

      <h3 style={styles.h3}>CellValue</h3>
      <Pre>{`type CellValue = string | number | boolean | null; // null = empty cell`}</Pre>

      <h3 style={styles.h3}>CellAddress / CellRange</h3>
      <Pre>{`type CellAddress = { row: number; col: number }; // 0-based
type CellRange = { start: CellAddress; end: CellAddress }; // inclusive`}</Pre>

      <h3 style={styles.h3}>ColumnDef</h3>
      <Pre>{`type ColumnDef = {
  width?: number;              // pixels; default 100
  key?: string;                // field name in getRecords(); also matches a pasted header row
  header?: string;             // shown instead of the A/B/C… label; ellipsized if it overflows
  overflow?: "ellipsis" | "wrap"; // default "ellipsis"
  hidden?: boolean;            // start hidden (zero width); toggle later with setColumnHidden
  align?: "left" | "center" | "right"; // default: numbers right, everything else left
  format?: (value: CellValue) => string; // display-only; editor text, copy/paste and getData keep the raw value
  type?: "string" | "number" | "auto"; // "string" never converts text to numbers (IDs, codes, phone/postal keep "007", "1.0")
  normalize?: (raw: string) => string; // cleans typed/pasted text first, e.g. normalizers.trimNfkc (full-width -> half-width)
};`}</Pre>
      <p style={styles.p}>
        <C>columns</C> is indexed by column position — <C>columns[2]</C> configures column C
        regardless of its <C>header</C> text. Omit an index (or pass <C>{"{}"}</C>) to use the
        defaults for that column.
      </p>

      <h3 style={styles.h3}>TextOverflowMode</h3>
      <Pre>{`type TextOverflowMode = "ellipsis" | "wrap";`}</Pre>
      <p style={styles.p}>
        <strong>ellipsis</strong> (default): text wider than the column is truncated with "…". While
        editing, the edit box grows horizontally to show the full value (overlapping later columns),
        independent of the column's own width.
      </p>
      <p style={styles.p}>
        <strong>wrap</strong>: text wraps within the column's width across multiple lines. Wrapping
        is <strong>character-based</strong>, not word-based — deliberate, so CJK text (no spaces to
        break on) wraps correctly, at the cost of breaking mid-word for Latin text. A row still in
        "auto" height (never explicitly resized — see <C>setRowHeight</C>) grows automatically to
        fit the tallest wrapped cell in it, both for the committed display and the edit box while
        editing that cell.
      </p>

      <h3 style={styles.h3}>ValidationRule</h3>
      <p style={styles.p}>
        A discriminated union on <C>type</C>. Every variant accepts an optional{" "}
        <C>mode?: "reject" | "warn"</C> (default <C>"warn"</C>):
      </p>
      <ul style={styles.p}>
        <li>
          <strong>"reject"</strong>: an invalid value is not written; the cell keeps its previous
          value.
        </li>
        <li>
          <strong>"warn"</strong>: an invalid value is written, and the cell shows a small red
          warning indicator. Hovering the cell, or selecting it (when not being edited), shows the
          validation message in a tooltip.
        </li>
      </ul>
      <Pre>{`type ListValidationRule = {
  type: "list";
  values: string[] | ((ctx: CellAddress) => string[]);
  strict?: boolean; // when true, only listed values are valid; also enables dropdown-only entry
  mode?: "reject" | "warn";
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
  maxLength?: number; // counted in lengthUnit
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
// Calendar-date validation only — plain 'YYYY-MM-DD' strings.
// Typed or pasted text in other notations (2024/1/5, 20240105, 2024年1月5日, R6.1.5, Excel serial 45296) is converted to 'YYYY-MM-DD' automatically.
// No Date object, no timezone conversion, no ISO datetime.

type CustomValidationRule = {
  type: "custom";
  validate: (value: CellValue, address: CellAddress, ctx: ValidationContext) => true | string; // return an error message to fail; ctx.getValue(row, col) reads other cells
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
// rule. Both halves of a duplicate pair are flagged; fixing either clears both.
// Every rule also accepts required?: boolean (blank cells become invalid).

type CheckboxValidationRule = {
  type: "checkbox";
  mode?: "reject" | "warn";
};
// A boolean cell rendered as a checkbox: click it (or press Space/Enter/F2 on the
// active cell) to toggle instead of opening the text editor.`}</Pre>
      <p style={styles.p}>
        A <C>list</C> rule makes its cells dropdown-enabled: entering edit mode opens a popup of the
        options, filtered live by whatever's been typed (case-insensitive substring match) — the
        popup hides itself entirely if nothing matches. With <C>strict: true</C>, free text that
        doesn't match an option is invalid per <C>mode</C> above; without <C>strict</C>, any text is
        accepted and the list is offered purely as a typing aid.
      </p>

      <h3 style={styles.h3}>CellChangeEvent</h3>
      <Pre>{`type CellChangeEvent = {
  address: CellAddress;
  oldValue: CellValue;
  newValue: CellValue;
  source: "edit" | "dropdown" | "fill" | "api" | "paste" | "undo" | "redo";
};`}</Pre>

      <h3 style={styles.h3}>StructureChangeEvent</h3>
      <Pre>{`type StructureChangeEvent = {
  type: "insertRows" | "deleteRows" | "insertCols" | "deleteCols" | "setData"; // "setData": at/count are 0
  at: number;    // index of the first inserted / deleted row or column
  count: number;
  rows: number;  // dimensions after the change
  cols: number;
};`}</Pre>

      <h3 style={styles.h3}>ValidationErrorEvent</h3>
      <Pre>{`type ValidationErrorEvent = {
  address: CellAddress;
  value: CellValue;
  rule: ValidationRule;
  message: string;
  source: CellChangeEvent["source"];
};`}</Pre>

      <h2 style={styles.h2}>Interaction reference</h2>
      <Table
        head={["Action", "Behavior"]}
        rows={[
          ["Click a cell", "Selects it."],
          ["Click + drag", "Selects a rectangular range."],
          ["Shift + click / Shift + Arrow", "Extends the selection."],
          ["Click a column header", "Selects the entire column."],
          ["Click a row header", "Selects the entire row."],
          ["Drag across column/row headers", "Extends a multi-column/row selection."],
          [
            "Drag a column/row header's edge",
            "Resizes that column/row (pins it against wrap-mode auto-height, for rows).",
          ],
          [
            "Double-click a cell / Enter / F2",
            "Opens the cell for editing with its existing value pre-filled.",
          ],
          [
            "Type directly on a selected cell",
            "Opens the cell for editing, replacing its value — IME composition (Japanese, Chinese, Korean input, etc.) is fully supported, including mid-composition edge cases like the box losing focus.",
          ],
          [
            "Enter / Tab (editing)",
            "Commits and moves to the next row/column (Shift reverses direction).",
          ],
          ["Escape (editing)", "Discards the edit."],
          ["F8 / Shift + F8 (not editing)", "Jumps to the next / previous invalid cell."],
          ["Delete / Backspace (not editing)", "Clears every cell in the current selection."],
          [
            "Home / End",
            "Jumps to the first / last visible column of the row (Ctrl/Cmd + Home / End: first / last visible cell of the sheet). Hidden rows and columns are skipped. Shift extends the selection.",
          ],
          [
            "Cmd/Ctrl + Arrow",
            "Jumps to the edge of the current data block, like Excel/Sheets. Shift extends the selection.",
          ],
          ["PageUp / PageDown", "Moves the selection one viewport up / down."],
          ["Cmd/Ctrl + A / X", "Selects all / cuts the selection."],
          ["Cmd/Ctrl + Z, Cmd/Ctrl + Shift + Z or Y", "Undo / redo."],
          [
            "Click, or Space / Enter / F2 on a checkbox cell",
            "Toggles the checkbox instead of opening the editor.",
          ],
          [
            "Cmd/Ctrl + C",
            "Copies the selection (also mirrors to the OS clipboard as TSV, best-effort).",
          ],
          [
            "Cmd/Ctrl + V",
            "Pastes into the selection. Prefers an HTML <table> clipboard flavor (what copying from the actual Google Sheets web page produces) over plain text; plain text falls back to comma/tab-delimited parsing.",
          ],
          [
            "Drag the small handle at the selection's bottom-right corner",
            "Autofill: a single numeric cell increments by 1 per step (or repeats, with fillSingleNumber=\"copy\"); any other selection tiles its pattern into the dragged-over cells. This library's own simple rule, not a reimplementation of Excel/Sheets' pattern-detection autofill.",
          ],
        ]}
      />

      <h2 style={styles.h2}>What this library intentionally does not do</h2>
      <ul style={styles.p}>
        <li>
          <strong>No formulas or calculations.</strong> Cells hold literal values only.
        </li>
        <li>
          <strong>No persistence.</strong> No file I/O, no network calls, no localStorage. Get the
          data out with <C>getData()</C>/<C>getRangeValues()</C> and store it however you like; put
          it back in with <C>initialData</C> or <C>setData()</C>.
        </li>
        <li>
          <strong>No autofill pattern detection.</strong> See the autofill row above.
        </li>
      </ul>
    </div>
  );
}

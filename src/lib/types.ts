export type CellValue = string | number | boolean | null;

export type CellAddress = {
  row: number;
  col: number;
};

/** Inclusive, normalized range: start <= end on both axes. */
export type CellRange = {
  start: CellAddress;
  end: CellAddress;
};

export type ValidationMode = "reject" | "warn";

/** Read access to the sheet handed to `custom` validators, so a rule can look at other cells. */
export type ValidationContext = {
  getValue: (row: number, col: number) => CellValue;
};

/** A cell whose current value fails its validation rule. */
export type InvalidCell = {
  address: CellAddress;
  message: string;
};

/** Options shared by every validation rule. */
export type ValidationRuleBase = {
  mode?: ValidationMode;
  /** When true, a blank cell (null, "" or whitespace-only text) is invalid instead of always passing. */
  required?: boolean;
};

export type ListValidationRule = ValidationRuleBase & {
  type: "list";
  values: string[] | ((ctx: CellAddress) => string[]);
  /** When true, only values from the list may be entered (no free text). */
  strict?: boolean;
  mode?: ValidationMode;
  /**
   * When true, the dropdown allows selecting more than one option. The
   * cell value is stored as a comma-separated string of the selected
   * options (e.g. "Apple, Banana").
   */
  multiple?: boolean;
  /**
   * Separator between selected options when `multiple` is true. Defaults to
   * ",". Options must not contain the separator, so pick another character
   * (e.g. ";") if your options contain commas.
   */
  separator?: string;
};

/**
 * A cell whose value is a boolean, rendered as a checkbox and toggled by
 * clicking it (or Space/Enter while it's the active cell) instead of
 * opening the text editor.
 */
export type CheckboxValidationRule = ValidationRuleBase & {
  type: "checkbox";
  mode?: ValidationMode;
};

export type NumberValidationRule = ValidationRuleBase & {
  type: "number";
  min?: number;
  max?: number;
  integer?: boolean;
  mode?: ValidationMode;
};

export type TextValidationRule = ValidationRuleBase & {
  type: "text";
  /** Maximum length, measured in `lengthUnit`. */
  maxLength?: number;
  /**
   * How `maxLength` counts: "codepoint" (default; 𠮷 and most emoji = 1),
   * "grapheme" (user-perceived characters, e.g. 👨‍👩‍👧 = 1), "utf16" (JS
   * `.length`; astral characters = 2) or "utf8" (bytes).
   */
  lengthUnit?: "utf16" | "codepoint" | "grapheme" | "utf8";
  /**
   * Rejects characters a legacy target cannot store. "cp932" accepts
   * everything Windows-31J can encode (incl. NEC/IBM extensions such as 髙);
   * "shift_jis" additionally rejects those vendor extensions. Half-width
   * kana pass both; use `pattern` to forbid them.
   */
  charset?: "cp932" | "shift_jis";
  pattern?: RegExp;
  mode?: ValidationMode;
};

/**
 * Dates are plain 'YYYY-MM-DD' strings — calendar-date validation only.
 * No Date object, no timezone conversion, no ISO datetime.
 */
export type DateValidationRule = ValidationRuleBase & {
  type: "date";
  min?: string;
  max?: string;
  mode?: ValidationMode;
};

export type CustomValidationRule = ValidationRuleBase & {
  type: "custom";
  /**
   * Return `true` when valid, otherwise the error message. `ctx` lets the
   * rule read other cells; it is not re-run when those cells change (call
   * the handle's `revalidate()` for that) — use `unique` for duplicate checks.
   */
  validate: (value: CellValue, address: CellAddress, ctx: ValidationContext) => true | string;
};

/**
 * Flags a value that also appears in another cell covered by the same rule
 * object (one setValidation call, or one entry of `validations`): a whole
 * column of ids, or — with `columns` — a composite key such as
 * (last name, birth date). Blank values never conflict. Both duplicates are
 * flagged, and the other one is re-evaluated when either is edited.
 */
export type UniqueValidationRule = ValidationRuleBase & {
  type: "unique";
  /**
   * Columns forming the key, as 0-based indexes. Rows match only when every
   * one of them is equal. Defaults to the cell's own column. A key with any
   * blank part never conflicts. Indexes follow column insert/delete.
   */
  columns?: number[];
  /** Compare case-insensitively. Surrounding whitespace is always ignored. */
  ignoreCase?: boolean;
  /** Error text; defaults to "Duplicate value". */
  message?: string;
};

export type ValidationRule =
  | ListValidationRule
  | NumberValidationRule
  | TextValidationRule
  | DateValidationRule
  | CustomValidationRule
  | UniqueValidationRule
  | CheckboxValidationRule;

export type ValidationResult = {
  ok: boolean;
  message?: string;
  mode: ValidationMode;
};

export type CellChangeSource = "edit" | "dropdown" | "fill" | "api" | "paste" | "undo" | "redo";

export type CellChangeEvent = {
  address: CellAddress;
  oldValue: CellValue;
  newValue: CellValue;
  source: CellChangeSource;
};

export type ValidationErrorEvent = {
  address: CellAddress;
  value: CellValue;
  rule: ValidationRule;
  message: string;
  source: CellChangeSource;
};

export type TextOverflowMode = "ellipsis" | "wrap";

export type ColumnDef = {
  width?: number;
  header?: string;
  /**
   * Field name of this column in `getRecords()` output (falls back to
   * `header`, then the column index). Also accepted as a column name when
   * matching a pasted header row.
   */
  key?: string;
  /** Overflow behavior for text wider than the column. Defaults to 'ellipsis'. */
  overflow?: TextOverflowMode;
  /** Start the column hidden (zero width). Toggle at runtime with `setColumnHidden`. */
  hidden?: boolean;
  /**
   * Horizontal text alignment. When unset, numbers are right-aligned and
   * everything else left-aligned.
   */
  align?: "left" | "center" | "right";
  /**
   * Display-only formatter (e.g. thousands separators, fixed decimals). The
   * stored value, the editor text and copy/paste still use the raw value.
   */
  format?: (value: CellValue) => string;
  /**
   * Fixes the stored type of the column's cells for typed/pasted text.
   * `"string"` never converts text to numbers, so IDs, codes and postal or
   * phone numbers keep leading zeros and notation ("007", "1.0"). `"number"`
   * parses like a `number` rule. Unset (or `"auto"`) infers per value. A
   * validation rule of type `checkbox` still wins over this.
   */
  type?: "string" | "number" | "auto";
  /**
   * Cleans raw text before it is coerced and validated; applied to edits and
   * to external (text) pastes, not to values copied inside the grid. Return
   * the cleaned string. See the ready-made `normalizers` and `composeNormalizers`.
   */
  normalize?: (raw: string) => string;
};

export function normalizeRange(range: CellRange): CellRange {
  const startRow = Math.min(range.start.row, range.end.row);
  const endRow = Math.max(range.start.row, range.end.row);
  const startCol = Math.min(range.start.col, range.end.col);
  const endCol = Math.max(range.start.col, range.end.col);
  return {
    start: { row: startRow, col: startCol },
    end: { row: endRow, col: endCol },
  };
}

export function rangeContains(range: CellRange, address: CellAddress): boolean {
  return (
    address.row >= range.start.row &&
    address.row <= range.end.row &&
    address.col >= range.start.col &&
    address.col <= range.end.col
  );
}

export function isSingleCell(range: CellRange): boolean {
  return range.start.row === range.end.row && range.start.col === range.end.col;
}

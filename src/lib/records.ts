import type { CellValue, ColumnDef } from "./types.ts";

export type RecordOptions = {
  /**
   * Drop rows whose cells are all empty (`null` or `""`): `true` drops them
   * everywhere, `"trailing"` only drops the blank rows at the end. Defaults
   * to `false` (every row is kept).
   */
  skipEmptyRows?: boolean | "trailing";
  /**
   * What an empty cell is reported as. `null` (default) and `""` are both
   * "empty" in a sheet, so this makes the output consistent instead of
   * mixing the two.
   */
  emptyValue?: null | "";
};

export type TextExportOptions = RecordOptions & {
  /** `"tsv"` (default) or RFC 4180 `"csv"` (CRLF line breaks). */
  format?: "tsv" | "csv";
  /** Prepend a header row (`ColumnDef.header`, else `key`, else the column letter). Defaults to false. */
  header?: boolean;
};

export function isEmptyValue(v: CellValue): boolean {
  return v === null || v === "";
}

/** Key of each column: `ColumnDef.key`, else its `header`, else its 0-based index as a string. */
export function columnKeys(columns: ColumnDef[] | undefined, cols: number): string[] {
  return Array.from({ length: cols }, (_, c) => {
    const def = columns?.[c];
    return def?.key ?? def?.header ?? String(c);
  });
}

/** Applies the row-skipping / empty-value options to a grid, returning new rows. */
export function normalizeRows(data: CellValue[][], opts: RecordOptions = {}): CellValue[][] {
  const { skipEmptyRows = false, emptyValue = null } = opts;
  let end = data.length;
  if (skipEmptyRows === "trailing") {
    while (end > 0 && data[end - 1].every(isEmptyValue)) end--;
  }
  const out: CellValue[][] = [];
  for (let r = 0; r < end; r++) {
    const row = data[r];
    if (skipEmptyRows === true && row.every(isEmptyValue)) continue;
    out.push(row.map((v) => (isEmptyValue(v) ? emptyValue : v)));
  }
  return out;
}

export function buildRecords(
  data: CellValue[][],
  keys: string[],
  opts: RecordOptions = {},
): Record<string, CellValue>[] {
  return normalizeRows(data, opts).map((row) => {
    const rec: Record<string, CellValue> = {};
    for (let c = 0; c < keys.length; c++) rec[keys[c]] = row[c] ?? null;
    return rec;
  });
}

function quoteField(v: CellValue, format: "tsv" | "csv"): string {
  const s = v === null ? "" : String(v);
  const re = format === "csv" ? /[",\r\n]/ : /[\t\r\n"]/;
  return re.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toDelimitedText(
  data: CellValue[][],
  headerRow: string[] | null,
  opts: TextExportOptions = {},
): string {
  const format = opts.format ?? "tsv";
  const sep = format === "csv" ? "," : "\t";
  const eol = format === "csv" ? "\r\n" : "\n";
  const rows: CellValue[][] = normalizeRows(data, { ...opts, emptyValue: opts.emptyValue ?? "" });
  if (headerRow) rows.unshift(headerRow);
  return rows.map((row) => row.map((v) => quoteField(v, format)).join(sep)).join(eol);
}

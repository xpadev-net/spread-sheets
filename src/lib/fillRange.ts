import type { DataModel } from "./DataModel.ts";
import type { CellAddress, CellRange, CellValue } from "./types.ts";

export type FillCell = { address: CellAddress; value: CellValue };

export type FillOptions = {
  /**
   * What a single numeric source cell does when filled: "increment" (the
   * library's historical default, +1 per step) or "copy" (repeat the value,
   * like Excel/Sheets). Multi-cell numeric sources always continue their
   * arithmetic series regardless of this setting.
   */
  singleNumber?: "increment" | "copy";
};

const isNum = (v: CellValue): v is number => typeof v === "number" && Number.isFinite(v);
// Rounds float noise (0.1 + 0.2) off fractional results. Exact safe-integer
// results are never rounded, so 13+ digit IDs survive a fill.
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;
/** Day number for a strict ISO "YYYY-MM-DD" string, else null. */
function parseDay(v: CellValue): number | null {
  if (typeof v !== "string") return null;
  const m = DATE_RE.exec(v);
  if (!m) return null;
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  const d = new Date(t);
  if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3])
    return null;
  return t / DAY_MS;
}
const formatDay = (day: number) => new Date(day * DAY_MS).toISOString().slice(0, 10);
const clean = (n: number) => (Number.isSafeInteger(n) ? n : Number(n.toPrecision(12)));
// Step equality tolerates the subtraction error of decimals (1.2-1.1 vs 1.3-1.2).
const sameStep = (a: number, b: number) =>
  Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));

/**
 * Pure function computing the values to write when dragging the fill handle
 * from `sourceRange` to cover the additional cells in `destRange` (which
 * does not overlap `sourceRange` — it's the newly-covered extension area,
 * and may lie below, above, right or left of the source).
 *
 * Each row/column "line" of the source along the fill axis is filled
 * independently:
 *   - two or more numbers forming an arithmetic series (1,2 -> 3,4)
 *     continue that series, in either direction
 *   - a single number is incremented by 1 per step or copied, per
 *     `options.singleNumber` (default "increment")
 *   - ISO dates ("2026-01-31") follow the same rules, stepping in days
 *   - anything else tiles the source values
 */
export function fillRange(
  sourceRange: CellRange,
  destRange: CellRange,
  dataModel: DataModel,
  options: FillOptions = {},
): FillCell[] {
  const singleNumber = options.singleNumber ?? "increment";
  const sourceValues = dataModel.getRangeValues(sourceRange);
  const vertical =
    destRange.start.col === sourceRange.start.col && destRange.end.col === sourceRange.end.col;
  const backward = vertical
    ? destRange.end.row < sourceRange.start.row
    : destRange.end.col < sourceRange.start.col;

  // Source values along the fill axis for the line containing `index` (a
  // column when filling vertically, a row when filling horizontally).
  const lineCache = new Map<number, (n: number) => CellValue>();
  function lineFor(index: number): (j: number) => CellValue {
    const cached = lineCache.get(index);
    if (cached) return cached;
    const line = vertical
      ? sourceValues.map((row) => row[index - sourceRange.start.col])
      : sourceValues[index - sourceRange.start.row];
    const n = line.length;
    let fn: (j: number) => CellValue;
    let step: number | null = null;
    if (line.every(isNum)) {
      if (n >= 2) {
        const d = (line[1] as number) - (line[0] as number);
        const arithmetic = line.every(
          (v, i) => i === 0 || sameStep((v as number) - (line[i - 1] as number), d),
        );
        if (arithmetic) step = d;
      } else if (singleNumber === "increment") {
        step = 1;
      }
    }
    const days = line.map(parseDay);
    if (days.every((d) => d !== null)) {
      const d = days as number[];
      let dayStep: number | null = null;
      if (n >= 2) {
        const diff = d[1] - d[0];
        if (d.every((v, i) => i === 0 || v - d[i - 1] === diff)) dayStep = diff;
      } else if (singleNumber === "increment") {
        dayStep = 1;
      }
      if (dayStep !== null) {
        const s = dayStep;
        fn = backward ? (j) => formatDay(d[0] - j * s) : (j) => formatDay(d[n - 1] + j * s);
        lineCache.set(index, fn);
        return fn;
      }
    }
    if (step !== null) {
      const s = step;
      fn = backward
        ? (j) => clean((line[0] as number) - j * s)
        : (j) => clean((line[n - 1] as number) + j * s);
    } else {
      // j = distance from the source edge (1 = adjacent cell).
      fn = backward ? (j) => line[(((n - j) % n) + n) % n] : (j) => line[(j - 1) % n];
    }
    lineCache.set(index, fn);
    return fn;
  }

  const out: FillCell[] = [];
  for (let r = destRange.start.row; r <= destRange.end.row; r++) {
    for (let c = destRange.start.col; c <= destRange.end.col; c++) {
      const j = vertical
        ? backward
          ? sourceRange.start.row - r
          : r - sourceRange.end.row
        : backward
          ? sourceRange.start.col - c
          : c - sourceRange.end.col;
      const value = lineFor(vertical ? c : r)(j);
      out.push({ address: { row: r, col: c }, value });
    }
  }
  return out;
}

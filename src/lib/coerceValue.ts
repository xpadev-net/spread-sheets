import { parseDateToIso } from "./normalize.ts";
import type { CellValue, ColumnDef, ValidationRule } from "./types.ts";

const NUMBER_LITERAL = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
const PLAIN_NUMBER = /^-?\d+(\.\d+)?$/;

/**
 * Best-effort coercion of user-typed or pasted text into a CellValue.
 * Empty becomes null. With a validation rule the target type decides:
 * number -> Number (tolerant of "1e3", "1,000", ".5", "+5"), checkbox ->
 * boolean, date -> ISO "YYYY-MM-DD" when recognisable, text/list/custom ->
 * string untouched. A column `type: "string"` skips all conversion and a
 * column `normalize` hook cleans the text first. Without a rule only
 * unambiguous numbers are converted: leading-zero strings ("007") and
 * integers beyond the safe range stay strings so no data is lost.
 */
export function coerceValue(
  rawInput: string,
  rule?: ValidationRule | null,
  column?: Pick<ColumnDef, "type" | "normalize"> | null,
): CellValue {
  // The column's normalizer runs first, so every rule/type sees cleaned text.
  const raw = column?.normalize ? column.normalize(rawInput) : rawInput;
  if (raw === "") return null;
  // Full-width digits/signs ("１２３", "－５") count as numbers for number parsing.
  const trimmed = raw
    .normalize("NFKC")
    .replace(/\u2212/g, "-")
    .trim();

  // A column fixed to "string" never converts text, except into checkbox booleans.
  if (column?.type === "string" && rule?.type !== "checkbox") return raw;
  const effective = column?.type === "number" && !rule ? ({ type: "number" } as const) : rule;

  switch (effective?.type) {
    case "text":
    case "list":
    case "custom":
      return raw;
    case "date":
      // Typical notations (2024/1/5, R6.1.5, Excel serials) become ISO; unknown text stays as typed.
      return parseDateToIso(raw) ?? raw;
    case "checkbox": {
      const lower = trimmed.toLowerCase();
      if (lower === "true") return true;
      if (lower === "false") return false;
      return raw;
    }
    case "number": {
      if (trimmed === "") return raw;
      const text = /^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(trimmed)
        ? trimmed.replace(/,/g, "")
        : trimmed;
      // Number() also accepts "0x10", "0b11", "Infinity"; only decimal literals count.
      if (!NUMBER_LITERAL.test(text)) return raw;
      const num = Number(text);
      return Number.isFinite(num) ? num : raw;
    }
  }

  if (PLAIN_NUMBER.test(trimmed)) {
    const intPart = trimmed.replace(/^-/, "").split(".")[0];
    if (intPart.length > 1 && intPart.startsWith("0")) return raw;
    const num = Number(trimmed);
    if (!Number.isFinite(num)) return raw;
    if (Number.isInteger(num) && !Number.isSafeInteger(num)) return raw;
    // Fractional values must survive a round trip (e.g. "0.10" is fine, 16+ digit ones are not).
    if (trimmed.includes(".") && trimmed.replace(/\D/g, "").length > 15) return raw;
    return num;
  }
  return raw;
}

/**
 * Text shown in the editor when an existing cell is opened for editing.
 */
export function editorTextFor(value: CellValue): string {
  return value === null || value === undefined ? "" : String(value);
}

/**
 * Value to commit after editing an existing cell. If the text is exactly what
 * the editor opened with, the cell is untouched: re-coercing would silently
 * change its type (`true` -> "true", "123" -> 123, 1e21 -> "1e+21").
 */
export function coerceExistingEdit(
  original: CellValue,
  raw: string,
  coerce: (raw: string) => CellValue,
): CellValue {
  return raw === editorTextFor(original) ? original : coerce(raw);
}

import type { CellValue, ValidationRule } from "./types.ts";

const PLAIN_NUMBER = /^-?\d+(\.\d+)?$/;

/**
 * Best-effort coercion of user-typed or pasted text into a CellValue.
 * Empty becomes null. With a validation rule the target type decides:
 * number -> Number (tolerant of "1e3", "1,000", ".5", "+5"), checkbox ->
 * boolean, text/date/list/custom -> string untouched. Without a rule only
 * unambiguous numbers are converted: leading-zero strings ("007") and
 * integers beyond the safe range stay strings so no data is lost.
 */
export function coerceValue(raw: string, rule?: ValidationRule | null): CellValue {
  if (raw === "") return null;
  const trimmed = raw.trim();

  switch (rule?.type) {
    case "text":
    case "date":
    case "list":
    case "custom":
      return raw;
    case "checkbox": {
      const lower = trimmed.toLowerCase();
      if (lower === "true") return true;
      if (lower === "false") return false;
      return raw;
    }
    case "number": {
      if (trimmed === "") return raw;
      const num = Number(
        /^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(trimmed) ? trimmed.replace(/,/g, "") : trimmed,
      );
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

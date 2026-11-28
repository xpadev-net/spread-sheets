import type {
  CellAddress,
  CellRange,
  CellValue,
  ValidationRule,
  ValidationResult,
} from "./types.ts";

interface Entry {
  r0: number;
  c0: number;
  r1: number;
  c1: number;
  rule: ValidationRule;
}

const NUMBER_LITERAL = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;

function isRealIsoDate(str: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  dt.setUTCFullYear(y);
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

/**
 * Validation rules per cell. Overlap semantics: at most one active rule per
 * cell — the most recent setValidation() call covering a cell wins.
 *
 * Rules are stored as rectangles rather than expanded per cell, so applying
 * a rule to a whole column of a huge sheet costs O(existing rules) instead
 * of O(cells). Entries are kept non-overlapping: a new call carves its range
 * out of existing entries, so a lookup is a simple containment scan.
 */
export class ValidationStore {
  #entries: Entry[] = [];

  setValidation(range: CellRange, rule: ValidationRule | null): void {
    const r0 = Math.min(range.start.row, range.end.row);
    const r1 = Math.max(range.start.row, range.end.row);
    const c0 = Math.min(range.start.col, range.end.col);
    const c1 = Math.max(range.start.col, range.end.col);

    const next: Entry[] = [];
    for (const e of this.#entries) {
      if (e.r1 < r0 || e.r0 > r1 || e.c1 < c0 || e.c0 > c1) {
        next.push(e);
        continue;
      }
      // Keep the parts of `e` outside the new range (up to four rectangles).
      if (e.r0 < r0) next.push({ ...e, r1: r0 - 1 });
      if (e.r1 > r1) next.push({ ...e, r0: r1 + 1 });
      const midR0 = Math.max(e.r0, r0);
      const midR1 = Math.min(e.r1, r1);
      if (e.c0 < c0) next.push({ ...e, r0: midR0, r1: midR1, c1: c0 - 1 });
      if (e.c1 > c1) next.push({ ...e, r0: midR0, r1: midR1, c0: c1 + 1 });
    }
    if (rule) next.push({ r0, c0, r1, c1, rule });
    this.#entries = next;
  }

  clear(): void {
    this.#entries = [];
  }

  getValidation(row: number, col: number): ValidationRule | null {
    for (const e of this.#entries) {
      if (row >= e.r0 && row <= e.r1 && col >= e.c0 && col <= e.c1) return e.rule;
    }
    return null;
  }

  getListOptions(address: CellAddress, rule: ValidationRule): string[] | null {
    if (rule.type !== "list") return null;
    return typeof rule.values === "function" ? rule.values(address) : rule.values;
  }

  evaluate(address: CellAddress, value: CellValue): ValidationResult {
    const rule = this.getValidation(address.row, address.col);
    if (!rule) return { ok: true, mode: "warn" };
    const mode = rule.mode ?? "warn";

    if (value === null) return { ok: true, mode };

    switch (rule.type) {
      case "list": {
        if (!rule.strict) return { ok: true, mode };
        const options = this.getListOptions(address, rule) ?? [];
        if (rule.multiple) {
          const parts = typeof value === "string" ? value.split(rule.separator ?? ",").map((p) => p.trim()).filter((p) => p !== "") : [];
          const ok = parts.every((p) => options.includes(p));
          return ok
            ? { ok: true, mode }
            : { ok: false, mode, message: `Value must be a comma-separated list of: ${options.join(", ")}` };
        }
        const ok = typeof value === "string" && options.includes(value);
        return ok
          ? { ok: true, mode }
          : { ok: false, mode, message: `Value must be one of: ${options.join(", ")}` };
      }
      case "checkbox": {
        return typeof value === "boolean"
          ? { ok: true, mode }
          : { ok: false, mode, message: "Value must be true or false" };
      }
      case "number": {
        const num =
          typeof value === "number"
            ? value
            : typeof value === "string" && NUMBER_LITERAL.test(value.trim())
              ? Number(value)
              : NaN;
        if (!Number.isFinite(num)) {
          return { ok: false, mode, message: "Value must be a number" };
        }
        if (rule.integer && !Number.isInteger(num)) {
          return { ok: false, mode, message: "Value must be an integer" };
        }
        if (rule.min !== undefined && num < rule.min) {
          return { ok: false, mode, message: `Value must be >= ${rule.min}` };
        }
        if (rule.max !== undefined && num > rule.max) {
          return { ok: false, mode, message: `Value must be <= ${rule.max}` };
        }
        return { ok: true, mode };
      }
      case "text": {
        const str = String(value);
        if (rule.maxLength !== undefined && str.length > rule.maxLength) {
          return { ok: false, mode, message: `Value must be at most ${rule.maxLength} characters` };
        }
        if (rule.pattern && !new RegExp(rule.pattern.source, rule.pattern.flags.replace(/[gy]/g, "")).test(str)) {
          return { ok: false, mode, message: "Value does not match the required pattern" };
        }
        return { ok: true, mode };
      }
      case "date": {
        const str = String(value);
        if (!isRealIsoDate(str)) {
          return { ok: false, mode, message: "Value must be a date in YYYY-MM-DD format" };
        }
        if (rule.min !== undefined && str < rule.min) {
          return { ok: false, mode, message: `Date must be on or after ${rule.min}` };
        }
        if (rule.max !== undefined && str > rule.max) {
          return { ok: false, mode, message: `Date must be on or before ${rule.max}` };
        }
        return { ok: true, mode };
      }
      case "custom": {
        const result = rule.validate(value, address);
        return result === true
          ? { ok: true, mode }
          : { ok: false, mode, message: result };
      }
    }
  }
}

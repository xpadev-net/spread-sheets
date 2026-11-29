import type {
  CellAddress,
  CellRange,
  CellValue,
  ValidationRule,
  ValidationResult,
} from "./types.ts";
import {
  findUnencodable,
  measureLength,
  validationMessagesEn,
  type ValidationMessages,
} from "./messages.ts";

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

/** Entries spanning fewer rows than this are indexed per row; taller ones (e.g. whole columns) are kept in a short list. */
const TALL_ROWS = 64;
/** A query range taller than this scans every entry instead of walking per-row buckets. */
const MAX_BUCKET_WALK = 4096;

/**
 * Validation rules per cell. Overlap semantics: at most one active rule per
 * cell — the most recent setValidation() call covering a cell wins.
 *
 * Rules are stored as non-overlapping rectangles rather than expanded per
 * cell, so applying a rule to a whole column of a huge sheet costs O(1)
 * instead of O(cells). A new call carves its range out of the entries it
 * intersects. Short entries are bucketed by row so point lookups and range
 * updates only touch nearby entries (thousands of single-cell rules stay
 * cheap); tall entries live in a small separate set.
 */
export class ValidationStore {
  #all = new Set<Entry>();
  #byRow = new Map<number, Set<Entry>>();
  #tall = new Set<Entry>();
  #msg: ValidationMessages = validationMessagesEn;

  /** Overrides built-in messages; omitted entries keep the English default. */
  setMessages(messages?: Partial<ValidationMessages>): void {
    this.#msg = { ...validationMessagesEn, ...messages };
  }

  #add(e: Entry): void {
    this.#all.add(e);
    if (e.r1 - e.r0 >= TALL_ROWS) {
      this.#tall.add(e);
      return;
    }
    for (let r = e.r0; r <= e.r1; r++) {
      let bucket = this.#byRow.get(r);
      if (!bucket) this.#byRow.set(r, (bucket = new Set()));
      bucket.add(e);
    }
  }

  #remove(e: Entry): void {
    this.#all.delete(e);
    if (e.r1 - e.r0 >= TALL_ROWS) {
      this.#tall.delete(e);
      return;
    }
    for (let r = e.r0; r <= e.r1; r++) {
      const bucket = this.#byRow.get(r);
      bucket?.delete(e);
      if (bucket && bucket.size === 0) this.#byRow.delete(r);
    }
  }

  #intersecting(r0: number, r1: number, c0: number, c1: number): Entry[] {
    const found = new Set<Entry>();
    const consider = (e: Entry) => {
      if (e.r1 >= r0 && e.r0 <= r1 && e.c1 >= c0 && e.c0 <= c1) found.add(e);
    };
    for (const e of this.#tall) consider(e);
    if (r1 - r0 > MAX_BUCKET_WALK) {
      for (const e of this.#all) consider(e);
    } else {
      for (let r = r0; r <= r1; r++) {
        const bucket = this.#byRow.get(r);
        if (bucket) for (const e of bucket) consider(e);
      }
    }
    return [...found];
  }

  setValidation(range: CellRange, rule: ValidationRule | null): void {
    const r0 = Math.min(range.start.row, range.end.row);
    const r1 = Math.max(range.start.row, range.end.row);
    const c0 = Math.min(range.start.col, range.end.col);
    const c1 = Math.max(range.start.col, range.end.col);

    for (const e of this.#intersecting(r0, r1, c0, c1)) {
      this.#remove(e);
      // Keep the parts of `e` outside the new range (up to four rectangles).
      if (e.r0 < r0) this.#add({ ...e, r1: r0 - 1 });
      if (e.r1 > r1) this.#add({ ...e, r0: r1 + 1 });
      const midR0 = Math.max(e.r0, r0);
      const midR1 = Math.min(e.r1, r1);
      if (e.c0 < c0) this.#add({ ...e, r0: midR0, r1: midR1, c1: c0 - 1 });
      if (e.c1 > c1) this.#add({ ...e, r0: midR0, r1: midR1, c0: c1 + 1 });
    }
    if (rule) this.#add({ r0, c0, r1, c1, rule });
  }

  /**
   * Keeps rules attached to their cells across a row/column insert
   * (`delta > 0`, before `at`; a rule spanning `at` grows) or delete
   * (`delta < 0`; the deleted span is cut out and emptied rules vanish).
   */
  shiftAxis(axis: "row" | "col", at: number, delta: number): void {
    const entries = [...this.#all];
    this.clear();
    const count = Math.abs(delta);
    for (const e of entries) {
      let lo = axis === "row" ? e.r0 : e.c0;
      let hi = axis === "row" ? e.r1 : e.c1;
      if (delta > 0) {
        if (lo >= at) lo += count;
        if (hi >= at) hi += count;
      } else {
        const end = at + count; // exclusive
        const mapLo = lo < at ? lo : lo >= end ? lo - count : at;
        const mapHi = hi < at ? hi : hi >= end ? hi - count : at - 1;
        lo = mapLo;
        hi = mapHi;
        if (hi < lo) continue;
      }
      this.#add(axis === "row" ? { ...e, r0: lo, r1: hi } : { ...e, c0: lo, c1: hi });
    }
  }

  clear(): void {
    this.#all.clear();
    this.#byRow.clear();
    this.#tall.clear();
  }

  getValidation(row: number, col: number): ValidationRule | null {
    const bucket = this.#byRow.get(row);
    if (bucket) {
      for (const e of bucket) if (col >= e.c0 && col <= e.c1) return e.rule;
    }
    for (const e of this.#tall) {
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
    const m = this.#msg;

    // Blank cells pass every rule (an empty string is how many hosts store "blank").
    if (value === null || (value === "" && rule.type !== "custom")) return { ok: true, mode };

    switch (rule.type) {
      case "list": {
        if (!rule.strict) return { ok: true, mode };
        const options = this.getListOptions(address, rule) ?? [];
        if (rule.multiple) {
          const parts =
            typeof value === "string"
              ? value
                  .split(rule.separator ?? ",")
                  .map((p) => p.trim())
                  .filter((p) => p !== "")
              : [];
          const ok = parts.every((p) => options.includes(p));
          return ok
            ? { ok: true, mode }
            : {
                ok: false,
                mode,
                message: m.listMultiple(options, rule.separator ?? ","),
              };
        }
        const ok = typeof value === "string" && options.includes(value);
        return ok ? { ok: true, mode } : { ok: false, mode, message: m.listOne(options) };
      }
      case "checkbox": {
        return typeof value === "boolean"
          ? { ok: true, mode }
          : { ok: false, mode, message: m.checkbox() };
      }
      case "number": {
        const num =
          typeof value === "number"
            ? value
            : typeof value === "string" && NUMBER_LITERAL.test(value.trim())
              ? Number(value)
              : NaN;
        if (!Number.isFinite(num)) {
          return { ok: false, mode, message: m.number() };
        }
        if (rule.integer && !Number.isInteger(num)) {
          return { ok: false, mode, message: m.integer() };
        }
        if (rule.min !== undefined && num < rule.min) {
          return { ok: false, mode, message: m.numberMin(rule.min) };
        }
        if (rule.max !== undefined && num > rule.max) {
          return { ok: false, mode, message: m.numberMax(rule.max) };
        }
        return { ok: true, mode };
      }
      case "text": {
        const str = String(value);
        const unit = rule.lengthUnit ?? "codepoint";
        if (rule.maxLength !== undefined && measureLength(str, unit) > rule.maxLength) {
          return { ok: false, mode, message: m.maxLength(rule.maxLength, unit) };
        }
        if (
          rule.pattern &&
          !new RegExp(rule.pattern.source, rule.pattern.flags.replace(/[gy]/g, "")).test(str)
        ) {
          return { ok: false, mode, message: m.pattern() };
        }
        if (rule.charset) {
          const bad = findUnencodable(str, rule.charset);
          if (bad.length > 0) {
            return { ok: false, mode, message: m.charset(rule.charset, bad) };
          }
        }
        return { ok: true, mode };
      }
      case "date": {
        const str = String(value);
        if (!isRealIsoDate(str)) {
          return { ok: false, mode, message: m.date() };
        }
        if (rule.min !== undefined && str < rule.min) {
          return { ok: false, mode, message: m.dateMin(rule.min) };
        }
        if (rule.max !== undefined && str > rule.max) {
          return { ok: false, mode, message: m.dateMax(rule.max) };
        }
        return { ok: true, mode };
      }
      case "custom": {
        const result = rule.validate(value, address);
        return result === true ? { ok: true, mode } : { ok: false, mode, message: result };
      }
    }
  }
}

/**
 * Ready-made text normalizers for `ColumnDef.normalize`, plus date parsing
 * for `date` rules. Each normalizer maps a raw string to a cleaned string.
 */
export type Normalizer = (raw: string) => string;

/** Trims ASCII/Unicode whitespace including NBSP and ideographic space. */
export const trim: Normalizer = (raw) =>
  raw.replace(/^[\s\u00a0\u3000\ufeff]+|[\s\u00a0\u3000\ufeff]+$/g, "");

/** Unicode NFKC: full-width alphanumerics/symbols to half-width, half-width kana to full-width. */
export const nfkc: Normalizer = (raw) => raw.normalize("NFKC");

/** Replaces any run of whitespace (incl. newlines, NBSP, full-width space) with one space. */
export const collapseWhitespace: Normalizer = (raw) => raw.replace(/[\s\u00a0\u3000]+/g, " ");

/** Removes every whitespace character (useful for phone/postal codes). */
export const removeWhitespace: Normalizer = (raw) => raw.replace(/[\s\u00a0\u3000]+/g, "");

/** Maps assorted dash/hyphen/minus look-alikes (ー−‐–— etc.) to ASCII "-". */
export const unifyHyphens: Normalizer = (raw) => raw.replace(/[‐-―−ー－ｰ]/g, "-");

export function composeNormalizers(...fns: Normalizer[]): Normalizer {
  return (raw) => fns.reduce((acc, fn) => fn(acc), raw);
}

/** Common preset: NFKC, then trim. */
export const trimNfkc: Normalizer = composeNormalizers(nfkc, trim);

export const normalizers = {
  trim,
  nfkc,
  trimNfkc,
  collapseWhitespace,
  removeWhitespace,
  unifyHyphens,
  compose: composeNormalizers,
};

function pad(n: number, len: number): string {
  return String(n).padStart(len, "0");
}

function isoIfReal(y: number, m: number, d: number): string | null {
  if (y < 1 || y > 9999 || m < 1 || m > 12 || d < 1) return null;
  const dim = new Date(Date.UTC(2000, m, 0)).getUTCDate();
  const max = m === 2 ? (y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0) ? 29 : 28) : dim;
  if (d > max) return null;
  return `${pad(y, 4)}-${pad(m, 2)}-${pad(d, 2)}`;
}

const ERAS: Record<string, number> = {
  M: 1867,
  T: 1911,
  S: 1925,
  H: 1988,
  R: 2018,
  明治: 1867,
  大正: 1911,
  昭和: 1925,
  平成: 1988,
  令和: 2018,
};

/**
 * Parses common date notations into `YYYY-MM-DD`, or returns null:
 * 2024-01-05, 2024/1/5, 2024.1.5, 20240105, 2024年1月5日, Japanese eras
 * (R6.1.5, 令和6年1月5日, 令和元年), and Excel serial numbers (45296,
 * 1900 date system; 1..2958465).
 */
export function parseDateToIso(input: string): string | null {
  const s = input.normalize("NFKC").trim();
  if (s === "") return null;
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
  if (m) return isoIfReal(+m[1], +m[2], +m[3]);
  m = /^(\d{4})(\d{2})(\d{2})$/.exec(s);
  if (m) return isoIfReal(+m[1], +m[2], +m[3]);
  m = /^(\d{4})年\s*(\d{1,2})月\s*(\d{1,2})日?$/.exec(s);
  if (m) return isoIfReal(+m[1], +m[2], +m[3]);
  m =
    /^(明治|大正|昭和|平成|令和|[MTSHR])\s*(元|\d{1,2})(?:年|[.\-/])\s*(\d{1,2})(?:月|[.\-/])\s*(\d{1,2})日?$/i.exec(
      s,
    );
  if (m) {
    const base = ERAS[m[1]] ?? ERAS[m[1].toUpperCase()];
    const y = m[2] === "元" ? 1 : +m[2];
    return isoIfReal(base + y, +m[3], +m[4]);
  }
  if (/^\d{1,7}(\.\d+)?$/.test(s)) {
    const serial = Math.floor(Number(s));
    if (serial < 1 || serial > 2958465) return null;
    // Excel's 1900 system counts a phantom 1900-02-29; serials >= 61 are offset by 1 day.
    if (serial < 61) {
      const d = new Date(Date.UTC(1899, 11, 31 + serial));
      return serial === 60
        ? null
        : isoIfReal(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
    }
    const d = new Date(Date.UTC(1899, 11, 30 + serial));
    return isoIfReal(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }
  return null;
}

/**
 * Built-in validation messages. Every entry is a function so hosts can
 * localize or reword them; pass a partial override via the `messages` prop.
 */
export type ValidationMessages = {
  listMultiple: (options: string[], sep: string) => string;
  listOne: (options: string[]) => string;
  checkbox: () => string;
  number: () => string;
  integer: () => string;
  numberMin: (min: number) => string;
  numberMax: (max: number) => string;
  maxLength: (max: number, unit: LengthUnit) => string;
  pattern: () => string;
  charset: (charset: Charset, chars: string[]) => string;
  date: () => string;
  dateMin: (min: string) => string;
  dateMax: (max: string) => string;
  invalid: () => string;
  required: () => string;
  duplicate: () => string;
};

export type LengthUnit = "utf16" | "codepoint" | "grapheme" | "utf8";
export type Charset = "cp932" | "shift_jis";

export const validationMessagesEn: ValidationMessages = {
  listMultiple: (options, sep) =>
    `Value must be a ${sep === "," ? "comma" : `"${sep}"`}-separated list of: ${options.join(", ")}`,
  listOne: (options) => `Value must be one of: ${options.join(", ")}`,
  checkbox: () => "Value must be true or false",
  number: () => "Value must be a number",
  integer: () => "Value must be an integer",
  numberMin: (min) => `Value must be >= ${min}`,
  numberMax: (max) => `Value must be <= ${max}`,
  maxLength: (max, unit) =>
    `Value must be at most ${max} ${unit === "utf8" ? "bytes (UTF-8)" : "characters"}`,
  pattern: () => "Value does not match the required pattern",
  charset: (charset, chars) =>
    `Value contains characters not representable in ${charset === "cp932" ? "Shift_JIS (CP932)" : "Shift_JIS"}: ${chars.join(" ")}`,
  date: () => "Value must be a date in YYYY-MM-DD format",
  dateMin: (min) => `Date must be on or after ${min}`,
  dateMax: (max) => `Date must be on or before ${max}`,
  invalid: () => "Invalid value",
  required: () => "Value is required",
  duplicate: () => "Duplicate value",
};

export const validationMessagesJa: ValidationMessages = {
  listMultiple: (options, sep) =>
    `次の値を「${sep}」区切りで指定してください: ${options.join("、")}`,
  listOne: (options) => `次のいずれかを指定してください: ${options.join("、")}`,
  checkbox: () => "true または false を指定してください",
  number: () => "数値を入力してください",
  integer: () => "整数を入力してください",
  numberMin: (min) => `${min} 以上の値を入力してください`,
  numberMax: (max) => `${max} 以下の値を入力してください`,
  maxLength: (max, unit) =>
    unit === "utf8"
      ? `${max} バイト(UTF-8)以内で入力してください`
      : `${max} 文字以内で入力してください`,
  pattern: () => "入力形式が正しくありません",
  charset: (_charset, chars) => `Shift_JIS で表せない文字が含まれています: ${chars.join(" ")}`,
  date: () => "YYYY-MM-DD 形式の日付を入力してください",
  dateMin: (min) => `${min} 以降の日付を入力してください`,
  dateMax: (max) => `${max} 以前の日付を入力してください`,
  invalid: () => "無効な値です",
  required: () => "入力必須です",
  duplicate: () => "値が重複しています",
};

const GRAPHEME_SEGMENTER =
  typeof Intl !== "undefined" && "Segmenter" in Intl
    ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
    : null;

/** Length of `s` in the given unit. Falls back to code points when Intl.Segmenter is missing. */
export function measureLength(s: string, unit: LengthUnit): number {
  switch (unit) {
    case "utf16":
      return s.length;
    case "utf8":
      return new TextEncoder().encode(s).length;
    case "grapheme": {
      if (!GRAPHEME_SEGMENTER) return [...s].length;
      return Array.from(GRAPHEME_SEGMENTER.segment(s)).length;
    }
    default: {
      return Array.from(s).length;
    }
  }
}

let cp932Chars: Set<string> | null = null;
let sjisChars: Set<string> | null = null;

function buildCharsets(): void {
  const dec = new TextDecoder("shift_jis");
  const strict = new Set<string>();
  const all = new Set<string>();
  const add = (s: string, isStrict: boolean) => {
    if (s.length === 0 || s === "�") return;
    all.add(s);
    if (isStrict) strict.add(s);
  };
  for (let b = 0x00; b <= 0x7f; b++) add(String.fromCharCode(b), true);
  for (let b = 0xa1; b <= 0xdf; b++) add(dec.decode(new Uint8Array([b])), true);
  const leads = [
    [0x81, 0x9f],
    [0xe0, 0xfc],
  ];
  for (const [lo, hi] of leads) {
    for (let l = lo; l <= hi; l++) {
      // Vendor extensions: NEC row 13 (0x87), NEC-selected IBM (0xED-0xEE), IBM (0xFA-0xFC).
      const ext = l === 0x87 || l === 0xed || l === 0xee || l >= 0xfa;
      for (let t = 0x40; t <= 0xfc; t++) {
        if (t === 0x7f) continue;
        const s = dec.decode(new Uint8Array([l, t]));
        if ([...s].length === 1) add(s, !ext);
      }
    }
  }
  cp932Chars = all;
  sjisChars = strict;
}

/** Returns the distinct characters of `s` that `charset` cannot encode. */
export function findUnencodable(s: string, charset: Charset): string[] {
  if (!cp932Chars) buildCharsets();
  const set = charset === "cp932" ? cp932Chars! : sjisChars!;
  const bad = new Set<string>();
  for (const ch of s) if (!set.has(ch)) bad.add(ch);
  return [...bad];
}
